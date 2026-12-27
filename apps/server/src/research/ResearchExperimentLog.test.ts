import { expect, it } from "@effect/vitest";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSessionId,
  EXPERIMENT_LOG_WS_METHODS,
  ProjectId,
  WS_METHODS,
  WsRpcGroup,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as RpcTest from "effect/rpc/RpcTest";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";
import type { AuthenticatedSession } from "../auth/EnvironmentAuth.ts";
import * as RpcAuthorization from "../auth/RpcAuthorization.ts";
import { SocketSession } from "../auth/SessionSocketLifetime.ts";
import { rpcInstrumentationLayer } from "../observability/RpcInstrumentation.ts";
import { runMigrations } from "../persistence/Migrations.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as ExperimentLog from "./ResearchExperimentLog.ts";
import { makeMemorySearch } from "./ResearchMemory.ts";
import { makeExperimentLogRpcLayer, ServerWsExperimentLogRpcGroup } from "./ResearchRpcHandlers.ts";

const projectId = ProjectId.make("a");
const other = ProjectId.make("b");
const fields = { title: "Batch size", verdict: "failure", doNotRetry: true } as const;
const draft = { projectId, ...fields };
const local = (entryId: string) => ({ entryId, ...fields, createdAt: "2026-12-25T00:00:00.000Z" });
const layer = ExperimentLog.layer.pipe(Layer.provideMerge(Sqlite.layerMemory));

