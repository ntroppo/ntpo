import { loggedWebhookPrompt } from "./webhookLogPrompt.ts";
import { decodeTaskId, decodeRow } from "./scheduledTaskRowDecode.ts";
import { taskError } from "./scheduledTaskError.ts";
import type { ScheduledTaskService } from "./ScheduledTaskService.ts";
import { deliveryQueries, taskQueries, PROMPT_TOO_LONG } from "./scheduledTaskGuard.ts";
import type { SqlError } from "effect/sql/SqlError";
import {
  type ScheduledTaskRun,
  ThreadId,
  type ScheduledTask,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
  ScheduledTaskError,
  ScheduledTaskId,
  ScheduledTaskWebhookDeliveryId,
  type ScheduledTaskWebhookDeliveryOutcome,
} from "@ntpo/contracts";
import * as Cause from "effect/Cause";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import * as Exit from "effect/Exit";
import * as Metric from "effect/Metric";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as Metrics from "../observability/Metrics.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import { makeDueHint } from "./dueTaskHint.ts";
import { iso } from "./Schedule.ts";
import { renderWebhookPrompt } from "./webhookTemplate.ts";
import { routineBindingRevision, type makeScheduledBotRoutines } from "./scheduledBotRoutines.ts";
import { rejectWebhookWhileHeld } from "./webhookAutomationHold.ts";
import { encodeMissingFieldsJson } from "./webhookDeliveryRow.ts";
import * as ScheduledTaskRuns from "./ScheduledTaskRuns.ts";
import {
  acceptImmediateWebhookDedupe,
  acceptWebhookDedupe,
  decodePendingRequest,
  decodePendingTask,
  type PendingWebhookTask,
  encodePendingTask,
  dedupeError,
  releaseWebhookReplay,
} from "./webhookDedupe.ts";
import { describeFailedWebhookFilter, findFailedWebhookFilter } from "./webhookFilter.ts";
import { constantTimeEquals, verifyWebhookSignature } from "./webhookVerification.ts";
import { withLocalTracing } from "@ntpo/shared/relayTracing";
import {
  WebhookDeliverySkipped,
  type WebhookDeliveryOutcome,
  type WebhookTriggerRequest,
} from "./webhookTriggerTypes.ts";
import type { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";

// Reads only queued runs and their messages, so a due firing does not load
// the thread's whole run history. A failed read falls through to the normal
// send, which already handles a missing thread and records the outcome.
export const hasQueuedOccurrence = Effect.fn("ScheduledTaskService.hasQueuedOccurrence")(function* (
  threads: ThreadManagementService["Service"],
  task: ScheduledTask,
  trigger: "scheduled" | "manual" | "webhook",
) {
  if (trigger !== "scheduled" || task.threadId === null) return false;
  const threadId = ThreadId.make(task.threadId);
  return yield* Effect.gen(function* () {
    const { runs } = yield* threads.getThreadRecords(threadId, ["runs"], {
      runStatuses: ["queued"],
    });
    if (runs.length === 0) return false;
    const messageIds = runs.map((run) => run.userMessageId);
    const { messages } = yield* threads.getThreadRecords(threadId, ["messages"], { messageIds });
    const queuedIds = new Set(messageIds);
    return messages.some(
      (message) => queuedIds.has(message.id) && message.scheduledTaskId === task.id,
    );
  }).pipe(Effect.orElseSucceed(() => false));
});

const isScheduledTaskError = Schema.is(ScheduledTaskError);
const WEBHOOK_DEDUPE_LOG_PER_MINUTE = 10;
const WEBHOOK_FILTERED_LOG_PER_MINUTE = 10;
const WEBHOOK_MAX_QUEUED_PER_TASK = 20;
/** Accepted deliveries per task per minute, enforced here as well as on the relay because the tunnel hostname is public too. */
const WEBHOOK_RATE_LIMIT_PER_MINUTE = 60;
const localNow = DateTime.withCurrentZoneLocal(DateTime.nowInCurrentZone);
interface RateWindow {
  readonly accepted: ReadonlyArray<{ readonly at: number }>;
  readonly rejectedLogged: boolean;
}

export interface WebhookAttempt {
  readonly deliveryId: string;
  readonly prompt: string;
  readonly dispatched: Ref.Ref<"accepted" | "failed" | "unknown">;
  /** Set once this attempt's receipt admission commits; launch can only follow it. */
  readonly admitted: Ref.Ref<boolean | "deferred">;
}

export const makeWebhookQueue = Effect.fn("ScheduledTaskService.makeWebhookQueue")(function* ({
  botRoutines,
  findTask,
  runTask,
}: {
  botRoutines: Effect.Success<ReturnType<typeof makeScheduledBotRoutines>>;
  findTask: (id: ScheduledTaskId) => Effect.Effect<ScheduledTask | null, ScheduledTaskError>;
  runTask: (
    task: PendingWebhookTask,
    trigger: "webhook",
    webhook: WebhookAttempt,
  ) => Effect.Effect<
    { firing: ScheduledTaskRun | null },
    ScheduledTaskError | WebhookDeliverySkipped | SqlError
  >;
}) {
  const sql = yield* SqlClient.SqlClient;
  const random = yield* SecureRandom.SecureRandom;
  const scheduledRuns = yield* ScheduledTaskRuns.ScheduledTaskRuns;
  const scheduler = yield* Scheduler.Scheduler;
  const { getRows } = taskQueries(sql);
  const { recordDelivery, replaceDeliveryRequest, markDeliveryFailed } = deliveryQueries(sql);
  const webhookPermits = yield* Ref.make<ReadonlyMap<ScheduledTaskId, Semaphore.Semaphore>>(
    new Map(),
  );
  // Keyed by task id and creation time, so deliveries of a deleted task that
  // finish late release their own count, never a recreated task's.
  const webhookQueued = yield* Ref.make<ReadonlyMap<string, number>>(new Map());
  const webhookRateWindows = yield* Ref.make<ReadonlyMap<ScheduledTaskId, RateWindow>>(new Map());
  const webhookRejectedRateWindows = yield* Ref.make<ReadonlyMap<ScheduledTaskId, RateWindow>>(
    new Map(),
  );
  const webhookDedupeLogWindows = yield* Ref.make<
    ReadonlyMap<ScheduledTaskId, ReadonlyArray<number>>
  >(new Map());
  const pendingInFlight = yield* Ref.make<ReadonlySet<string>>(new Set());
  const webhookFilteredLogWindows = yield* Ref.make<
    ReadonlyMap<ScheduledTaskId, ReadonlyArray<number>>
  >(new Map());
  const pendingWebhooks = makeDueHint();
  const forgetWebhookTask = (id: ScheduledTaskId) =>
    Effect.all(
      [
        Ref.update(webhookRateWindows, (windows) => {
          const next = new Map(windows);
          next.delete(id);
          return next;
        }),
        Ref.update(webhookRejectedRateWindows, (windows) => {
          const next = new Map(windows);
          next.delete(id);
          return next;
        }),
        Ref.update(webhookDedupeLogWindows, (windows) => {
          const next = new Map(windows);
          next.delete(id);
          return next;
        }),
        Ref.update(webhookFilteredLogWindows, (windows) => {
          const next = new Map(windows);
          next.delete(id);
          return next;
        }),
        Ref.update(webhookPermits, (permits) => {
          const next = new Map(permits);
          next.delete(id);
          return next;
        }),
      ],
      { discard: true },
    );

  /** Sliding one-minute window for deliveries that can start work. */
  const takeRateSlot = (
    id: ScheduledTaskId,
    nowMs: number,
    rateWindows = webhookRateWindows,
    reservation = { at: nowMs },
  ) =>
    Ref.modify(
      rateWindows,
      (
        windows,
      ): readonly [
        "allowed" | "first_rejected" | "rejected",
        ReadonlyMap<ScheduledTaskId, RateWindow>,
      ] => {
        const current = windows.get(id);
        const recent = (current?.accepted ?? []).filter((entry) => nowMs - entry.at < 60_000);
        if (recent.length >= WEBHOOK_RATE_LIMIT_PER_MINUTE) {
          const first = current?.rejectedLogged !== true;
          return [
            first ? "first_rejected" : "rejected",
            new Map(windows).set(id, { accepted: recent, rejectedLogged: true }),
          ];
        }
        return [
          "allowed",
          new Map(windows).set(id, { accepted: [...recent, reservation], rejectedLogged: false }),
        ];
      },
    );

  const takeDedupeLogSlot = (id: ScheduledTaskId, nowMs: number) =>
    Ref.modify(webhookDedupeLogWindows, (windows) => {
      const recent = (windows.get(id) ?? []).filter((at) => nowMs - at < 60_000);
      return recent.length >= WEBHOOK_DEDUPE_LOG_PER_MINUTE
        ? ([false, windows] as const)
        : ([true, new Map(windows).set(id, [...recent, nowMs])] as const);
    });
  const releaseReplay = (deliveryId: string) =>
    releaseWebhookReplay(deliveryId).pipe(
      Effect.provideService(SqlClient.SqlClient, sql),
      Effect.mapError(dedupeError),
    );
  /** Sliding one-minute window of filtered requests written to the delivery log. */
  const takeFilteredLogSlot = (id: ScheduledTaskId, nowMs: number) =>
    Ref.modify(
      webhookFilteredLogWindows,
      (windows): readonly [boolean, ReadonlyMap<ScheduledTaskId, ReadonlyArray<number>>] => {
        const recent = (windows.get(id) ?? []).filter((at) => nowMs - at < 60_000);
        return recent.length >= WEBHOOK_FILTERED_LOG_PER_MINUTE
          ? [false, windows]
          : [true, new Map(windows).set(id, [...recent, nowMs])];
      },
    );

  const webhookPermit = Effect.fn("ScheduledTaskService.webhookPermit")(function* (
    id: ScheduledTaskId,
  ) {
    const existing = (yield* Ref.get(webhookPermits)).get(id);
    if (existing !== undefined) return existing;
    const created = yield* Semaphore.make(1);
    return yield* Ref.modify(webhookPermits, (permits) => {
      const raced = permits.get(id);
      return raced === undefined ? [created, new Map(permits).set(id, created)] : [raced, permits];
    });
  });

  const serviceScope = yield* Effect.scope;

  const releaseFailedDelivery = Effect.fn("ScheduledTaskService.releaseFailedDelivery")(
    function* (deliveryId: string) {
      yield* releaseReplay(deliveryId);
      yield* sql`DELETE FROM scheduled_task_webhook_relay_deliveries WHERE relay_delivery_id IN (
          SELECT substr(value, ${"delivery:relay:".length + 1}) FROM scheduled_task_webhook_pending, json_each(delivery_ids_json)
          WHERE delivery_id = ${deliveryId} AND value LIKE 'delivery:relay:%'
        )`.pipe(Effect.mapError(dedupeError));
      if (deliveryId.startsWith("delivery:relay:"))
        yield* sql`DELETE FROM scheduled_task_webhook_relay_deliveries WHERE relay_delivery_id = ${deliveryId.slice("delivery:relay:".length)}`.pipe(
          Effect.mapError(dedupeError),
        );
    },
    (effect) => sql.withTransaction(effect).pipe(Effect.mapError(dedupeError)),
  );

  const cleanupDelivery = Effect.fn("ScheduledTaskService.cleanupDelivery")(function* (
    deliveryId: string,
  ) {
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        if (yield* botRoutines.handedOff(deliveryId)) {
          yield* sql`DELETE FROM scheduled_task_webhook_pending WHERE delivery_id=${deliveryId}`;
          return "handed_off" as const;
        }
        const proof = yield* scheduledRuns.deliveryDispatch(deliveryId);
        const receipt = yield* scheduledRuns.deliveryReceipt(deliveryId);
        if (receipt !== null)
          yield* scheduledRuns.finishDispatch({
            firingId: receipt.firingId,
            acceptedRun: null,
            at: iso(yield* localNow),
            dispatchEvidence: "unresolved",
          });
        if (proof === "failed") {
          yield* markDeliveryFailed(deliveryId, "The run failed to start.");
          yield* releaseFailedDelivery(deliveryId);
        }
        yield* sql`DELETE FROM scheduled_task_webhook_pending WHERE delivery_id=${deliveryId}`;
        return proof;
      }),
    );
  });

  const runWebhookDelivery = Effect.fn("ScheduledTaskService.runWebhookDelivery")(function* (
    task: PendingWebhookTask,
    deliveryId: string,
    prompt: string,
  ) {
    const runOutcome = (outcome: "started" | "skipped" | "failed") =>
      Effect.all([
        Effect.annotateCurrentSpan({ "scheduled_task.webhook.run_outcome": outcome }),
        Metrics.increment(Metrics.webhookRunsTotal, { outcome }),
      ]);
    const dispatched = yield* Ref.make<"accepted" | "failed" | "unknown">("unknown");
    const admitted = yield* Ref.make<boolean | "deferred">(false);
    return yield* runTask(task, "webhook", { deliveryId, prompt, dispatched, admitted }).pipe(
      Effect.flatMap(({ firing }) =>
        Effect.gen(function* () {
          if ((yield* Ref.get(admitted)) === "deferred") return false;
          if (task.routineMode === "work" && (yield* botRoutines.handedOff(deliveryId))) {
            yield* cleanupDelivery(deliveryId);
            return true;
          }
          const status =
            firing?.dispatchStatus ?? (yield* scheduledRuns.deliveryDispatch(deliveryId));
          if (status === "accepted") yield* runOutcome("started");
          else if (status === "failed") {
            yield* runOutcome("failed");
            yield* markDeliveryFailed(deliveryId, "The run failed to start.");
            yield* releaseFailedDelivery(deliveryId);
          } else
            yield* Effect.logWarning("Webhook dispatch outcome is unknown", { taskId: task.id });
          yield* cleanupDelivery(deliveryId);
          return true;
        }),
      ),
      Effect.catchTags({
        WebhookDeliverySkipped: Effect.fn("ScheduledTaskService.skipWebhookDelivery")(
          function* (skipped) {
            const proof = yield* scheduledRuns.deliveryDispatch(deliveryId);
            if (proof !== "accepted") {
              yield* runOutcome("skipped");
              yield* sql.withTransaction(
                Effect.gen(function* () {
                  yield* markDeliveryFailed(deliveryId, skipped.reason);
                  yield* releaseFailedDelivery(deliveryId);
                  yield* sql`DELETE FROM scheduled_task_webhook_pending WHERE delivery_id = ${deliveryId}`;
                }),
              );
            }
            return true;
          },
        ),
      }),
      Effect.catchCause((cause) =>
        Effect.gen(function* () {
          yield* Effect.logWarning("Webhook dispatch failed", { taskId: task.id, cause });
          const prior = yield* Ref.get(dispatched);
          const status = yield* scheduledRuns.deliveryDispatch(deliveryId);
          // Admission never committed, so this attempt never reached launch. Without an
          // accepted or unresolved receipt from an earlier attempt, release like a start failure.
          if (
            !(yield* Ref.get(admitted)) &&
            prior !== "accepted" &&
            status !== "accepted" &&
            ((yield* scheduledRuns.deliveryReceipt(deliveryId))?.dispatchStatus ?? "failed") ===
              "failed"
          ) {
            yield* runOutcome("failed");
            yield* sql
              .withTransaction(
                Effect.gen(function* () {
                  yield* markDeliveryFailed(deliveryId, "The run failed to start.");
                  yield* releaseFailedDelivery(deliveryId);
                  yield* sql`DELETE FROM scheduled_task_webhook_pending WHERE delivery_id=${deliveryId}`;
                }),
              )
              .pipe(Effect.mapError(dedupeError));
            return true;
          }
          if (prior === "accepted" || status === "accepted") yield* runOutcome("started");
          else if (status === "failed") yield* runOutcome("failed");
          yield* cleanupDelivery(deliveryId);
          return true;
        }).pipe(
          Effect.catch((bookkeepingCause) =>
            Effect.logWarning("Could not clean up webhook dispatch", {
              cause,
              bookkeepingCause,
            }).pipe(Effect.as(false)),
          ),
        ),
      ),
    );
  });

  // Delivery attributes belong to the enclosing triggerWebhook span.
  const observeDelivery = Effect.fnUntraced(function* (
    request: WebhookTriggerRequest,
    outcome: WebhookDeliveryOutcome,
    receivedAt: DateTime.DateTime | undefined,
    now: DateTime.DateTime | undefined,
  ) {
    const source = request.relayDeliveryId === undefined ? "direct" : "relay";
    yield* Effect.annotateCurrentSpan({
      "scheduled_task.webhook.outcome": outcome,
      "scheduled_task.webhook.source": source,
    });
    yield* Metrics.increment(Metrics.webhookDeliveriesTotal, { outcome, source });
    if (request.receivedAt !== undefined && receivedAt !== undefined && now !== undefined) {
      const heldMs = Math.max(0, DateTime.toEpochMillis(now) - DateTime.toEpochMillis(receivedAt));
      yield* Effect.annotateCurrentSpan({ "scheduled_task.webhook.held_ms": heldMs });
      yield* Metric.update(Metrics.webhookHeldDelay, Duration.millis(heldMs));
    }
  });

  const triggerWebhook: ScheduledTaskService["Service"]["triggerWebhook"] = (request) =>
    triggerWebhookUnobserved(request).pipe(
      // Accepted deliveries may have queued a coalescing window.
      Effect.ensuring(pendingWebhooks.invalidate),
      Effect.tapError(() => observeDelivery(request, "error", undefined, undefined)),
      Metrics.withMetrics({ timer: Metrics.webhookDeliveryDuration }),
      Effect.withSpan("ScheduledTaskService.triggerWebhook", {
        attributes: {
          "scheduled_task.webhook.method": request.method,
          "scheduled_task.webhook.body_bytes": request.body.byteLength,
          "scheduled_task.webhook.source":
            request.relayDeliveryId === undefined ? "direct" : "relay",
        },
      }),
    );

  // triggerWebhook owns the operation span and its task-id annotation.

  const triggerWebhookUnobserved = Effect.fnUntraced(function* (request: WebhookTriggerRequest) {
    const taskId = decodeTaskId(request.hookId);
    const notFound = observeDelivery(request, "not_found", undefined, undefined).pipe(
      Effect.as({ _tag: "not_found" as const }),
    );
    if (Option.isNone(taskId)) return yield* notFound;
    const rows = yield* getRows(taskId.value).pipe(
      Effect.mapError((cause) =>
        taskError("Could not load schedule task.", { taskId: taskId.value, cause }),
      ),
    );
    const row = rows[0];
    // A wrong token is indistinguishable from an unknown hook, so the URL
    // does not reveal which hooks exist.
    if (
      row === undefined ||
      row.webhook_token === null ||
      !constantTimeEquals(request.token, row.webhook_token)
    ) {
      return yield* notFound;
    }
    const decoded = yield* decodeRow(row);
    const revision = routineBindingRevision(row.owner_json);
    const task = revision === undefined ? decoded : { ...decoded, bindingRevision: revision };
    yield* Effect.annotateCurrentSpan({ "scheduled_task.id": task.id });
    const schedule = task.schedule;
    if (schedule.type !== "webhook") return yield* notFound;
    const held = yield* rejectWebhookWhileHeld(schedule.signature, row.webhook_secret, request);
    if (held !== undefined) return held;
    const now = yield* localNow;
    // Anyone can reach the tunnel directly and set the relay's header, so
    // a receive time is never later than now: a future one would pin the
    // delivery in the log and slip past the task's max age.
    const receivedAt =
      request.receivedAt === undefined
        ? now
        : DateTime.min(
            Option.getOrElse(DateTime.make(request.receivedAt), () => now),
            now,
          );
    const observe = (outcome: WebhookDeliveryOutcome) =>
      observeDelivery(request, outcome, receivedAt, now);
    const deliveryId = ScheduledTaskWebhookDeliveryId.make(
      request.relayDeliveryId === undefined
        ? `delivery:${yield* random
            .uuidV4()
            .pipe(
              Effect.mapError((cause) => taskError("Could not generate delivery id.", { cause })),
            )}`
        : `delivery:relay:${request.relayDeliveryId}`,
    );
    // Claimed in its own table, kept longer than the relay holds a request,
    // because the delivery log is trimmed. A rate-limited delivery stays
    // held on the relay, so it must give up its claim or the next pass
    // would treat it as already delivered.
    let claimAcquired = false;
    const releaseClaim = <A>(result: A) =>
      !claimAcquired || request.relayDeliveryId === undefined
        ? Effect.succeed(result)
        : sql`
                DELETE FROM scheduled_task_webhook_relay_deliveries
                WHERE relay_delivery_id = ${request.relayDeliveryId}
              `.pipe(Effect.ignore, Effect.as(result));
    // From the claim until the run is forked nothing may interrupt: a
    // request dropped in between (the relay hangs up after its timeout)
    // would leave a claimed delivery that never runs, or a queue slot that
    // is never released.
    return yield* Effect.uninterruptible(
      Effect.gen(function* () {
        if (request.relayDeliveryId !== undefined) {
          const claimed = yield* sql<{ relay_delivery_id: string }>`
                INSERT INTO scheduled_task_webhook_relay_deliveries
                  (relay_delivery_id, task_id, seen_at)
                VALUES (${request.relayDeliveryId}, ${task.id}, ${iso(now)})
                ON CONFLICT (relay_delivery_id) DO NOTHING
                RETURNING relay_delivery_id
              `.pipe(
            Effect.mapError((cause) =>
              taskError("Could not record webhook delivery.", { taskId: task.id, cause }),
            ),
          );
          if (claimed.length === 0) {
            yield* observe("duplicate");
            return { _tag: "accepted" as const, deliveryId, outcome: "duplicate" as const };
          }
          claimAcquired = true;
          yield* sql`
                DELETE FROM scheduled_task_webhook_relay_deliveries
                WHERE seen_at < ${iso(DateTime.subtract(now, { hours: 48 }))}
              `.pipe(Effect.ignore);
        }
        const log = (
          outcome: ScheduledTaskWebhookDeliveryOutcome,
          details: {
            readonly signatureVerified?: boolean;
            readonly missing?: ReadonlyArray<string>;
            readonly renderedPrompt?: string;
            readonly error?: string;
          } = {},
        ) =>
          recordDelivery({
            id: deliveryId,
            taskId: task.id,
            receivedAt: iso(receivedAt),
            request,
            outcome,
            signatureVerified: details.signatureVerified ?? false,
            missing: details.missing ?? [],
            renderedPrompt: details.renderedPrompt ?? null,
            ...(details.error === undefined ? {} : { error: details.error }),
          });

        // Reject floods before signature work or rejection-log writes; valid
        // deliveries give this reservation back once validation succeeds.
        const rejectionReservation = { at: DateTime.toEpochMillis(now) };
        const rejectionSlot = yield* takeRateSlot(
          task.id,
          DateTime.toEpochMillis(now),
          webhookRejectedRateWindows,
          rejectionReservation,
        );
        if (rejectionSlot !== "allowed") {
          if (rejectionSlot === "first_rejected") yield* log("rate_limited");
          yield* observe("rate_limited");
          return yield* releaseClaim({
            _tag: "rate_limited",
            outcome: "rate_limited",
          } as const);
        }
        if (!task.enabled) {
          yield* log("disabled");
          yield* observe("disabled");
          return { _tag: "disabled" as const };
        }
        const signature = schedule.signature;
        if (signature !== null || task.routineMode === "work") {
          const verified =
            signature !== null &&
            row.webhook_secret !== null &&
            verifyWebhookSignature({
              signature,
              secret: row.webhook_secret,
              headers: request.headers,
              body: request.body,
            });
          if (!verified) {
            yield* log("rejected_signature");
            yield* observe("rejected_signature");
            return { _tag: "rejected_signature" as const };
          }
        }
        const maxAgeMinutes = schedule.maxDeliveryAgeMinutes ?? null;
        if (
          maxAgeMinutes !== null &&
          DateTime.toEpochMillis(now) - DateTime.toEpochMillis(receivedAt) > maxAgeMinutes * 60_000
        ) {
          yield* log("expired", { signatureVerified: signature !== null });
          yield* observe("expired");
          return { _tag: "expired" as const };
        }

        const refundRejectionSlot = Ref.update(webhookRejectedRateWindows, (windows) => {
          const current = windows.get(task.id);
          if (current === undefined) return windows;
          return new Map(windows).set(task.id, {
            ...current,
            accepted: current.accepted.filter((entry) => entry !== rejectionReservation),
          });
        });
        const failedFilter = findFailedWebhookFilter(schedule.filters ?? [], request);
        const filtered =
          failedFilter === null
            ? yield* botRoutines.ownWorkFilter(task, request)
            : describeFailedWebhookFilter(failedFilter);
        if (filtered !== undefined) {
          if (yield* takeFilteredLogSlot(task.id, DateTime.toEpochMillis(now))) {
            yield* log("filtered", {
              signatureVerified: signature !== null,
              error: filtered,
            });
          }
          yield* refundRejectionSlot;
          yield* observe("filtered");
          return yield* releaseClaim({
            _tag: "accepted" as const,
            deliveryId,
            outcome: "filtered" as const,
          });
        }
        const runWindow = (yield* Ref.get(webhookRateWindows)).get(task.id);
        if (
          schedule.dedupe === undefined &&
          (runWindow?.accepted.filter((entry) => DateTime.toEpochMillis(now) - entry.at < 60_000)
            .length ?? 0) >= WEBHOOK_RATE_LIMIT_PER_MINUTE
        ) {
          if ((yield* takeRateSlot(task.id, DateTime.toEpochMillis(now))) === "first_rejected")
            yield* log("rate_limited");
          yield* observe("rate_limited");
          return yield* releaseClaim({ _tag: "rate_limited", outcome: "rate_limited" } as const);
        }
        const reserve = takeRateSlot(task.id, DateTime.toEpochMillis(now)).pipe(
          Effect.flatMap((slot) => (slot === "allowed" ? Effect.void : Effect.fail(slot))),
        );
        const queueKey = `${task.id}\u0000${task.createdAt}`;
        const checkCapacity = Effect.gen(function* () {
          const [row] = yield* sql<{
            count: number;
          }>`SELECT COUNT(*) AS count FROM scheduled_task_webhook_pending
              WHERE task_id = ${task.id} AND state IN ('pending', 'dispatching', 'running')`;
          if (
            (row?.count ?? 0) +
              ((yield* Ref.get(webhookQueued)).get(queueKey) ?? 0) +
              (task.routineMode === "work" ? yield* botRoutines.outstanding(task.id) : 0) >=
            WEBHOOK_MAX_QUEUED_PER_TASK
          )
            return yield* Effect.fail("queue_full" as const);
        }).pipe(Effect.mapError((cause) => (cause === "queue_full" ? cause : dedupeError(cause))));
        const admit = <A, E>(effect: Effect.Effect<A, E>) =>
          sql.withTransaction(effect).pipe(
            Effect.catch((cause) =>
              cause === "first_rejected" || cause === "rejected" || cause === "queue_full"
                ? Effect.succeed({
                    outcome:
                      cause === "queue_full" ? ("queue_full" as const) : ("rate_limited" as const),
                    log: cause === "first_rejected",
                  })
                : Effect.fail(isScheduledTaskError(cause) ? cause : dedupeError(cause)),
            ),
          );
        const deduped =
          schedule.dedupe === undefined
            ? "run"
            : yield* admit(
                Effect.gen(function* () {
                  const outcome = yield* acceptWebhookDedupe(
                    task,
                    request,
                    deliveryId,
                    DateTime.toEpochMillis(now),
                    reserve,
                    takeDedupeLogSlot(task.id, DateTime.toEpochMillis(now)),
                    checkCapacity,
                    (ownerId) => replaceDeliveryRequest(ownerId, request),
                  ).pipe(Effect.provideService(SqlClient.SqlClient, sql));
                  if (
                    outcome === "pending" ||
                    outcome === "coalesced" ||
                    (outcome === "duplicate" &&
                      (yield* takeDedupeLogSlot(task.id, DateTime.toEpochMillis(now))))
                  )
                    yield* log(outcome === "pending" ? "accepted" : outcome, {
                      signatureVerified: signature !== null,
                    });
                  return outcome;
                }),
              );
        if (typeof deduped !== "string") {
          yield* refundRejectionSlot;
          if (deduped.log) yield* log("rate_limited");
          yield* observe(deduped.outcome);
          return yield* releaseClaim({ _tag: "rate_limited", outcome: deduped.outcome } as const);
        }
        if (deduped !== "run") {
          if (deduped !== "coalesced" && deduped !== "coalesced_unlogged")
            yield* refundRejectionSlot;
          const outcome =
            deduped === "pending"
              ? "accepted"
              : deduped === "coalesced_unlogged"
                ? "coalesced"
                : deduped;
          yield* observe(outcome);
          if (deduped === "duplicate")
            return yield* releaseClaim({ _tag: "accepted", deliveryId, outcome } as const);
          claimAcquired = false;
          return { _tag: "accepted", deliveryId, outcome } as const;
        }
        const frameId = yield* random.randomBytes(6).pipe(
          Effect.map((bytes) => Buffer.from(bytes).toString("hex")),
          Effect.mapError((cause) => taskError("Could not generate frame id.", { cause })),
        );
        const rendered = renderWebhookPrompt(task.prompt, request, frameId);
        // Providers trim the prompt before checking, so whitespace around
        // it is free.
        if (rendered.prompt.trim().length > PROVIDER_SEND_TURN_MAX_INPUT_CHARS) {
          yield* log("dispatch_failed", {
            signatureVerified: signature !== null,
            missing: rendered.missing,
            renderedPrompt: rendered.prompt,
            error: PROMPT_TOO_LONG,
          });
          yield* releaseReplay(deliveryId);
          yield* observe("prompt_too_long");
          return yield* releaseClaim({
            _tag: "accepted" as const,
            deliveryId,
            outcome: "prompt_too_long" as const,
          });
        }
        // Bound the deliveries one task holds, so steady traffic to a stuck
        // task cannot pile up parked fibers.
        yield* refundRejectionSlot;
        let queueReserved = false;
        const release = Effect.suspend(() => {
          if (!queueReserved) return Effect.void;
          queueReserved = false;
          return Ref.update(webhookQueued, (counts) => {
            const next = new Map(counts);
            const count = (next.get(queueKey) ?? 1) - 1;
            if (count <= 0) next.delete(queueKey);
            else next.set(queueKey, count);
            return next;
          });
        });
        // Serialize immediate reservations with persisted window admission.
        const reserveImmediate = Effect.gen(function* () {
          yield* checkCapacity;
          yield* reserve;
          if (task.routineMode === "work") return;
          yield* Ref.update(webhookQueued, (counts) =>
            new Map(counts).set(queueKey, (counts.get(queueKey) ?? 0) + 1),
          );
          queueReserved = true;
        });
        const admitted = yield* admit(
          Effect.gen(function* () {
            const outcome = yield* acceptImmediateWebhookDedupe(
              task,
              request,
              deliveryId,
              DateTime.toEpochMillis(now),
              reserveImmediate,
            ).pipe(Effect.provideService(SqlClient.SqlClient, sql));
            if (outcome === "duplicate") {
              if (yield* takeDedupeLogSlot(task.id, DateTime.toEpochMillis(now)))
                yield* log("duplicate", { signatureVerified: signature !== null });
            } else
              yield* log("accepted", {
                signatureVerified: signature !== null,
                missing: rendered.missing,
                renderedPrompt: rendered.prompt,
              });
            return outcome;
          }),
        ).pipe(Effect.onError(() => release));
        if (typeof admitted !== "string") {
          yield* release;
          if (admitted.log) yield* log("rate_limited");
          yield* observe(admitted.outcome);
          return yield* releaseClaim({
            _tag: "rate_limited",
            outcome: admitted.outcome,
          } as const);
        }
        if (admitted === "duplicate") {
          yield* release;
          yield* observe("duplicate");
          return yield* releaseClaim({
            _tag: "accepted",
            deliveryId,
            outcome: "duplicate",
          } as const);
        }
        yield* observe("accepted");
        const permit = yield* webhookPermit(task.id);
        yield* runWebhookDelivery(task, deliveryId, rendered.prompt).pipe(
          permit.withPermits(1),
          Effect.ensuring(release),
          withLocalTracing,
          Effect.forkIn(serviceScope),
        );
        // Dispatch owns the accepted delivery now; retries must keep its claim.
        claimAcquired = false;
        return { _tag: "accepted" as const, deliveryId, outcome: "accepted" as const };
      }).pipe(
        Effect.onError(() =>
          Effect.all([
            releaseClaim(undefined),
            (request.relayDeliveryId === undefined || claimAcquired
              ? releaseReplay(deliveryId)
              : Effect.void
            ).pipe(Effect.ignore),
          ]),
        ),
      ),
    );
  });

  const dispatchPending = Effect.fn("ScheduledTaskService.dispatchPendingWebhooks")(function* () {
    const now = DateTime.toEpochMillis(yield* localNow);
    if (yield* pendingWebhooks.isIdle(now)) return;
    const readVersion = yield* pendingWebhooks.version;
    yield* sql`UPDATE scheduled_task_webhook_pending SET state = 'dispatching' WHERE state = 'pending' AND due_at <= ${now}`;
    const tasks = yield* sql<{ task_id: ScheduledTaskId }>`
        SELECT DISTINCT task_id FROM scheduled_task_webhook_pending WHERE state IN ('dispatching', 'running', 'completed', 'failed')
      `.pipe(NodeSqliteClient.readOnly);
    // Workers can leave rows behind to retry, so keep polling while any are claimed.
    if (tasks.length === 0) {
      const [next] = yield* sql<{ due_at: number | null }>`
          SELECT MIN(due_at) AS due_at FROM scheduled_task_webhook_pending WHERE state = 'pending'
        `.pipe(NodeSqliteClient.readOnly);
      yield* pendingWebhooks.record(readVersion, next?.due_at ?? Infinity, now);
    }
    yield* Effect.forEach(
      tasks,
      ({ task_id: taskId }) => {
        // One worker per task waits on its permit, then drains persisted rows in order.
        // Other tasks remain independent and ticks never reload an active task's payloads.
        const dispatch = Effect.gen(function* () {
          while (true) {
            const [entry] = yield* sql<{
              delivery_id: string;
              task_json: string;
              request_json: string;
              state: string;
            }>`
              SELECT delivery_id, task_json, request_json, state FROM scheduled_task_webhook_pending
              WHERE task_id = ${taskId} AND state IN ('dispatching', 'running', 'completed', 'failed') ORDER BY due_at, rowid LIMIT 1
            `.pipe(NodeSqliteClient.readOnly);
            if (entry === undefined) return;
            const remove = sql`DELETE FROM scheduled_task_webhook_pending WHERE delivery_id = ${entry.delivery_id}`;
            const receipt = yield* scheduledRuns.deliveryReceipt(entry.delivery_id);
            if (entry.state !== "dispatching" || receipt !== null) {
              yield* cleanupDelivery(entry.delivery_id);
              continue;
            }
            const current = yield* findTask(taskId);
            const stored = yield* decodePendingTask(entry.task_json).pipe(Effect.result);
            if (
              stored._tag === "Success" &&
              stored.success.routineMode === "work" &&
              current?.enabled &&
              current.routineMode === "work" &&
              current.createdAt === stored.success.createdAt &&
              current.projectId === stored.success.projectId &&
              current.threadId === stored.success.threadId &&
              (yield* scheduledRuns.intakeBusy(current))
            )
              return;
            const prepared = yield* Effect.gen(function* () {
              const snapshot = yield* Effect.fromResult(stored);
              const task =
                current?.createdAt === snapshot.createdAt && current.prompt !== snapshot.prompt
                  ? { ...snapshot, prompt: current.prompt }
                  : snapshot;
              const request = yield* decodePendingRequest(entry.request_json);
              const frameId = Buffer.from(yield* random.randomBytes(6)).toString("hex");
              return {
                task,
                taskJson: task === snapshot ? null : yield* encodePendingTask(task),
                rendered: renderWebhookPrompt(task.prompt, request, frameId),
              };
            }).pipe(Effect.exit);
            if (Exit.isFailure(prepared)) {
              if (Cause.hasInterruptsOnly(prepared.cause))
                return yield* Effect.failCause(prepared.cause);
              yield* markDeliveryFailed(
                entry.delivery_id,
                "The pending webhook payload could not be prepared.",
              );
              yield* releaseFailedDelivery(entry.delivery_id);
              yield* remove;
              continue;
            }
            const { task, taskJson, rendered } = prepared.value;
            if (rendered.prompt.trim().length > PROVIDER_SEND_TURN_MAX_INPUT_CHARS) {
              yield* markDeliveryFailed(entry.delivery_id, PROMPT_TOO_LONG);
              yield* releaseFailedDelivery(entry.delivery_id);
            } else {
              if (taskJson !== null)
                yield* sql`UPDATE scheduled_task_webhook_pending SET task_json = ${taskJson} WHERE delivery_id = ${entry.delivery_id}`;
              yield* sql`UPDATE scheduled_task_webhook_deliveries SET outcome = 'accepted', error = NULL, rendered_prompt = ${loggedWebhookPrompt(rendered.prompt)}, missing_fields_json = ${encodeMissingFieldsJson(rendered.missing)} WHERE delivery_id = ${entry.delivery_id}`;
              if (!(yield* runWebhookDelivery(task, entry.delivery_id, rendered.prompt))) return;
            }
            yield* remove;
          }
        });
        return Effect.acquireUseRelease(
          Ref.modify(pendingInFlight, (active) =>
            active.has(taskId)
              ? ([false, active] as const)
              : ([true, new Set(active).add(taskId)] as const),
          ),
          (reserved) =>
            reserved
              ? webhookPermit(taskId).pipe(
                  Effect.flatMap((permit) => dispatch.pipe(permit.withPermits(1))),
                  Effect.catch((cause) =>
                    Effect.logWarning("Pending webhook dispatch failed", { cause }),
                  ),
                  Effect.withSpan("ScheduledTaskService.dispatchPendingWebhook", { root: true }),
                )
              : Effect.void,
          (reserved) =>
            reserved
              ? Ref.update(pendingInFlight, (active) => {
                  const next = new Set(active);
                  next.delete(taskId);
                  return next;
                })
              : Effect.void,
        ).pipe(Effect.forkIn(serviceScope));
      },
      { discard: true },
    );
  });
  yield* scheduler.register("webhook-coalescing", dispatchPending());

  return { forgetWebhookTask, triggerWebhook };
});
