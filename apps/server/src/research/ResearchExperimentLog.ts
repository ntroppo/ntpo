import {
  EXPERIMENT_LOG_IMPORT_BATCH_LIMIT,
  EXPERIMENT_LOG_MAX_ENTRIES_PER_PROJECT,
  ExperimentLogImportEntry,
  ResearchError,
  type ExperimentLogEntry,
  type ExperimentLogImportInput,
  type ExperimentLogPutInput,
  type ExperimentLogPutResult,
  type ExperimentLogSetDeletedInput,
  type ExperimentLogSettings,
  type ProjectId,
  type ThreadId,
} from "@ntpo/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import {
  invalid,
  isResearchError,
  newResearchId,
  notFound,
  nowIso,
  stateConflict,
} from "./researchRows.ts";

const capacityMessage = `Experiment log limit of ${EXPERIMENT_LOG_MAX_ENTRIES_PER_PROJECT} active entries reached. Delete an entry to make room.`;
const wrongProject = "Entry ID belongs to another project.";
const isImportEntry = Schema.is(ExperimentLogImportEntry);
const storageError = (error: unknown) =>
  isResearchError(error)
    ? error
    : new ResearchError({ reason: "storage", message: "Experiment log storage unavailable." });

// metrics_json records execution timing even when no experiment value was measured.
export const measuredRun = (sql: SqlClient.SqlClient) => sql`EXISTS (
  SELECT 1 FROM research_study_runs r
  WHERE r.run_id = l.run_id AND r.project_id = l.project_id AND r.status = 'completed'
    AND (r.condition_value IS NOT NULL OR r.baseline_value IS NOT NULL OR r.follow_up_value IS NOT NULL)
)`;

const fields = (input: ExperimentLogPutInput | ExperimentLogImportEntry) => ({
  verdict: input.verdict,
  do_not_retry: Number(input.doNotRetry),
  title: input.title.trim(),
  hypothesis: input.hypothesis?.trim() || null,
  change_text: input.change?.trim() || null,
  result: input.result?.trim() || null,
  lesson: input.lesson?.trim() || null,
  server_label: input.serverLabel?.trim() || null,
  study_id: input.studyId?.trim() || null,
  run_id: input.runId?.trim() || null,
  thread_id: input.threadId?.trim() || null,
});

