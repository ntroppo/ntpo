import { makeTaskPrecheck } from "./scheduledTaskPrecheck.ts";
import { resolveThreadMode } from "./scheduledTaskThreadMode.ts";
import { hasQueuedOccurrence, makeWebhookQueue, type WebhookAttempt } from "./queuedOccurrence.ts";
import { taskQueries, deliveryQueries } from "./scheduledTaskGuard.ts";
import { decodeRow, listDueTasks } from "./scheduledTaskRowDecode.ts";
import { dispatchFailureDetails, taskError } from "./scheduledTaskError.ts";
import { prepareScheduledWebhook } from "./prepareScheduledWebhook.ts";
import { prepareScheduledTaskNotificationPrompt } from "./scheduledTaskNotificationPrompt.ts";
import { withRecentRuns } from "./scheduledTaskRecentRuns.ts";
import * as ScheduledTaskRuns from "./ScheduledTaskRuns.ts";
import * as ChannelBotDirectory from "../channels/ChannelBotDirectory.ts";
import {
  CommandId,
  MessageId,
  type ProjectId,
  ScheduledTask,
  ScheduledTaskError,
  ScheduledTaskId,
  ThreadId,
  type MemoryTaskGrantCeiling,
  type ScheduledTaskDeleteInput,
  type ScheduledTaskDeleteResult,
  type ScheduledTaskGetWebhookDeliveryInput,
  type ScheduledTaskGetWebhookDeliveryResult,
  type ScheduledTaskListResult,
  type ScheduledTaskListWebhookDeliveriesInput,
  type ScheduledTaskListWebhookDeliveriesResult,
  type ScheduledTaskMutationResult,
  type ScheduledTaskRotateWebhookTokenInput,
  type ScheduledTaskRunNowInput,
  type ScheduledTaskRunNowResult,
  type ScheduledTaskSetEnabledInput,
  type ScheduledTaskUpsertInput,
  type ScheduledTaskWebhookUrlUnavailableReason,
  scheduledTaskThreadMode,
} from "@ntpo/contracts";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import { currentMemoryAccess } from "../memory/MemoryAccess.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as SecretRequests from "../secrets/SecretRequests.ts";
import * as ServerSettings from "../serverSettings.ts";
import { makeDueHint } from "./dueTaskHint.ts";
import { isMissedFixedTimeRun, isSameSchedule, iso, nextRunAt } from "./Schedule.ts";
import type { PendingWebhookTask } from "./webhookDedupe.ts";
import type { WebhookAutomationHeldError } from "./webhookAutomationHold.ts";
import {
  BOT_ROUTINE_NEEDS_OWNER,
  makeScheduledBotRoutines,
  ROUTINE_MESSAGE_PREFIX,
  type RoutineOwner,
} from "./scheduledBotRoutines.ts";

export { WEBHOOK_ROUTE_PREFIX } from "./webhookEndpoint.ts";
export { listDueTasks };

const isScheduledTaskError = Schema.is(ScheduledTaskError);

export interface WebhookOrigin {
  readonly relayHookBaseUrl: string | null;
  /** Why relayHookBaseUrl is null, when the link state could be read. */
  readonly unavailableReason?: ScheduledTaskWebhookUrlUnavailableReason | undefined;
}

const ENDPOINT_KEY = /^[0-9a-f]{16}$/;

export function relayHookBaseUrl(input: {
  readonly relayUrl: string;
  readonly tunnelName: string | undefined;
}): string | null {
  const endpointKey = input.tunnelName?.split("-").at(-1);
  const relayUrl = input.relayUrl.replace(/\/+$/, "");
  if (relayUrl === "" || endpointKey === undefined || !ENDPOINT_KEY.test(endpointKey)) {
    return null;
  }
  return `${relayUrl}/v1/hooks/${endpointKey}`;
}

export class ScheduledTaskWebhookOrigin extends Context.Reference<Effect.Effect<WebhookOrigin>>(
  "ntpo/scheduledTasks/ScheduledTaskWebhookOrigin",
  {
    defaultValue: () => Effect.succeed({ relayHookBaseUrl: null }),
  },
) {}

import {
  WebhookDeliverySkipped,
  type WebhookDeliveryOutcome,
  type WebhookTriggerRequest,
  type WebhookTriggerResult,
} from "./webhookTriggerTypes.ts";
export type { WebhookDeliveryOutcome, WebhookTriggerRequest, WebhookTriggerResult };

/** Server-captured authority; never decoded from a public task mutation. */
export interface CapturedTaskMemoryGrant {
  readonly memoryGrantCeiling: MemoryTaskGrantCeiling;
  /** The authenticated person, for routines bound to a ntpo bot conversation. */
  readonly owner?: RoutineOwner;
}