it.effect("migration 218 creates both tables and the active project index once", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    expect(
      yield* sql`SELECT name, type FROM sqlite_schema WHERE name LIKE '%research_experiment_log%' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    ).toEqual([
      { name: "idx_research_experiment_log_project_active", type: "index" },
      { name: "research_experiment_log", type: "table" },
      { name: "research_experiment_log_settings", type: "table" },
    ]);
    expect(
      yield* sql`SELECT name, "desc" FROM pragma_index_xinfo('idx_research_experiment_log_project_active') WHERE key=1 ORDER BY seqno`,
    ).toEqual([
      { name: "project_id", desc: 0 },
      { name: "deleted_at", desc: 0 },
      { name: "created_at", desc: 1 },
    ]);
    expect(yield* runMigrations()).toEqual([]);
  }).pipe(Effect.provide(Sqlite.layerMemory)),
);

it.effect(
  "trims fields, orders by creation, and returns the current revision on stale edits, deletion and undo",
  () =>
    Effect.gen(function* () {
      const log = yield* ExperimentLog.ResearchExperimentLog;
      const sql = yield* SqlClient.SqlClient;
      expect(yield* log.list(projectId)).toEqual({
        entries: [],
        settings: { projectId, autoInject: true },
      });
      expect(yield* Effect.flip(log.put({ ...draft, title: "  " }))).toMatchObject({
        reason: "invalid",
      });
      const { entry } = yield* log.put({
        ...draft,
        title: "  Batch size ",
        change: " double  ",
        lesson: "   ",
      });
      const { entryId } = entry;
      expect(entry).toEqual({
        ...draft,
        entryId,
        revision: 1,
        measured: false,
        change: "double",
        createdAt: entry.createdAt,
        updatedAt: entry.createdAt,
      });
      expect(
        yield* sql`SELECT lesson FROM research_experiment_log WHERE entry_id=${entryId}`,
      ).toEqual([{ lesson: null }]);
      yield* TestClock.adjust("1 second");
      const newer = yield* log.put({ ...draft, title: "Next" });
      const edit = { ...draft, entryId, title: "Revised" };
      expect(yield* log.put(edit)).toEqual({ entry, conflict: true });
      const updated = (yield* log.put({ ...edit, expectedRevision: 1 })).entry;
      expect(updated).toMatchObject({ revision: 2, title: "Revised", createdAt: entry.createdAt });
      expect(updated.updatedAt).not.toBe(entry.updatedAt);
      expect(yield* log.put({ ...draft, entryId, expectedRevision: 1 })).toEqual({
        entry: updated,
        conflict: true,
      });
      const remove = { projectId, entryId, deleted: true, expectedRevision: 1 };
      expect(yield* log.setDeleted(remove)).toEqual({ entry: updated, conflict: true });
      const deleted = (yield* log.setDeleted({ ...remove, expectedRevision: 2 })).entry;
      expect(deleted).toMatchObject({ revision: 3, deletedAt: deleted.updatedAt });
      expect((yield* log.list(projectId)).entries).toEqual([newer.entry]);
      expect(yield* log.setDeleted({ ...remove, deleted: false, expectedRevision: 2 })).toEqual({
        entry: deleted,
        conflict: true,
      });
      const restored = yield* log.setDeleted({ ...remove, deleted: false, expectedRevision: 3 });
      expect(restored.entry).toEqual({ ...updated, revision: 4 });
      expect((yield* log.list(projectId)).entries).toEqual([newer.entry, restored.entry]);
    }).pipe(Effect.provide(layer)),
);

it.effect("rejects a revisioned edit of a missing entry without creating it", () =>
  Effect.gen(function* () {
    const log = yield* ExperimentLog.ResearchExperimentLog;
    const error = yield* Effect.flip(
      log.put({ ...draft, entryId: "missing", expectedRevision: 1 }),
    );
    expect(error.reason).toBe("not_found");
    expect((yield* log.list(projectId)).entries).toEqual([]);
  }).pipe(Effect.provide(layer)),
);

it.effect("requires restoring a deleted entry before editing even at its current revision", () =>
  Effect.gen(function* () {
    const log = yield* ExperimentLog.ResearchExperimentLog;
    const { entry } = yield* log.put(draft);
    const key = { projectId, entryId: entry.entryId };
    const deleted = yield* log.setDeleted({
      ...key,
      deleted: true,
      expectedRevision: entry.revision,
    });
    const edit = { ...key, expectedRevision: deleted.entry.revision };
    const error = yield* Effect.flip(log.put({ ...draft, ...edit, title: "Hidden edit" }));
    expect(error).toMatchObject({
      reason: "state_conflict",
      message: expect.stringMatching(/restore/i),
    });
    const restored = yield* log.setDeleted({ ...edit, deleted: false });
    expect(restored.entry).toEqual({ ...entry, revision: deleted.entry.revision + 1 });
  }).pipe(Effect.provide(layer)),
);

it.effect("serializes concurrent writers at the same revision without losing an edit", () =>
  Effect.gen(function* () {
    const log = yield* ExperimentLog.ResearchExperimentLog;
    const {
      entry: { entryId },
    } = yield* log.put(draft);
    const results = yield* Effect.forEach(
      ["left", "right"],
      (title) => log.put({ ...draft, title, entryId, expectedRevision: 1 }),
      { concurrency: 2 },
    );
    expect(results.map((r) => r.entry.revision)).toEqual([2, 2]);
    expect(results[0]?.entry).toEqual(results[1]?.entry);
    expect(results.filter((r) => r.conflict)).toHaveLength(1);
  }).pipe(Effect.provide(layer)),
);

it.effect("isolates entry IDs across projects for edits, deletion and import", () =>
  Effect.gen(function* () {
    const log = yield* ExperimentLog.ResearchExperimentLog;
    const { entry } = yield* log.put({ ...draft, entryId: "shared" });
    const key = { entryId: "shared", projectId: other, expectedRevision: 1 };
    expect((yield* Effect.flip(log.put({ ...draft, ...key }))).message).toMatch(/another project/);
    expect((yield* Effect.flip(log.setDeleted({ ...key, deleted: true }))).message).toMatch(
      /another project/,
    );
    const result = yield* log.importBatch({ projectId: other, entries: [local("shared")] });
    expect(result.rejected).toEqual([
      { entryId: "shared", reason: expect.stringMatching(/another project/) },
    ]);
    expect((yield* log.list(other)).entries).toEqual([]);
    expect((yield* log.list(projectId)).entries).toEqual([entry]);
  }).pipe(Effect.provide(layer)),
);

it.effect(
  "imports at most 50, preserves IDs and timestamps, skips tombstones and duplicates, and merges opt-outs",
  () =>
    Effect.gen(function* () {
      const log = yield* ExperimentLog.ResearchExperimentLog;
      const entries = Array.from({ length: 50 }, (_, i) => local(String(i)));
      expect(
        (yield* Effect.flip(log.importBatch({ projectId, entries: [...entries, local("51")] })))
          .message,
      ).toMatch(/50/);
      expect((yield* log.importBatch({ projectId, entries })).importedIds).toEqual(
        entries.map((e) => e.entryId),
      );
      yield* log.setDeleted({ projectId, entryId: "0", expectedRevision: 1, deleted: true });
      yield* log.setSettings({ projectId, autoInject: true });
      const result = yield* log.importBatch({
        projectId,
        autoInject: false,
        entries: [
          local("0"),
          { ...local("1"), title: "changed" },
          local("extra"),
          local("extra"),
          { ...local("bad"), title: " " },
          local(""),
          { ...local("date"), createdAt: "invalid" },
        ],
      });
      expect(result.importedIds).toEqual(["extra"]);
      expect(result.skippedIds).toEqual(["0", "1", "extra"]);
      expect(result.rejected.map((r) => r.entryId)).toEqual(["bad", "", "date"]);
      yield* log.importBatch({ projectId, entries: [], autoInject: true });
      const listed = yield* log.list(projectId);
      expect(listed.settings.autoInject).toBe(false);
      expect(listed.entries).toHaveLength(50);
      expect(listed.entries.find((e) => e.entryId === "0")).toBeUndefined();
      expect(listed.entries.find((e) => e.entryId === "1")).toMatchObject(local("1"));
    }).pipe(Effect.provide(layer)),
);

it.effect("rolls back imported notes if recording the project opt-out fails", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const log = yield* ExperimentLog.ResearchExperimentLog;
    yield* sql`CREATE TRIGGER reject_settings BEFORE INSERT ON research_experiment_log_settings
      BEGIN SELECT RAISE(ABORT, 'settings failed'); END`;
    const error = yield* Effect.flip(
      log.importBatch({ projectId, autoInject: false, entries: [local("private")] }),
    );
    expect(error.reason).toBe("storage");
    expect((yield* log.list(projectId)).entries).toEqual([]);
  }).pipe(Effect.provide(layer)),
);

it.effect(
  "caps active entries at 2,000 without eviction, including partial imports and restores",
  () =>
    Effect.gen(function* () {
      const log = yield* ExperimentLog.ResearchExperimentLog;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<1999)
      INSERT INTO research_experiment_log(entry_id,project_id,verdict,title,created_at,updated_at)
      SELECT 'seed-'||i,'a','hold','original','2020-01-01','2020-01-01' FROM ids`;
      const result = yield* log.importBatch({
        projectId,
        entries: [local("last"), local("over"), local("seed-1"), local("over2")],
      });
      expect(result.importedIds).toEqual(["last"]);
      expect(result.skippedIds).toEqual(["seed-1"]);
      expect(result.rejected).toEqual(
        ["over", "over2"].map((entryId) => ({ entryId, reason: expect.stringMatching(/2000/) })),
      );
      expect((yield* Effect.flip(log.put(draft))).message).toMatch(/2000/);
      expect((yield* log.list(projectId)).entries).toHaveLength(2000);
      const { entry } = yield* log.put({ ...draft, entryId: "seed-1", expectedRevision: 1 });
      expect(entry.revision).toBe(2);
      yield* log.setDeleted({ projectId, entryId: "last", expectedRevision: 1, deleted: true });
      yield* log.put(draft);
      expect(
        (yield* Effect.flip(
          log.setDeleted({ projectId, entryId: "last", expectedRevision: 2, deleted: false }),
        )).message,
      ).toMatch(/2000/);
      expect((yield* log.put({ ...draft, projectId: other })).entry.projectId).toBe(other);
    }).pipe(Effect.provide(layer)),
);