type Row = ReturnType<typeof fields> & {
  entry_id: string;
  project_id: ProjectId;
  revision: number;
  thread_id: ThreadId | null;
  measured: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

const toEntry = (row: Row): ExperimentLogEntry => ({
  entryId: row.entry_id,
  projectId: row.project_id,
  revision: row.revision,
  verdict: row.verdict,
  doNotRetry: Boolean(row.do_not_retry),
  title: row.title,
  ...(row.hypothesis && { hypothesis: row.hypothesis }),
  ...(row.change_text && { change: row.change_text }),
  ...(row.result && { result: row.result }),
  ...(row.lesson && { lesson: row.lesson }),
  ...(row.server_label && { serverLabel: row.server_label }),
  ...(row.study_id && { studyId: row.study_id }),
  ...(row.run_id && { runId: row.run_id }),
  ...(row.thread_id && { threadId: row.thread_id }),
  measured: Boolean(row.measured),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  ...(row.deleted_at !== null && { deletedAt: row.deleted_at }),
});

export class ResearchExperimentLog extends Context.Service<
  ResearchExperimentLog,
  Effect.Success<typeof make>
>()("ntpo/research/ResearchExperimentLog") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const select = sql`SELECT l.*, ${measuredRun(sql)} AS measured FROM research_experiment_log l`;
  const list = Effect.fn("ResearchExperimentLog.list")(
    function* (projectId: ProjectId) {
      const entries = yield* sql<Row>`
        ${select} WHERE l.project_id=${projectId} AND l.deleted_at IS NULL
        ORDER BY l.created_at DESC, l.rowid DESC
      `;
      const [settings] = yield* sql<{
        auto_inject: number;
      }>`SELECT auto_inject FROM research_experiment_log_settings WHERE project_id=${projectId}`;
      return {
        entries: entries.map(toEntry),
        settings: { projectId, autoInject: settings?.auto_inject !== 0 },
      };
    },
    sql.withTransaction,
    Effect.mapError(storageError),
  );

  const remaining = Effect.fn("ResearchExperimentLog.remaining")(function* (projectId: ProjectId) {
    const [row] = yield* sql<{ total: number }>`
      SELECT count(*) AS total FROM research_experiment_log
      WHERE project_id=${projectId} AND deleted_at IS NULL
    `;
    return EXPERIMENT_LOG_MAX_ENTRIES_PER_PROJECT - (row?.total ?? 0);
  });

  const find = Effect.fn("ResearchExperimentLog.find")(function* (
    projectId: ProjectId,
    entryId: string,
  ) {
    const [row] = yield* sql<Row>`${select} WHERE l.entry_id=${entryId}`;
    if (row && row.project_id !== projectId) return yield* invalid(wrongProject);
    return row && toEntry(row);
  });

  const requireEntry = Effect.fn("ResearchExperimentLog.requireEntry")(function* (
    projectId: ProjectId,
    entryId: string,
  ) {
    const entry = yield* find(projectId, entryId);
    if (!entry) return yield* notFound("Experiment log entry not found.");
    const result: ExperimentLogPutResult = { entry };
    return result;
  });

  const put = Effect.fn("ResearchExperimentLog.put")(
    function* (input: ExperimentLogPutInput) {
      const { projectId } = input;
      const entryId = input.entryId?.trim() ?? (yield* newResearchId("experiment"));
      if (!entryId) return yield* invalid("Entry ID is required.");
      const entry = input.entryId === undefined ? undefined : yield* find(projectId, entryId);
      if (!entry && input.expectedRevision !== undefined)
        return yield* notFound("Experiment log entry not found.");
      if (entry?.deletedAt !== undefined)
        return yield* stateConflict("Restore the deleted experiment log entry before editing it.");
      if (entry && input.expectedRevision !== entry.revision) return { entry, conflict: true };
      const values = fields(input);
      if (!values.title) return yield* invalid("Experiment title is required.");
      const now = yield* nowIso;
      if (entry) {
        yield* sql`UPDATE research_experiment_log SET ${sql.update(values)}, revision=revision+1, updated_at=${now}
        WHERE entry_id=${entryId} AND project_id=${projectId}`;
      } else {
        if ((yield* remaining(projectId)) <= 0) return yield* stateConflict(capacityMessage);
        yield* sql`INSERT INTO research_experiment_log ${sql.insert({ ...values, entry_id: entryId, project_id: projectId, created_at: now, updated_at: now })}`;
      }
      return yield* requireEntry(projectId, entryId);
    },
    sql.withTransaction,
    Effect.mapError(storageError),
  );

  const setDeleted = Effect.fn("ResearchExperimentLog.setDeleted")(
    function* (input: ExperimentLogSetDeletedInput) {
      const { projectId, deleted, expectedRevision } = input;
      const entryId = input.entryId.trim();
      const { entry } = yield* requireEntry(projectId, entryId);
      if (expectedRevision !== entry.revision) return { entry, conflict: true };
      if (!deleted && entry.deletedAt && (yield* remaining(projectId)) <= 0)
        return yield* stateConflict(capacityMessage);
      const now = yield* nowIso;
      yield* sql`UPDATE research_experiment_log SET deleted_at=${deleted ? now : null}, revision=revision+1, updated_at=${now}
      WHERE entry_id=${entryId} AND project_id=${projectId}`;
      return yield* requireEntry(projectId, entryId);
    },
    sql.withTransaction,
    Effect.mapError(storageError),
  );

  const setSettings = Effect.fn("ResearchExperimentLog.setSettings")(function* (
    settings: ExperimentLogSettings,
  ) {
    yield* sql`INSERT INTO research_experiment_log_settings(project_id,auto_inject,updated_at)
      VALUES (${settings.projectId},${Number(settings.autoInject)},${yield* nowIso})
      ON CONFLICT(project_id) DO UPDATE SET auto_inject=excluded.auto_inject,updated_at=excluded.updated_at`;
    return { settings };
  }, Effect.mapError(storageError));

  const importBatch = Effect.fn("ResearchExperimentLog.importBatch")(
    function* (input: ExperimentLogImportInput) {
      const { projectId, entries } = input;
      if (entries.length > EXPERIMENT_LOG_IMPORT_BATCH_LIMIT)
        return yield* invalid(
          `Import at most ${EXPERIMENT_LOG_IMPORT_BATCH_LIMIT} entries at once.`,
        );
      const importedIds: string[] = [];
      const skippedIds: string[] = [];
      const rejected: { entryId: string; reason: string }[] = [];
      const existing = yield* sql<{
        entry_id: string;
        project_id: ProjectId;
      }>`SELECT entry_id, project_id FROM research_experiment_log
      WHERE entry_id IN ${sql.in(entries.map((e) => e.entryId))}`;
      const owners = new Map(existing.map((row) => [row.entry_id, row.project_id]));
      let space = yield* remaining(projectId);
      const now = yield* nowIso;
      const rows = [];
      for (const item of entries) {
        const { entryId } = item;
        const owner = owners.get(entryId);
        if (owner === projectId) skippedIds.push(entryId);
        else if (owner !== undefined) rejected.push({ entryId, reason: wrongProject });
        else if (
          !isImportEntry(item) ||
          !entryId.trim() ||
          entryId !== entryId.trim() ||
          !item.title.trim() ||
          !Number.isFinite(Date.parse(item.createdAt.trim()))
        ) {
          rejected.push({
            entryId,
            reason: "Invalid experiment ID, title, fields or creation date.",
          });
        } else if (space <= 0) rejected.push({ entryId, reason: capacityMessage });
        else {
          rows.push({
            ...fields(item),
            entry_id: entryId,
            project_id: projectId,
            created_at: item.createdAt.trim(),
            updated_at: now,
          });
          owners.set(entryId, projectId);
          importedIds.push(entryId);
          space--;
        }
      }
      const [first, ...rest] = rows;
      if (first) yield* sql`INSERT INTO research_experiment_log ${sql.insert([first, ...rest])}`;
      if (input.autoInject === false) yield* setSettings({ projectId, autoInject: false });
      return { importedIds, skippedIds, rejected };
    },
    sql.withTransaction,
    Effect.mapError(storageError),
  );

  return { list, put, setDeleted, setSettings, importBatch };
});

export const layer = Layer.effect(ResearchExperimentLog, make);