export class ScheduledTaskService extends Context.Service<
  ScheduledTaskService,
  {
    readonly list: () => Effect.Effect<ScheduledTaskListResult, ScheduledTaskError>;
    readonly subscribeList: () => Stream.Stream<ScheduledTaskListResult, ScheduledTaskError>;
    readonly upsert: (
      input: ScheduledTaskUpsertInput,
      captured?: CapturedTaskMemoryGrant,
    ) => Effect.Effect<ScheduledTaskMutationResult, ScheduledTaskError>;
    /** Recaptures authority while changing the enabled flag. */
    readonly setEnabled: (
      input: ScheduledTaskSetEnabledInput,
      captured?: CapturedTaskMemoryGrant,
    ) => Effect.Effect<ScheduledTaskMutationResult, ScheduledTaskError>;
    readonly delete: (
      input: ScheduledTaskDeleteInput,
      owner?: RoutineOwner,
    ) => Effect.Effect<ScheduledTaskDeleteResult, ScheduledTaskError>;
    /** Deletes only tasks that still target this thread, including their webhook deliveries. */
    readonly deleteForThread: (threadId: ThreadId) => Effect.Effect<void, ScheduledTaskError>;
    /** Points tasks bound to these threads at the project the threads moved to. */
    readonly moveThreadTasks: (input: {
      readonly threadIds: ReadonlyArray<ThreadId>;
      readonly projectId: ProjectId;
    }) => Effect.Effect<void, ScheduledTaskError>;
    /** The dispatched thread, or null if dispatch failed; a first run binds a one-thread task. */
    readonly runNow: (
      input: ScheduledTaskRunNowInput,
    ) => Effect.Effect<
      ScheduledTaskRunNowResult & { readonly threadId: ThreadId | null },
      ScheduledTaskError
    >;
    readonly rotateWebhookToken: (
      input: ScheduledTaskRotateWebhookTokenInput,
      owner?: RoutineOwner,
    ) => Effect.Effect<ScheduledTaskMutationResult, ScheduledTaskError>;
    readonly listWebhookDeliveries: (
      input: ScheduledTaskListWebhookDeliveriesInput,
      projectId?: ProjectId,
    ) => Effect.Effect<ScheduledTaskListWebhookDeliveriesResult, ScheduledTaskError>;
    readonly getWebhookDelivery: (
      input: ScheduledTaskGetWebhookDeliveryInput,
    ) => Effect.Effect<ScheduledTaskGetWebhookDeliveryResult, ScheduledTaskError>;
    /**
     * Verifies, logs and dispatches one webhook request. Returns as soon as the
     * delivery is logged; the run itself continues in the background so senders
     * with short timeouts get their answer immediately.
     */
    readonly triggerWebhook: (
      request: WebhookTriggerRequest,
    ) => Effect.Effect<WebhookTriggerResult, ScheduledTaskError | WebhookAutomationHeldError>;
  }
>()("ntpo/scheduledTasks/ScheduledTaskService") {}

const localNow = DateTime.withCurrentZoneLocal(DateTime.nowInCurrentZone);