const seedRun = Effect.fn("test.seedRun")(function* (owner: ProjectId) {
  const sql = yield* SqlClient.SqlClient;
  // The run fixture omits the allocation and question records.
  yield* sql`PRAGMA foreign_keys = OFF`;
  yield* sql`INSERT INTO research_study_runs(run_id,study_id,project_id,authority_id,question_id,job_id,attempt_id,dispatch_id,operation_key,target_id,target_mode,policy,placement_reason,condition_label,command,status,execution,condition_value,started_at)
      VALUES ('run','s',${owner},'auth','q','j','a','d','o','local','local','fast-result','p','batch','cmd','completed','completed',0,0)`;
  yield* sql`PRAGMA foreign_keys = ON`;
});

it.effect(
  "measures only completed runs with project-local numeric results and recomputes on read",
  () =>
    Effect.gen(function* () {
      const log = yield* ExperimentLog.ResearchExperimentLog;
      const sql = yield* SqlClient.SqlClient;
      const { entry } = yield* log.put({ ...draft, runId: "run" });
      expect(entry.measured).toBe(false);
      yield* seedRun(other);
      const measured = log.list(projectId).pipe(Effect.map((r) => r.entries[0]?.measured));
      expect(yield* measured).toBe(false);
      yield* sql`UPDATE research_study_runs SET project_id='a',status='running'`;
      expect(yield* measured).toBe(false);
      yield* sql`UPDATE research_study_runs SET status='completed',condition_value=NULL,metrics_json='{"steps":[]}'`;
      expect(yield* measured).toBe(false);
      yield* sql`UPDATE research_study_runs SET condition_value=0`;
      expect(yield* measured).toBe(true);
      const conflict = yield* log.put({ ...draft, entryId: entry.entryId });
      expect(conflict).toEqual({ conflict: true, entry: { ...entry, measured: true } });
    }).pipe(Effect.provide(layer)),
);

