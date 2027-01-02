import * as AutomationHold from "../automationHold.ts";
import {
  CommandId,
  IDLE_COMPACTION_TEXT,
  MessageId,
  ProviderInstanceId,
  type OrchestrationV2AppThread,
  type ServerSettings as Settings,
  resolveIdleCompaction,
  resolveProjectProviderInstanceEnabled,
  type RunId,
  type ThreadId,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Stream from "effect/Stream";

import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import { idleCompactionWindow, latestIdleCompactionRun } from "./IdleCompaction.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";

const RECOVERY_PAGE_SIZE = 64;
// Claude's longest prompt cache TTL is one hour from the request.
const MAX_CACHE_TTL_MS = 60 * 60_000;

function compactsBeforeExpiry(settings: Settings, instanceId: ProviderInstanceId) {
  const claude = Object.hasOwn(settings.providerInstances, instanceId)
    ? settings.providerInstances[instanceId]?.driver === "claudeAgent"
    : instanceId === "claudeAgent";
  return claude && resolveIdleCompaction(settings, instanceId) === "beforeCacheExpires";
}

function eligibleThread(
  settings: Settings,
  thread: Pick<OrchestrationV2AppThread, "projectId" | "providerInstanceId">,
) {
  return (
    compactsBeforeExpiry(settings, thread.providerInstanceId) &&
    resolveProjectProviderInstanceEnabled(settings, thread.projectId, thread.providerInstanceId)
  );
}

export const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const settings = yield* ServerSettings.ServerSettingsService;

  const compactWhenDue = Effect.fn("IdleCompactionService.compactWhenDue")(
    function* (threadId: ThreadId, completedRunId: RunId) {
      let runId = completedRunId;
      // Loops after the wait or a retarget: the thread may have moved on.
      while (true) {
        if (yield* AutomationHold.isHeld) return;
        const current = yield* settings.getSettings;
        const thread = yield* projections.getThread(threadId);
        if (thread.activeProviderThreadId === null || !eligibleThread(current, thread)) return;
        const activeProviderThreadIds = [thread.activeProviderThreadId];
        const records = yield* projections.getThreadRecords(
          threadId,
          [
            "runs",
            "messages",
            "providerThreads",
            "providerTurns",
            "runtimeRequests",
            "turnItems",
            "contextTransfers",
          ],
          {
            messageRunIds: [runId],
            turnItemStatuses: ["pending", "running", "waiting"],
            // The latest run, active runs that hold background work, and rolled-back runs whose
            // items it ignores.
            runStatuses: ["queued", "preparing", "starting", "running", "waiting", "rolled_back"],
            includeLatestRun: true,
            // Without an active provider thread there is no session to compact.
            providerThreadIds: activeProviderThreadIds,
            providerTurnThreadIds: activeProviderThreadIds,
            latestProviderTurnUsageOnly: true,
            runtimeRequestStatuses: ["pending"],
            contextTransferStatuses: ["pending"],
          },
        );
        const latestRun = latestIdleCompactionRun(records.runs);
        if (latestRun?.status !== "completed") return;
        // A late update for an earlier run replaced the latest run's timer, so take it over.
        if (latestRun.id !== runId) {
          runId = latestRun.id;
          continue;
        }
        if (records.providerTurns.length === 0) return;
        // Keep completed items out of the background-work scan. Only this run's
        // compactions can invalidate its cache sample.
        const compactions = yield* projections.getThreadRecords(threadId, ["turnItems"], {
          turnItemRunId: runId,
          turnItemTypes: ["compaction"],
          turnItemStatuses: ["completed"],
        });
        if (!eligibleThread(current, compactions.thread)) return;
        const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
        const window = idleCompactionWindow(
          {
            ...records,
            thread: compactions.thread,
            turnItems: [...records.turnItems, ...compactions.turnItems],
          },
          nowMs,
        );
        if (window?.runId !== runId) return;
        if (nowMs < window.startMs) {
          yield* Effect.sleep(Duration.millis(window.startMs - nowMs));
          continue;
        }
        yield* orchestrator.dispatch({
          type: "message.dispatch",
          // One compaction per completed run, even across duplicate events.
          commandId: CommandId.make(`server:idle-compact:${threadId}:${runId}`),
          messageId: MessageId.make(`idle-compact:${threadId}:${runId}`),
          threadId,
          text: IDLE_COMPACTION_TEXT,
          attachments: [],
          createdBy: "agent",
          creationSource: "server",
          idleCompaction: "beforeCacheExpires",
          dispatchMode: { type: "start_immediately" },
        });
        return;
      }
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catch((cause) => Effect.logWarning("idle compaction skipped", { threadId, cause })),
      ),
  );

  const recover = Effect.fn("IdleCompactionService.recover")(
    function* (timers: FiberMap.FiberMap<ThreadId>) {
      if (yield* AutomationHold.isHeld) return;
      const current = yield* settings.getSettings;
      const instances = ["claudeAgent", ...Object.keys(current.providerInstances)];
      if (!instances.some((id) => compactsBeforeExpiry(current, ProviderInstanceId.make(id))))
        return;

      const oldest = DateTime.toEpochMillis(yield* DateTime.now) - MAX_CACHE_TTL_MS;
      for (let offset = 0; ; offset += RECOVERY_PAGE_SIZE) {
        const page = yield* projections.listMcpThreadPage({
          includeSubagents: true,
          settled: false,
          offset,
          limit: RECOVERY_PAGE_SIZE,
        });
        for (const thread of page.threads) {
          // Pages are newest first. Completing a run updates its thread.
          if (DateTime.toEpochMillis(thread.updatedAt) <= oldest) return;
          if (
            thread.latestRunId === null ||
            thread.activeRunId !== null ||
            thread.activeProviderThreadId === null ||
            thread.lineage.relationshipToParent === "subagent" ||
            (thread.status !== "completed" && thread.status !== "cancelled") ||
            !eligibleThread(current, thread)
          )
            continue;
          // Shells can hide idle compactions. Re-read the actual run and let live events win.
          yield* FiberMap.run(timers, thread.id, compactWhenDue(thread.id, thread.latestRunId), {
            onlyIfMissing: true,
          });
        }
        if (offset + RECOVERY_PAGE_SIZE >= page.total) return;
      }
    },
    Effect.catch((cause) => Effect.logWarning("idle compaction recovery failed", { cause })),
  );

  const start = Effect.fn("IdleCompactionService.start")(function* () {
    // Keyed by thread: a newer completed run replaces the waiting timer.
    const timers = yield* FiberMap.make<ThreadId>();
    yield* forkParked(
      Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
        event.type === "run.updated" && event.payload.status === "completed"
          ? FiberMap.run(timers, event.threadId, compactWhenDue(event.threadId, event.payload.id))
          : Effect.void,
      ),
    );
    yield* forkParked(recover(timers));
  });
  return { start };
});