export const layer = Layer.effect(
  ScheduledTaskService,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const random = yield* SecureRandom.SecureRandom;
    const scheduledRuns = yield* ScheduledTaskRuns.ScheduledTaskRuns;
    const threadLaunch = yield* ThreadLaunchService.ThreadLaunchService;
    const threadManagement = yield* ThreadManagementService.ThreadManagementService;
    const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
    const secretRequests = yield* SecretRequests.SecretRequests;
    const scheduler = yield* Scheduler.Scheduler;
    const readWebhookOrigin = yield* ScheduledTaskWebhookOrigin;
    const precheck = yield* makeTaskPrecheck();
    const botRoutines = yield* makeScheduledBotRoutines();
    const memoryPolicy = yield* Effect.serviceOption(ServerSettings.MemoryProviderCommittedPolicy);
    const readMemoryPolicy = Option.isSome(memoryPolicy)
      ? memoryPolicy.value.read
      : Effect.succeed({ policyReady: false, enableAgentMemoryAccess: false, epoch: 0 });
    const projectTask = (
      task: ScheduledTask,
      policy: { readonly policyReady: boolean; readonly enableAgentMemoryAccess: boolean },
    ) => {
      const { currentMemoryAccess: _previous, ...saved } = task;
      const access = currentMemoryAccess({
        ...policy,
        readOnly: false,
        memoryGrantCeiling: task.memoryGrantCeiling,
      });
      // RuntimePolicyV2.resolve may read project/provider state and a future
      // launch has no destination yet. Only definitive denials are known here.
      return access.access === "none" ? { ...saved, currentMemoryAccess: access } : saved;
    };
    const projectTaskResult = <A extends ScheduledTaskMutationResult>(result: A) =>
      readMemoryPolicy.pipe(
        Effect.map((policy) => ({ ...result, task: projectTask(result.task, policy) })),
      );
    const activeRuns = yield* Ref.make<ReadonlySet<ScheduledTaskId>>(new Set());
    // Sliding(1) coalesces the dirty-signal: every notification triggers a
    // full list() re-emit anyway, so a slow subscriber only ever needs the
    // latest signal — an unbounded backlog would just grow memory.
    const changesPubSub = yield* PubSub.sliding<void>(1);
    const dueTasks = makeDueHint();
    // Every scheduled_tasks write that can change next_run_at, enabled or run state notifies.
    const notifyChanged = dueTasks.invalidate.pipe(
      Effect.andThen(PubSub.publish(changesPubSub, undefined)),
      Effect.asVoid,
    );

    const { getRows, findWebhookCredentials, saveTask, deleteRow } = taskQueries(sql);
    const { listWebhookDeliveries, getWebhookDelivery } = deliveryQueries(sql);
    const listRows = Effect.fn("ScheduledTaskService.listRows")(function* () {
      const rows = yield* getRows();
      const origin = yield* readWebhookOrigin;
      return yield* Effect.forEach(rows, (row) => decodeRow(row, origin), { concurrency: 1 });
    });

    const findTask = Effect.fn("ScheduledTaskService.findTask")(function* (id: ScheduledTaskId) {
      const rows = yield* getRows(id).pipe(
        Effect.mapError((cause) =>
          taskError("Could not load schedule task.", { taskId: id, cause }),
        ),
      );
      const row = rows[0];
      if (row === undefined) return null;
      return yield* decodeRow(row, yield* readWebhookOrigin);
    });

    const newWebhookToken = random.randomBytes(32).pipe(
      Effect.map((bytes) => Buffer.from(bytes).toString("base64url")),
      Effect.mapError((cause) => taskError("Could not generate webhook token.", { cause })),
    );

    const loadTask = Effect.fn("ScheduledTaskService.loadTask")(function* (id: ScheduledTaskId) {
      const task = yield* findTask(id);
      if (task === null) {
        return yield* taskError("Schedule task not found.", { taskId: id });
      }
      return task;
    });

    const cleanUpDeletedLaunch = Effect.fn("ScheduledTaskService.cleanUpDeletedLaunch")(
      function* (threadId: ThreadId) {
        const shell = yield* threadManagement.getThreadShell(threadId);
        if (shell === null || shell.deletedAt != null) yield* deleteForThread(threadId);
      },
      Effect.catchCause((cause) =>
        Effect.logWarning("Could not check the scheduled task's launched thread.", cause),
      ),
    );

    const runTask = Effect.fn("ScheduledTaskService.runTask")(function* (
      task: PendingWebhookTask,
      trigger: "scheduled" | "manual" | "webhook",
      webhook?: WebhookAttempt,
    ) {
      const run = Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const startedAt = yield* localNow;
          const startedAtIso = iso(startedAt);

          // The in-memory snapshot may be stale: re-read before touching run
          // state. The task may have been deleted, paused, or postponed since
          // the poll loaded it — none of those may fire.
          const active = yield* findTask(task.id);
          if (active === null) {
            if (webhook !== undefined) {
              return yield* new WebhookDeliverySkipped({
                reason: "The task was deleted before this delivery ran.",
              });
            }
            if (trigger !== "scheduled") {
              return yield* taskError("Schedule task not found.", { taskId: task.id });
            }
            return { task, threadId: null, firing: null };
          }
          if (
            webhook !== undefined &&
            (yield* sql`SELECT 1 FROM scheduled_task_webhook_pending WHERE delivery_id = ${webhook.deliveryId} AND state = 'completed'`.pipe(
              NodeSqliteClient.readOnly,
            )).length > 0
          ) {
            const firing = yield* scheduledRuns.deliveryReceipt(webhook.deliveryId);
            return { task: active, threadId: firing?.threadId ?? null, firing };
          }
          const skipped = { task: active, threadId: null, firing: null };
          const parsedNextRunAt =
            active.nextRunAt === null ? Option.none() : DateTime.make(active.nextRunAt);
          if (
            trigger === "scheduled" &&
            (!active.enabled ||
              Option.isNone(parsedNextRunAt) ||
              DateTime.toEpochMillis(parsedNextRunAt.value) > DateTime.toEpochMillis(startedAt))
          ) {
            return skipped;
          }
          if (yield* hasQueuedOccurrence(threadManagement, active, trigger)) {
            yield* rescheduleMissedRun(active, startedAt, "previous occurrence still queued");
            return skipped;
          }
          // A queued delivery must not run a task that was paused, deleted and
          // recreated under the same id, or switched to another trigger while
          // it waited for its turn.
          if (webhook !== undefined) {
            const reason =
              active.createdAt !== task.createdAt ||
              active.routineMode !== task.routineMode ||
              (task.routineMode === "work" &&
                (task.projectId !== active.projectId || task.threadId !== active.threadId))
                ? "The task was replaced before this delivery ran."
                : active.schedule.type !== "webhook"
                  ? "The task's trigger changed before this delivery ran."
                  : !active.enabled
                    ? "The task was paused before this delivery ran."
                    : null;
            if (reason !== null) return yield* new WebhookDeliverySkipped({ reason });
          }

          const fireKey =
            webhook === undefined
              ? `${active.id}:${DateTime.toEpochMillis(startedAt)}:${trigger}`
              : `${active.id}:webhook:${webhook.deliveryId}`;
          const commandId = CommandId.make(`scheduled-task:${fireKey}`);
          // A routine in a ntpo bot conversation becomes channel input, never a direct send.
          const routine = yield* botRoutines.kind(active);
          const check =
            routine.type === "unowned" ? null : yield* restore(precheck(active, trigger));
          if (check?.status === "no_change") {
            yield* notifyChanged;
            return skipped;
          }
          const link = routine.type === "linkable" && check?.status !== "failed";
          const base = webhook?.prompt ?? active.prompt;
          const text = check?.status === "changed" ? base + "\n\n" + check.delta : base;
          const messageId = MessageId.make(
            `${link ? ROUTINE_MESSAGE_PREFIX : "scheduled-task-message:"}${fireKey}`,
          );
          const admission = Effect.gen(function* () {
            if (active.routineMode === "work")
              yield* botRoutines.verifyAdmission(task, webhook?.deliveryId, routine);
            const claim = yield* scheduledRuns.begin({
              task: active,
              precheck: check?.status === "changed" ? check : undefined,
              firingId: commandId,
              messageId,
              requestedAt: startedAtIso,
              triggerKind: trigger,
              webhookDeliveryId: webhook?.deliveryId ?? null,
            });
            if (webhook !== undefined && claim.dispatch)
              yield* sql`UPDATE scheduled_task_webhook_pending SET state='running' WHERE delivery_id=${webhook.deliveryId}`;
            if (link && claim.dispatch)
              yield* botRoutines.link({
                task: { ...active, prompt: text },
                owner: routine.owner,
                firingId: commandId,
                at: startedAtIso,
                ...(webhook === undefined ? {} : { webhook }),
              });
            return claim;
          });
          const claim = yield* webhook === undefined && !link
            ? admission
            : sql.withTransaction(admission);
          if (webhook !== undefined)
            yield* Ref.set(webhook.admitted, claim.deferred ? "deferred" : true);
          if (claim.deferred) {
            if (trigger === "scheduled")
              yield* rescheduleMissedRun(
                active,
                startedAt,
                "previous scheduled occurrence still active",
              );
            return skipped;
          }
          yield* notifyChanged;
          if (link)
            return {
              task: active,
              threadId: active.threadId,
              firing: yield* scheduledRuns.readFiring(commandId),
            };
          if (!claim.dispatch) {
            const firing = yield* scheduledRuns.finishDispatch({
              firingId: commandId,
              acceptedRun: null,
              at: startedAtIso,
              dispatchEvidence: "unresolved",
            });
            return {
              task: (yield* findTask(task.id)) ?? active,
              threadId: firing.threadId,
              firing,
            };
          }
          const threadMode = scheduledTaskThreadMode(active);
          // A bound thread can move to another project (No project to a project) while
          // this fires. Follow it; one move needs at most two retries. Same ids replay safely.
          const sendBound = (
            threadId: ThreadId,
            projectId: ProjectId,
            prompt: string,
            retries: number,
          ): ReturnType<typeof threadManagement.sendToThread> =>
            threadManagement
              .sendToThread({
                projectId,
                commandId,
                threadId,
                messageId,
                scheduledTaskId: active.id,
                memoryGrantCeiling: active.memoryGrantCeiling ?? "none",
                text: prompt,
                attachments: [],
                mode: "queue",
                ...(threadMode === "fresh_session" ? { freshContext: true } : {}),
                createdBy: active.createdBy,
                creationSource: active.creationSource,
              })
              .pipe(
                Effect.catchTags({
                  ThreadManagementThreadNotFoundError: (error) =>
                    retries === 0
                      ? Effect.fail(error)
                      : threadManagement.getThreadShell(threadId).pipe(
                          Effect.orElseSucceed(() => null),
                          Effect.flatMap((shell) =>
                            shell === null || shell.projectId === projectId
                              ? Effect.fail(error)
                              : sendBound(threadId, shell.projectId, prompt, retries - 1),
                          ),
                        ),
                }),
              );
          const dispatchFailure = (cause: unknown) =>
            taskError("Could not dispatch schedule task.", { cause });
          // Finalization rechecks durable acceptance even when the dispatch call fails.
          const dispatch = Effect.gen(function* () {
            if (routine.type === "unowned") return yield* taskError(BOT_ROUTINE_NEEDS_OWNER);
            if (check?.status === "failed") return yield* taskError(check.error);
            const prompt = yield* prepareScheduledTaskNotificationPrompt(active, text);
            return yield* active.threadId === null
              ? threadLaunch
                  .launch({
                    commandId,
                    projectId: active.projectId,
                    title: active.title,
                    titleRenamed: true,
                    modelSelection: active.modelSelection,
                    runtimeMode: active.runtimeMode,
                    interactionMode: active.interactionMode,
                    workspaceStrategy: active.workspaceStrategy,
                    initialMessage: {
                      messageId,
                      scheduledTaskId: active.id,
                      memoryGrantCeiling: active.memoryGrantCeiling ?? "none",
                      text: prompt,
                      attachments: [],
                    },
                    createdBy: active.createdBy,
                    creationSource: active.creationSource,
                  })
                  .pipe(
                    Effect.tap((launched) =>
                      threadMode === "new_thread"
                        ? Effect.void
                        : cleanUpDeletedLaunch(launched.threadId),
                    ),
                    Effect.map((launched) => ({
                      threadId: launched.threadId,
                      run:
                        launched.projection.runs.find((c) => c.userMessageId === messageId) ?? null,
                    })),
                    Effect.mapError(dispatchFailure),
                  )
              : sendBound(ThreadId.make(active.threadId), active.projectId, prompt, 2).pipe(
                  Effect.map((sent) => ({ threadId: sent.run.threadId, run: sent.run })),
                  Effect.mapError(dispatchFailure),
                );
          });
          const result = yield* restore(dispatch).pipe(Effect.exit);

          return yield* Effect.uninterruptible(
            Effect.gen(function* () {
              const at = iso(yield* localNow);
              const { dispatchEvidence, dispatchError } = dispatchFailureDetails(result);
              if (
                webhook !== undefined &&
                (yield* scheduledRuns.deliveryDispatch(webhook.deliveryId)) === "accepted"
              )
                yield* Ref.set(webhook.dispatched, "accepted");
              const bookkeep = Effect.gen(function* () {
                const firing = yield* scheduledRuns.finishDispatch({
                  firingId: commandId,
                  acceptedRun: result._tag === "Success" ? result.value.run : null,
                  at,
                  dispatchEvidence,
                  dispatchError,
                });
                if (webhook !== undefined) {
                  yield* Ref.update(webhook.dispatched, (prior) =>
                    prior === "accepted"
                      ? prior
                      : firing.dispatchStatus === "accepted"
                        ? "accepted"
                        : firing.dispatchStatus === "failed"
                          ? "failed"
                          : "unknown",
                  );
                  yield* sql`UPDATE scheduled_task_webhook_pending SET state=${firing.dispatchStatus === "accepted" ? "completed" : "failed"}
                WHERE delivery_id=${webhook.deliveryId} AND state NOT IN ('completed','failed')`;
                }
                return firing;
              });
              const firing = yield* webhook === undefined
                ? bookkeep
                : sql.withTransaction(bookkeep);
              yield* notifyChanged;
              return {
                task: (yield* findTask(task.id)) ?? { ...active, lastRun: firing },
                threadId: firing.threadId,
                firing,
              };
            }),
          ).pipe(
            Effect.onError((cause) =>
              scheduledRuns
                .finishDispatch({
                  firingId: commandId,
                  acceptedRun: null,
                  at: startedAtIso,
                  dispatchEvidence: "unresolved",
                })
                .pipe(
                  Effect.catch((bookkeepingCause) =>
                    Effect.logWarning("Could not recover scheduled dispatch", {
                      cause,
                      bookkeepingCause,
                    }),
                  ),
                ),
            ),
          );
        }),
      );
      return yield* Effect.acquireUseRelease(
        Ref.modify(activeRuns, (active) => {
          if (active.has(task.id)) return [false, active] as const;
          const next = new Set(active);
          next.add(task.id);
          return [true, next] as const;
        }),
        (reserved) =>
          reserved
            ? run
            : trigger !== "scheduled"
              ? Effect.fail(taskError("Schedule task is already running.", { taskId: task.id }))
              : Effect.succeed({ task, threadId: null, firing: null }),
        (reserved) =>
          reserved
            ? Ref.update(activeRuns, (active) => {
                const next = new Set(active);
                next.delete(task.id);
                return next;
              })
            : Effect.void,
      );
    });

    const rescheduleMissedRun = Effect.fn("ScheduledTaskService.rescheduleMissedRun")(function* (
      task: ScheduledTask,
      now: DateTime.DateTime,
      reason = "missed",
      runError?: string,
    ) {
      const next = nextRunAt(task, now);
      yield* Effect.logInfo("Skipping schedule task run", {
        taskId: task.id,
        reason,
        missedRunAt: task.nextRunAt,
        rescheduledTo: next,
      });
      // `task` can be a stale batch snapshot; a run or edit since then already moved the row on.
      // A missed slot detaches the last firing so clients show this failure instead of its run.
      const updated = yield* sql`
        UPDATE scheduled_tasks
        SET next_run_at = ${next}
            ${runError === undefined ? sql`` : sql`, last_run_status = 'failed', last_run_error = ${runError}, last_firing_id = NULL`}
        WHERE task_id = ${task.id}
          AND created_at = ${task.createdAt} AND enabled = 1
          AND next_run_at IS ${task.nextRunAt}
          AND last_run_at IS ${task.lastRunAt}
        RETURNING task_id
      `.pipe(
        Effect.mapError((cause) =>
          taskError("Could not reschedule missed schedule task run.", { taskId: task.id, cause }),
        ),
      );
      if (updated.length > 0) yield* notifyChanged;
    });

    const runDueTasks = Effect.fn("ScheduledTaskService.runDueTasks")(function* () {
      const now = yield* localNow;
      const nowMs = DateTime.toEpochMillis(now);
      if (yield* dueTasks.isIdle(nowMs)) return;
      const readVersion = yield* dueTasks.version;
      const [next] = yield* sql<{ next_run_at: string | null }>`
        SELECT MIN(next_run_at) AS next_run_at FROM scheduled_tasks
        WHERE enabled = 1 AND next_run_at IS NOT NULL
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) => taskError("Could not list schedule tasks.", { cause })),
      );
      // Compare as text like listDueTasks: expanded years (`+011533-…`) sort first but parse far ahead.
      const nextRunAt = next?.next_run_at ?? null;
      if (nextRunAt === null || nextRunAt > iso(now)) {
        const nextDueAt =
          nextRunAt === null
            ? Option.some(Infinity)
            : DateTime.make(nextRunAt).pipe(Option.map(DateTime.toEpochMillis));
        if (Option.isSome(nextDueAt) && nextDueAt.value > nowMs) {
          yield* dueTasks.record(readVersion, nextDueAt.value, nowMs);
        }
        return;
      }
      const tasks = yield* listDueTasks(now).pipe(
        Effect.mapError((cause) => taskError("Could not list schedule tasks.", { cause })),
      );
      const due = tasks.flatMap((task) =>
        task.nextRunAt === null ? [] : [{ task, dueAt: DateTime.makeUnsafe(task.nextRunAt) }],
      );
      yield* Effect.forEach(
        due,
        ({ task, dueAt }) =>
          Effect.suspend(() =>
            isMissedFixedTimeRun(task.schedule, dueAt, now)
              ? rescheduleMissedRun(
                  task,
                  now,
                  "missed",
                  "Missed a scheduled run because the server was not running at that time.",
                )
              : runTask(task, "scheduled"),
          ).pipe(
            Effect.catch((cause) =>
              Effect.logWarning("Scheduled task run failed", { taskId: task.id, cause }),
            ),
          ),
        { concurrency: 1, discard: true },
      );
    });

    yield* scheduledRuns.reconcile;

    yield* scheduler.register("scheduled-tasks", runDueTasks());

    const { forgetWebhookTask, triggerWebhook } = yield* makeWebhookQueue({
      botRoutines,
      findTask,
      runTask,
    });

    const list: ScheduledTaskService["Service"]["list"] = () =>
      sql.withTransaction(Effect.flatMap(listRows(), (tasks) => withRecentRuns(sql, tasks))).pipe(
        NodeSqliteClient.readOnly,
        Effect.flatMap((tasks) =>
          readMemoryPolicy.pipe(
            Effect.map((policy) => ({
              tasks: tasks.map((task) => projectTask(task, policy)),
              timeZone: DateTime.zoneToString(DateTime.zoneMakeLocal()),
            })),
          ),
        ),
        Effect.mapError((cause) => taskError("Could not list schedule tasks.", { cause })),
      );

    const subscribeList: ScheduledTaskService["Service"]["subscribeList"] = () =>
      Stream.unwrap(
        Effect.gen(function* () {
          // Subscribe before taking the snapshot so a change landing between
          // the two is buffered by the subscription rather than dropped.
          const subscription = yield* PubSub.subscribe(changesPubSub);
          const runSubscription = yield* scheduledRuns.subscribeChanges;
          const taskChanges = Stream.merge(
            Stream.fromSubscription(subscription),
            Stream.fromSubscription(runSubscription),
          );
          const changes = Option.isSome(memoryPolicy)
            ? Stream.merge(
                taskChanges,
                (yield* memoryPolicy.value.subscribeRotations).pipe(
                  Stream.drop(1),
                  Stream.map(() => undefined),
                ),
              )
            : taskChanges;
          return Stream.concat(
            Stream.fromEffect(list()),
            changes.pipe(Stream.mapEffect(() => list())),
          );
        }),
      );

    const upsert: ScheduledTaskService["Service"]["upsert"] = Effect.fn(
      "ScheduledTaskService.upsert",
    )(function* (input, captured) {
      const now = yield* localNow;
      const uuid =
        input.commandId === undefined
          ? yield* random
              .uuidV4()
              .pipe(
                Effect.mapError((cause) =>
                  taskError("Could not generate schedule task id.", { cause }),
                ),
              )
          : null;
      const id =
        input.id ??
        ScheduledTaskId.make(
          input.commandId ? `scheduled-task:${input.commandId}` : `scheduled-task:${uuid}`,
        );
      // Resolve the id before lookup so commandId replays keep their run history.
      const existingTask = yield* findTask(id);
      const routineMode = input.routineMode ?? existingTask?.routineMode;
      const resolvedMode = resolveThreadMode(input, existingTask);
      const keptThreadId =
        input.threadId ?? (input.unbindThread === true ? null : (existingTask?.threadId ?? null));
      // A bound thread belongs to its project, so moving the task leaves it for a new one.
      const movedOffThread =
        existingTask !== null &&
        existingTask.projectId !== input.projectId &&
        keptThreadId === existingTask.threadId;
      const threadId =
        routineMode === "work"
          ? input.threadId === undefined
            ? (existingTask?.threadId ?? null)
            : input.threadId
          : resolvedMode === "new_thread" || movedOffThread
            ? null
            : keptThreadId;
      const owner = yield* botRoutines.checkUpsert(
        { taskId: id, threadId, schedule: input.schedule, routineMode },
        captured?.owner,
        existingTask,
      );
      const { schedule, webhook } = yield* prepareScheduledWebhook({
        input,
        existingTask,
        id,
        work: routineMode === "work",
        findWebhookCredentials: findWebhookCredentials(id),
        newWebhookToken,
      }).pipe(Effect.provideService(SecretRequests.SecretRequests, secretRequests));
      const workspaceStrategy: ScheduledTask["workspaceStrategy"] =
        input.workspaceStrategy.type === "worktree" &&
        (yield* managedFolders.isScratchProject(input.projectId))
          ? { type: "root" }
          : input.workspaceStrategy;
      const scheduleUnchanged =
        existingTask !== null &&
        existingTask.enabled === input.enabled &&
        isSameSchedule(existingTask.schedule, schedule);
      const notificationPolicy =
        input.notificationPolicy ?? existingTask?.notificationPolicy ?? "all_runs";
      if (
        notificationPolicy === "important_updates" &&
        ((input.threadId ?? null) === null || threadId === null)
      )
        return yield* taskError("Important updates requires an existing thread.", { taskId: id });
      const task: ScheduledTask = {
        id,
        notificationPolicy,
        precheck:
          input.precheck === undefined ? existingTask?.precheck : (input.precheck ?? undefined),
        ...(routineMode === "work" ? { routineMode } : {}),
        title: input.title,
        prompt: input.prompt,
        enabled: input.enabled,
        schedule,
        projectId: input.projectId,
        threadId,
        // ntpo bot answers its routines in their conversation, so a routine always continues it.
        threadMode: owner === null ? resolvedMode : "continue",
        workspaceStrategy,
        modelSelection: input.modelSelection,
        memoryGrantCeiling:
          routineMode === "work" ? "none" : (captured?.memoryGrantCeiling ?? "none"),
        runtimeMode: routineMode === "work" ? "approval-required" : input.runtimeMode,
        interactionMode: input.interactionMode,
        createdBy: existingTask?.createdBy ?? input.createdBy ?? "user",
        creationSource: input.creationSource ?? "web",
        createdAt: existingTask?.createdAt ?? iso(now),
        updatedAt: iso(now),
        nextRunAt: scheduleUnchanged
          ? existingTask.nextRunAt
          : nextRunAt({ enabled: input.enabled, schedule }, now),
        lastRunAt: existingTask?.lastRunAt ?? null,
        lastRunStatus: existingTask?.lastRunStatus ?? "never",
        lastRunError: existingTask?.lastRunError ?? null,
        runCount: existingTask?.runCount ?? 0,
      };
      const save = saveTask(
        task,
        input.requireExisting === true,
        threadId === null && input.unbindThread === true ? (existingTask?.threadId ?? null) : null,
        webhook,
      );
      yield* botRoutines.saveWithOwner(save, task, owner);
      return { task: (yield* findTask(id)) ?? task };
    });

    const setEnabled: ScheduledTaskService["Service"]["setEnabled"] = Effect.fn(
      "ScheduledTaskService.setEnabled",
    )(function* (input, captured) {
      const existing = yield* loadTask(input.id);
      yield* botRoutines.checkEnable(existing, input.enabled, captured?.owner);
      const memoryGrantCeiling =
        existing.routineMode === "work" ? "none" : (captured?.memoryGrantCeiling ?? "none");
      if (
        existing.enabled === input.enabled &&
        (existing.memoryGrantCeiling ?? "none") === memoryGrantCeiling
      )
        return { task: existing };
      const now = yield* localNow;
      const next =
        existing.enabled === input.enabled
          ? existing.nextRunAt
          : nextRunAt({ enabled: input.enabled, schedule: existing.schedule }, now);
      // RETURNING so a task deleted between the load and this UPDATE is a
      // visible not-found error, not a false success.
      const updated = yield* sql<{ task_id: string }>`
          UPDATE scheduled_tasks
          SET enabled = ${input.enabled ? 1 : 0},
              memory_grant_ceiling = ${memoryGrantCeiling},
              next_run_at = ${next},
              updated_at = ${iso(now)}
          WHERE task_id = ${input.id}
          RETURNING task_id
        `.pipe(
        Effect.mapError((cause) =>
          taskError("Could not update schedule task.", { taskId: input.id, cause }),
        ),
      );
      if (updated.length === 0) {
        return yield* taskError("Schedule task not found.", { taskId: input.id });
      }
      return {
        task: {
          ...existing,
          enabled: input.enabled,
          memoryGrantCeiling,
          nextRunAt: next,
          updatedAt: iso(now),
        },
      };
    });

    const deleteTask: ScheduledTaskService["Service"]["delete"] = (input, owner) =>
      transactionalMutation(
        Effect.gen(function* () {
          if ((yield* findTask(input.id))?.routineMode === "work")
            yield* botRoutines.requireWorkOwner(input.id, owner);
          yield* deleteRow(input.id);
        }),
      ).pipe(Effect.andThen(forgetWebhookTask(input.id)), Effect.as({ id: input.id }));

    const deleteForThread: ScheduledTaskService["Service"]["deleteForThread"] = Effect.fn(
      "ScheduledTaskService.deleteForThread",
    )(function* (threadId: ThreadId) {
      // Check the current binding in the transaction: an automation may have
      // been unbound or moved since thread deletion queued this cleanup.
      const removed = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`
            DELETE FROM scheduled_task_webhook_deliveries
            WHERE task_id IN (SELECT task_id FROM scheduled_tasks WHERE thread_id = ${threadId})
          `;
            return yield* sql<{ task_id: ScheduledTaskId }>`
            DELETE FROM scheduled_tasks WHERE thread_id = ${threadId} RETURNING task_id
          `;
          }),
        )
        .pipe(
          Effect.mapError((cause) =>
            taskError("Could not delete thread's schedule tasks.", { cause }),
          ),
        );
      yield* Effect.forEach(removed, ({ task_id }) => forgetWebhookTask(task_id), {
        discard: true,
      });
      if (removed.length > 0) yield* notifyChanged;
    });

    const moveThreadTasks: ScheduledTaskService["Service"]["moveThreadTasks"] = Effect.fn(
      "ScheduledTaskService.moveThreadTasks",
    )(function* (input) {
      if (input.threadIds.length === 0) return;
      const moved = yield* sql<{ task_id: ScheduledTaskId }>`
        UPDATE scheduled_tasks SET project_id = ${input.projectId}
        WHERE project_id != ${input.projectId} AND thread_id IN ${sql.in(input.threadIds)}
          AND (CASE WHEN json_valid(owner_json) THEN json_extract(owner_json, '$.routineMode') END) IS NOT 'work'
        RETURNING task_id
      `.pipe(
        Effect.mapError((cause) =>
          taskError("Could not move the thread's schedule tasks.", { cause }),
        ),
      );
      if (moved.length > 0) yield* notifyChanged;
    });

    const runNow: ScheduledTaskService["Service"]["runNow"] = Effect.fn(
      "ScheduledTaskService.runNow",
    )(function* (input: ScheduledTaskRunNowInput) {
      const task = yield* loadTask(input.id);
      if (task.schedule.type === "webhook") {
        return yield* taskError("Webhook tasks run when their URL receives a request.", {
          taskId: input.id,
        });
      }
      return yield* runTask(task, "manual").pipe(
        Effect.map(({ task, threadId }) => ({ task, threadId })),
        Effect.mapError((cause) =>
          isScheduledTaskError(cause)
            ? cause
            : taskError("Could not run schedule task.", { taskId: input.id, cause }),
        ),
      );
    });

    const rotateWebhookToken: ScheduledTaskService["Service"]["rotateWebhookToken"] = Effect.fn(
      "ScheduledTaskService.rotateWebhookToken",
    )(function* (input, owner) {
      const task = yield* loadTask(input.id);
      if (task.routineMode === "work") yield* botRoutines.requireWorkOwner(input.id, owner);
      if (task.schedule.type !== "webhook") {
        return yield* taskError("Only webhook tasks have a URL token.", { taskId: input.id });
      }
      const token = yield* newWebhookToken;
      const now = yield* localNow;
      // Matching created_at keeps a rotation from landing on a task deleted
      // and recreated under the same id since it was loaded.
      const updated = yield* sql<{ task_id: string }>`
          UPDATE scheduled_tasks
          SET webhook_token = ${token}, updated_at = ${iso(now)}
          WHERE task_id = ${input.id} AND created_at = ${task.createdAt}
          RETURNING task_id
        `.pipe(
        Effect.mapError((cause) =>
          taskError("Could not rotate webhook token.", { taskId: input.id, cause }),
        ),
      );
      if (updated.length === 0) {
        return yield* taskError("Schedule task was deleted or replaced.", { taskId: input.id });
      }
      return { task: yield* loadTask(input.id) };
    });

    const transactionalMutation = <A>(operation: Effect.Effect<A, ScheduledTaskError>) =>
      sql.withTransaction(operation).pipe(
        Effect.catchTags({
          SqlError: (cause) => Effect.fail(taskError("Could not update schedule task.", { cause })),
        }),
        Effect.tap(() => notifyChanged),
      );

    return ScheduledTaskService.of({
      list,
      subscribeList,
      upsert: (input, captured) =>
        transactionalMutation(upsert(input, captured)).pipe(Effect.flatMap(projectTaskResult)),
      setEnabled: (input, captured) =>
        transactionalMutation(setEnabled(input, captured)).pipe(Effect.flatMap(projectTaskResult)),
      delete: deleteTask,
      deleteForThread,
      moveThreadTasks,
      runNow: (input) => runNow(input).pipe(Effect.flatMap(projectTaskResult)),
      rotateWebhookToken: (input, owner) =>
        transactionalMutation(rotateWebhookToken(input, owner)).pipe(
          Effect.flatMap(projectTaskResult),
        ),
      listWebhookDeliveries,
      getWebhookDelivery,
      triggerWebhook,
    });
  }),
).pipe(Layer.provide(Layer.merge(ScheduledTaskRuns.layer, ChannelBotDirectory.layer)));