it.effect(
  "search limits retry warnings to failures, excludes hostnames and honors deletion and per-project opt-outs",
  () =>
    Effect.gen(function* () {
      const log = yield* ExperimentLog.ResearchExperimentLog;
      const sql = yield* SqlClient.SqlClient;
      const search = makeMemorySearch(sql, undefined);
      yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('a','A','/a','[]','t','t'),('b','B','/b','[]','t','t')`;
      yield* seedRun(projectId);
      const note = { ...draft, serverLabel: "privatehostname", lesson: "throttling" };
      yield* log.put({
        ...note,
        entryId: "measured",
        runId: "run",
        verdict: "success",
        doNotRetry: true,
      });
      yield* log.put({ ...note, entryId: "manual", projectId: other });
      const hits = search({ query: "throttling", factsOnly: true }).pipe(Effect.map((r) => r.hits));
      const found = yield* hits;
      expect(found).toHaveLength(2);
      expect(found.find((h) => h.projectId === projectId)).toMatchObject({
        runId: "run",
        text: expect.stringMatching(/measured run.*success/i),
      });
      expect(found.find((h) => h.projectId === projectId)?.text).not.toContain("Do not retry");
      expect(found.find((h) => h.projectId === other)?.text).toMatch(
        /personal note.*failure.*do not retry/i,
      );
      expect(JSON.stringify(found)).not.toContain("privatehostname");
      expect((yield* search({ query: "privatehostname" })).hits).toEqual([]);
      yield* log.setSettings({ projectId, autoInject: false });
      expect((yield* hits).map((h) => h.projectId)).toEqual([other]);
      yield* log.setDeleted({
        projectId: other,
        entryId: "manual",
        deleted: true,
        expectedRevision: 1,
      });
      expect(yield* hits).toEqual([]);
      yield* log.setSettings({ projectId, autoInject: true });
      expect((yield* hits).map((h) => h.projectId)).toEqual([projectId]);
    }).pipe(Effect.provide(layer)),
);

const person: AuthenticatedSession = {
  sessionId: AuthSessionId.make("person"),
  subject: "paired-browser",
  method: "browser-session-cookie",
  scopes: [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
  principalKind: "person",
};

const clientFor = Effect.fn("test.experimentClient")(function* (session: AuthenticatedSession) {
  const handlers = yield* makeExperimentLogRpcLayer().pipe(
    Effect.provideService(SocketSession, session),
  );
  return yield* RpcTest.makeClient(ServerWsExperimentLogRpcGroup).pipe(
    Effect.provide(
      Layer.mergeAll(handlers, RpcAuthorization.layer(session.scopes), rpcInstrumentationLayer),
    ),
  );
});

it.effect(
  "registers all five RPCs and round-trips log settings, imports, edits and tombstones with read and operate scopes",
  () =>
    Effect.gen(function* () {
      for (const method of Object.values(EXPERIMENT_LOG_WS_METHODS)) {
        expect(WsRpcGroup.requests.has(method)).toBe(true);
        expect(RpcAuthorization.requiredScopeForRpcMethod(method)).toBe(
          method === WS_METHODS.researchExperimentLogList
            ? AuthOrchestrationReadScope
            : AuthOrchestrationOperateScope,
        );
      }
      const reader = yield* clientFor({ ...person, scopes: [AuthOrchestrationReadScope] });
      const writer = yield* clientFor({
        ...person,
        subject: "desktop-bootstrap",
        method: "bearer-access-token",
      });
      const { entry } = yield* writer[WS_METHODS.researchExperimentLogPut](draft);
      yield* writer[WS_METHODS.researchExperimentLogSettingsSet]({ projectId, autoInject: false });
      expect(yield* reader[WS_METHODS.researchExperimentLogList]({ projectId })).toEqual({
        entries: [entry],
        settings: { projectId, autoInject: false },
      });
      const deletion = { projectId, entryId: entry.entryId, deleted: true, expectedRevision: 1 };
      const batch = { projectId, entries: [local("one")] };
      for (const call of [
        reader[WS_METHODS.researchExperimentLogPut](draft).pipe(Effect.asVoid),
        reader[WS_METHODS.researchExperimentLogSettingsSet]({ projectId, autoInject: true }).pipe(
          Effect.asVoid,
        ),
        reader[WS_METHODS.researchExperimentLogSetDeleted](deletion).pipe(Effect.asVoid),
        reader[WS_METHODS.researchExperimentLogImport](batch).pipe(Effect.asVoid),
      ])
        expect((yield* Effect.flip(call))._tag).toBe("EnvironmentAuthorizationError");
      yield* writer[WS_METHODS.researchExperimentLogSetDeleted](deletion);
      const result = yield* writer[WS_METHODS.researchExperimentLogImport](batch);
      expect(result.importedIds).toEqual(["one"]);
      expect(
        (yield* reader[WS_METHODS.researchExperimentLogList]({ projectId })).entries.map(
          (e) => e.entryId,
        ),
      ).toEqual(["one"]);
    }).pipe(Effect.scoped, Effect.provide(Sqlite.layerMemory)),
);

it.effect("denies reads and writes from Pen and Connect sessions despite full scopes", () =>
  Effect.gen(function* () {
    for (const session of [
      {
        ...person,
        penBinding: { meshId: "mesh", nodeId: "node", signPub: "sign", noisePub: "noise" },
      },
      { ...person, connectAccessGeneration: 0 },
    ]) {
      const client = yield* clientFor(session);
      expect(
        (yield* Effect.flip(client[WS_METHODS.researchExperimentLogList]({ projectId })))._tag,
      ).toBe("ResearchError");
      expect((yield* Effect.flip(client[WS_METHODS.researchExperimentLogPut](draft)))._tag).toBe(
        "ResearchError",
      );
    }
    const client = yield* clientFor(person);
    expect((yield* client[WS_METHODS.researchExperimentLogList]({ projectId })).entries).toEqual(
      [],
    );
  }).pipe(Effect.scoped, Effect.provide(Sqlite.layerMemory)),
);
