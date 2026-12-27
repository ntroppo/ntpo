import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentId } from "@ntpo/contracts";
import { useContext, useState } from "react";

import { Button } from "~/components/ui/button";
import { readProjects } from "~/state/entities";
import { useResearchText } from "../i18n";
import {
  planExperimentLogMigration,
  readMigratedExperimentLogIds,
  runExperimentLogMigration,
} from "./experimentLogMigration";
import type { ExperimentMemoryEntry } from "./experimentMemoryModel";
import { browserStorage, useExperimentMemoryStore } from "./experimentMemoryStore";
import { notifyExperimentLogMigrated } from "./unmigratedExperimentMemories";
import { importExperimentLogBatch } from "./useExperimentLog";

type Summary = Awaited<ReturnType<typeof runExperimentLogMigration>>;

const MAX_REJECTED_SHOWN = 5;

/** One line per outcome that happened, so nothing left behind goes unsaid. */
function summaryLines(summary: Summary, ko: boolean) {
  const failed = summary.failedBatches.reduce((sum, { batch }) => sum + batch.entries.length, 0);
  const { importedCount, skippedCount, rejected, unmapped, ambiguous } = summary;
  const lines = [
    importedCount > 0 &&
      (ko ? `${importedCount}건을 서버로 옮겼어요.` : `Copied to the server: ${importedCount}.`),
    skippedCount > 0 &&
      (ko
        ? `${skippedCount}건은 이미 서버에 있거나 서버에서 삭제된 기록이라 건너뛰었어요.`
        : `Skipped, already on the server or deleted there: ${skippedCount}.`),
    rejected.length > 0 &&
      (ko
        ? `${rejected.length}건은 서버가 받지 않았어요.`
        : `Rejected by the server: ${rejected.length}.`),
    unmapped.length > 0 &&
      (ko
        ? `${unmapped.length}건은 서버에서 프로젝트를 찾지 못해 옮기지 않았어요.`
        : `Not copied, project not found on a server: ${unmapped.length}.`),
    ambiguous.length > 0 &&
      (ko
        ? `${ambiguous.length}건은 같은 프로젝트가 여러 서버에 있어 옮길 곳을 정하지 못했어요.`
        : `Not copied, the same project is on more than one server: ${ambiguous.length}.`),
    summary.failedBatches.length > 0 &&
      `${ko ? `${failed}건은 옮기지 못했어요.` : `Could not be copied: ${failed}.`} ${[
        ...new Set(summary.failedBatches.map(({ error }) => error)),
      ].join(" ")}`,
  ].filter((line) => line !== false);
  return lines.length > 0 ? lines : [ko ? "옮길 기록이 없었어요." : "There was nothing to copy."];
}

/** Copies this project's records from the browser. The browser's own copy is never removed. */
export function ExperimentLogMigrationBanner({
  environmentId,
  projectKey,
  pending,
  ko,
  onMigrated,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectKey: string;
  readonly pending: ReadonlyArray<ExperimentMemoryEntry>;
  readonly ko: boolean;
  readonly onMigrated: () => Promise<unknown>;
}) {
  const registry = useContext(RegistryContext);
  const text = useResearchText();
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState<{
    readonly summary: Summary;
    readonly titles: ReadonlyMap<string, string>;
  } | null>(null);

  const migrate = async () => {
    setRunning(true);
    const storage = browserStorage();
    const homes = readProjects().filter((project) => project.id === projectKey);
    // The banner promises this server, so a project known only to another one stays unmapped.
    const projects = homes.some((project) => project.environmentId === environmentId) ? homes : [];
    const choice = useExperimentMemoryStore.getState().autoInjectByProject[projectKey];
    const summary = await runExperimentLogMigration({
      storage,
      plan: planExperimentLogMigration({
        entries: pending,
        autoInjectByProject: choice === undefined ? {} : { [projectKey]: choice },
        migratedIds: readMigratedExperimentLogIds(storage),
        projects: projects.map((project) => ({
          environmentId: project.environmentId,
          projectId: project.id,
        })),
      }),
      importBatch: (batch) => importExperimentLogBatch(registry, text, batch),
    });
    setDone({ summary, titles: new Map(pending.map((entry) => [entry.id, entry.title])) });
    notifyExperimentLogMigrated();
    await onMigrated();
    setRunning(false);
  };

  if (pending.length === 0 && !done) return null;
  const rejected = done?.summary.rejected ?? [];
  return (
    <div
      role="group"
      aria-label={ko ? "이 기기의 기록 옮기기" : "Copy records from this device"}
      className="space-y-2 rounded-lg border border-border/60 bg-card/40 px-3 py-2 text-sm"
    >
      {done ? (
        <div role="status" className="space-y-1 wrap-anywhere">
          {summaryLines(done.summary, ko).map((line) => (
            <p key={line}>{line}</p>
          ))}
          {rejected.length > 0 ? (
            <ul className="list-disc ps-5 text-muted-foreground">
              {rejected.slice(0, MAX_REJECTED_SHOWN).map(({ entryId, reason }) => (
                <li key={entryId}>
                  {done.titles.get(entryId) ?? entryId}: {reason}
                </li>
              ))}
              {rejected.length > MAX_REJECTED_SHOWN ? (
                <li>
                  {ko
                    ? `외 ${rejected.length - MAX_REJECTED_SHOWN}건`
                    : `${rejected.length - MAX_REJECTED_SHOWN} more`}
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
      ) : null}
      {pending.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="min-w-48 flex-1">
            <span className="block">
              {ko
                ? `이 기기에만 있는 실험 기록이 ${pending.length}건 있어요.`
                : `Records only on this device: ${pending.length}.`}
            </span>
            <span className="block text-muted-foreground">
              {ko
                ? "서버로 옮기면 이 서버에 연결한 모든 사람이 볼 수 있어요. 이 기기의 원본은 그대로 남아요."
                : "Once copied, anyone connected to this server can see them. The originals stay on this device."}
            </span>
          </p>
          <Button
            type="button"
            variant="outline"
            size="compact"
            disabled={running}
            onClick={() => void migrate()}
          >
            {running ? (ko ? "옮기는 중" : "Copying") : ko ? "서버로 옮기기" : "Copy to server"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
