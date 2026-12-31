import { encodePrecheck } from "./scheduledTaskPrecheck.ts";
import { loggedWebhookPrompt } from "./webhookLogPrompt.ts";
import { type ScheduledTaskRow, selectTaskRows } from "./ScheduledTaskRow.ts";
import {
  type ScheduledTask,
  type ScheduledTaskId,
  type ScheduledTaskWebhookDeliveryOutcome,
  type ThreadId,
  scheduledTaskThreadMode,
} from "@ntpo/contracts";
import type { ScheduledTaskService } from "./ScheduledTaskService.ts";
import type { WebhookTriggerRequest } from "./webhookTriggerTypes.ts";
import { taskError } from "./scheduledTaskError.ts";
import { dedupeError } from "./webhookDedupe.ts";
import { redactHeaders, redactQuery } from "./webhookTemplate.ts";
import * as Effect from "effect/Effect";
import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import type * as SqlClient from "effect/sql/SqlClient";
import {
  decodeDeliverySummary,
  deliveryEvidence,
  deliveryHeaders,
  encodeHeadersJson,
  encodeMissingFieldsJson,
  type WebhookDeliveryRow,
} from "./webhookDeliveryRow.ts";

export const CONSECUTIVE_FAILURE_PAUSE_THRESHOLD = 5;

export function activeScheduledFiring(
  sql: SqlClient.SqlClient,
  task: Pick<ScheduledTask, "id" | "createdAt">,
) {
  return sql`SELECT 1 FROM scheduled_task_runs
    WHERE task_id = ${task.id} AND task_created_at = ${task.createdAt}
      AND trigger_kind = 'scheduled' AND status IN ('dispatching', 'queued', 'running')
    LIMIT 1`;
}

// updated_at is the settings boundary. A firing has its own requested_at and completed_at.
export function pauseAfterFailures(
  sql: SqlClient.SqlClient,
  row: { readonly task_id: string; readonly task_created_at: string },
  at: string,
) {
  return sql`
    UPDATE scheduled_tasks SET enabled = 0, next_run_at = NULL, updated_at = ${at}
    WHERE task_id = ${row.task_id} AND created_at = ${row.task_created_at} AND enabled = 1
      AND json_extract(schedule_json, '$.type') <> 'webhook'
      AND (
        SELECT count(*) FROM (
          SELECT status FROM scheduled_task_runs
          WHERE task_id = ${row.task_id} AND task_created_at = ${row.task_created_at}
            AND trigger_kind <> 'webhook' AND requested_at > scheduled_tasks.updated_at
            AND status IN ('completed','failed','interrupted','cancelled','rolled_back')
          ORDER BY requested_at DESC, firing_id DESC LIMIT ${CONSECUTIVE_FAILURE_PAUSE_THRESHOLD}
        ) WHERE status = 'failed'
      ) = ${CONSECUTIVE_FAILURE_PAUSE_THRESHOLD}
    RETURNING task_id
  `;
}

export const PROMPT_TOO_LONG = "The filled-in prompt is too long.";
const WEBHOOK_DELIVERY_RETENTION = 50;
const WEBHOOK_DEDUPE_DELIVERY_RETENTION = 20;
const WEBHOOK_FILTERED_DELIVERY_RETENTION = 20;
const WEBHOOK_DELIVERY_LOG_BODY_LIMIT = 64 * 1024;
const LEGACY_DELIVERY_OUTCOMES: ReadonlySet<string> = new Set([
  "accepted",
  "dispatch_failed",
  "rejected_signature",
  "disabled",
  "rate_limited",
  "expired",
]);

export function taskQueries(sql: SqlClient.SqlClient) {
  const getRows = (id?: ScheduledTaskId) =>
    sql<ScheduledTaskRow>`
      ${selectTaskRows(sql)}
      ${id === undefined ? sql`ORDER BY t.created_at DESC,t.task_id ASC` : sql`WHERE t.task_id = ${id}`}
    `.pipe(NodeSqliteClient.readOnly);

  const findWebhookCredentials = (id: ScheduledTaskId) =>
    getRows(id).pipe(
      Effect.map((rows) =>
        rows[0] === undefined
          ? null
          : { token: rows[0].webhook_token, secret: rows[0].webhook_secret },
      ),
      Effect.mapError((cause) => taskError("Could not load schedule task.", { taskId: id, cause })),
    );

  const keepBaseline = sql`json_extract(scheduled_tasks.precheck_json, '$.command') =
    json_extract(excluded.precheck_json, '$.command')`;

  // Run transitions own run-state columns; settings saves must not overwrite them.
  // Check existence in the write so edits cannot undo concurrent deletion.
  const saveTask = (
    task: ScheduledTask,
    requireExisting: boolean,
    unboundThreadId: ThreadId | null,
    webhook: {
      readonly token: string | null;
      readonly secret: string | null;
      readonly secretChanged: boolean;
      /** The secretRef the new secret came from; null for an inline secret or none. */
      readonly secretRef: string | null;
    },
  ) =>
    sql<{ task_id: string }>`
        INSERT INTO scheduled_tasks (
          task_id,
          title,
          prompt,
          enabled,
          notification_policy,
          schedule_json,
          precheck_json,
          project_id,
          thread_id,
          thread_mode,
          workspace_strategy_json,
          model_selection_json,
          memory_grant_ceiling,
          runtime_mode,
          interaction_mode,
          created_by,
          creation_source,
          created_at,
          updated_at,
          next_run_at,
          last_run_at,
          last_run_status,
          last_run_error,
          run_count,
          webhook_token,
          webhook_secret,
          webhook_secret_ref
        )
        SELECT
          ${task.id},
          ${task.title},
          ${task.prompt},
          ${task.enabled ? 1 : 0},
          ${task.notificationPolicy ?? "all_runs"},
          ${JSON.stringify(task.schedule)},
          ${task.precheck ? encodePrecheck(task.precheck) : null},
          ${task.projectId},
          ${task.threadId},
          ${scheduledTaskThreadMode(task)},
          ${JSON.stringify(task.workspaceStrategy)},
          ${JSON.stringify(task.modelSelection)},
          ${task.memoryGrantCeiling ?? "none"},
          ${task.runtimeMode},
          ${task.interactionMode},
          ${task.createdBy},
          ${task.creationSource},
          ${task.createdAt},
          ${task.updatedAt},
          ${task.nextRunAt},
          ${task.lastRunAt},
          ${task.lastRunStatus},
          ${task.lastRunError},
          ${task.runCount},
          ${webhook.token},
          ${webhook.secret},
          ${webhook.secretRef}
        WHERE ${requireExisting ? 0 : 1} = 1
           OR EXISTS (SELECT 1 FROM scheduled_tasks WHERE task_id = ${task.id})
        ON CONFLICT (task_id)
        DO UPDATE SET
          title = excluded.title,
          prompt = excluded.prompt,
          enabled = excluded.enabled,
          notification_policy = excluded.notification_policy,
          schedule_json = excluded.schedule_json,
          precheck_json = excluded.precheck_json,
          last_precheck_hash = CASE WHEN ${keepBaseline} THEN last_precheck_hash END,
          last_precheck_output = CASE WHEN ${keepBaseline} THEN last_precheck_output END,
          last_precheck_checked_at = CASE WHEN ${keepBaseline} THEN last_precheck_checked_at END,
          project_id = excluded.project_id,
          -- A first run may bind the thread while this save is in flight; only a
          -- switch to new threads unbinds.
          thread_id = CASE
            WHEN excluded.thread_mode = 'new_thread' THEN NULL
            WHEN excluded.project_id != scheduled_tasks.project_id THEN excluded.thread_id
            ELSE COALESCE(excluded.thread_id, NULLIF(scheduled_tasks.thread_id, ${unboundThreadId}))
          END,
          thread_mode = excluded.thread_mode,
          workspace_strategy_json = excluded.workspace_strategy_json,
          model_selection_json = excluded.model_selection_json,
          memory_grant_ceiling = excluded.memory_grant_ceiling,
          runtime_mode = excluded.runtime_mode,
          interaction_mode = excluded.interaction_mode,
          creation_source = excluded.creation_source,
          updated_at = excluded.updated_at,
          next_run_at = excluded.next_run_at,
          -- Only rotate changes a live token, so a save racing a rotation
          -- cannot bring the old URL back.
          webhook_token = CASE
            WHEN excluded.webhook_token IS NULL THEN NULL
            ELSE COALESCE(scheduled_tasks.webhook_token, excluded.webhook_token)
          END,
          webhook_secret = CASE
            WHEN ${webhook.secretChanged ? 1 : 0} = 1 THEN excluded.webhook_secret
            ELSE scheduled_tasks.webhook_secret
          END,
          webhook_secret_ref = CASE
            WHEN ${webhook.secretChanged ? 1 : 0} = 1 THEN excluded.webhook_secret_ref
            ELSE scheduled_tasks.webhook_secret_ref
          END
        RETURNING task_id
      `.pipe(
      Effect.mapError((cause) =>
        taskError("Could not save schedule task.", { taskId: task.id, cause }),
      ),
      Effect.flatMap((rows) =>
        rows.length > 0 ? Effect.void : taskError("Schedule task not found.", { taskId: task.id }),
      ),
    );

  const deleteRow = (id: ScheduledTaskId) =>
    sql
      .withTransaction(
        sql`DELETE FROM scheduled_task_webhook_deliveries WHERE task_id = ${id}`.pipe(
          Effect.andThen(sql`DELETE FROM scheduled_tasks WHERE task_id = ${id}`),
        ),
      )
      .pipe(
        Effect.mapError((cause) =>
          taskError("Could not delete schedule task.", { taskId: id, cause }),
        ),
      );

  return { getRows, findWebhookCredentials, saveTask, deleteRow };
}

export function deliveryQueries(sql: SqlClient.SqlClient) {
  const listWebhookDeliveries: ScheduledTaskService["Service"]["listWebhookDeliveries"] = (
    input,
    projectId,
  ) =>
    sql<WebhookDeliveryRow>`
        SELECT d.*, ${deliveryEvidence(sql)}
        FROM scheduled_task_webhook_deliveries d WHERE task_id = ${input.id}
          ${
            projectId === undefined
              ? sql``
              : sql`AND EXISTS (
            SELECT 1 FROM scheduled_tasks t WHERE t.task_id = d.task_id AND t.project_id = ${projectId}
          )`
          }
        ORDER BY received_at DESC, rowid DESC
      `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => ({
        deliveries: rows
          .filter(
            (row) => input.acceptAnyOutcome === true || LEGACY_DELIVERY_OUTCOMES.has(row.outcome),
          )
          .map(decodeDeliverySummary),
      })),
      Effect.mapError((cause) =>
        taskError("Could not list webhook deliveries.", { taskId: input.id, cause }),
      ),
    );

  const getWebhookDelivery: ScheduledTaskService["Service"]["getWebhookDelivery"] = Effect.fn(
    "ScheduledTaskService.getWebhookDelivery",
  )(function* (input) {
    const rows = yield* sql<WebhookDeliveryRow>`
          SELECT d.*, ${deliveryEvidence(sql)}
          FROM scheduled_task_webhook_deliveries d WHERE task_id = ${input.id} AND delivery_id = ${input.deliveryId}
        `.pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError((cause) =>
        taskError("Could not load webhook delivery.", { taskId: input.id, cause }),
      ),
    );
    const row = rows[0];
    if (
      row === undefined ||
      (input.acceptAnyOutcome !== true && !LEGACY_DELIVERY_OUTCOMES.has(row.outcome))
    ) {
      return yield* taskError("Webhook delivery not found.", { taskId: input.id });
    }
    return {
      delivery: {
        ...decodeDeliverySummary(row),
        query: row.query,
        headers: deliveryHeaders(row),
        body: row.body,
        bodyTruncated: row.body_truncated === 1,
        renderedPrompt: row.rendered_prompt,
      },
    };
  });

  const deliveryRequestBody = (request: WebhookTriggerRequest) => {
    const truncated = request.body.byteLength > WEBHOOK_DELIVERY_LOG_BODY_LIMIT;
    return {
      truncated,
      // Streaming decode drops a character the byte limit split, instead of ending in U+FFFD.
      body: truncated
        ? new TextDecoder().decode(request.body.subarray(0, WEBHOOK_DELIVERY_LOG_BODY_LIMIT), {
            stream: true,
          })
        : request.bodyText,
    };
  };
  const replaceDeliveryRequest = (deliveryId: string, request: WebhookTriggerRequest) => {
    const logged = deliveryRequestBody(request);
    return sql`UPDATE scheduled_task_webhook_deliveries SET
        method = ${request.method}, query = ${redactQuery(request.query)},
        headers_json = ${encodeHeadersJson(redactHeaders(request.headers))}, body = ${logged.body},
        body_bytes = ${request.body.byteLength}, body_truncated = ${logged.truncated ? 1 : 0}
        WHERE delivery_id = ${deliveryId}`.pipe(Effect.asVoid, Effect.mapError(dedupeError));
  };

  // Each suppression bucket retains its own rows, never real run history.
  const deliveryBucket = (outcome: string, error: string | undefined) =>
    outcome === "filtered"
      ? "filtered"
      : outcome === "duplicate" ||
          outcome === "coalesced" ||
          outcome === "rate_limited" ||
          error === PROMPT_TOO_LONG
        ? "dedupe"
        : "main";
  const pruneDeliveries = (taskId: string, retentionBucket: ReturnType<typeof deliveryBucket>) => {
    const rowBucket = sql.literal(`CASE WHEN outcome = 'filtered' THEN 'filtered'
        WHEN outcome IN ('duplicate', 'coalesced', 'rate_limited') OR error = 'The filled-in prompt is too long.' THEN 'dedupe'
        ELSE 'main' END`);
    return sql`
        DELETE FROM scheduled_task_webhook_deliveries
        WHERE task_id = ${taskId} AND ${rowBucket} = ${retentionBucket}
          AND NOT EXISTS (SELECT 1 FROM scheduled_task_webhook_pending p
            WHERE p.delivery_id = scheduled_task_webhook_deliveries.delivery_id)
          AND delivery_id NOT IN (
            SELECT delivery_id FROM scheduled_task_webhook_deliveries
            WHERE task_id = ${taskId} AND ${rowBucket} = ${retentionBucket}
            ORDER BY received_at DESC, rowid DESC
            LIMIT ${retentionBucket === "main" ? WEBHOOK_DELIVERY_RETENTION : retentionBucket === "filtered" ? WEBHOOK_FILTERED_DELIVERY_RETENTION : WEBHOOK_DEDUPE_DELIVERY_RETENTION}
          )
      `;
  };

  const recordDelivery = (input: {
    readonly id: string;
    readonly taskId: ScheduledTaskId;
    readonly receivedAt: string;
    readonly request: WebhookTriggerRequest;
    readonly outcome: ScheduledTaskWebhookDeliveryOutcome;
    readonly signatureVerified: boolean;
    readonly missing: ReadonlyArray<string>;
    readonly renderedPrompt: string | null;
    readonly error?: string;
  }) => {
    const { truncated, body: loggedBody } = deliveryRequestBody(input.request);
    return sql
      .withTransaction(
        Effect.gen(function* () {
          // Conditional on the task existing, so a delivery racing a delete
          // cannot leave rows that a recreated task with the same id would show.
          yield* sql`
              INSERT INTO scheduled_task_webhook_deliveries (
                delivery_id, task_id, received_at, method, query, headers_json, body,
                body_bytes, body_truncated, outcome, signature_verified,
                missing_fields_json, rendered_prompt, error
              )
              SELECT
                ${input.id}, ${input.taskId}, ${input.receivedAt}, ${input.request.method},
                ${redactQuery(input.request.query)},
                ${encodeHeadersJson(redactHeaders(input.request.headers))},
                ${loggedBody},
                ${input.request.body.byteLength}, ${truncated ? 1 : 0}, ${input.outcome},
                ${input.signatureVerified ? 1 : 0}, ${encodeMissingFieldsJson(input.missing)},
                ${input.renderedPrompt === null ? null : loggedWebhookPrompt(input.renderedPrompt)},
                ${input.error ?? null}
              WHERE EXISTS (SELECT 1 FROM scheduled_tasks WHERE task_id = ${input.taskId})
              -- A held request retried after a rate limit reuses its relay
              -- delivery id; the newer attempt replaces the logged one.
              ON CONFLICT (delivery_id) DO UPDATE SET
                outcome = excluded.outcome,
                signature_verified = excluded.signature_verified,
                missing_fields_json = excluded.missing_fields_json,
                rendered_prompt = excluded.rendered_prompt,
                error = excluded.error
            `;
          yield* pruneDeliveries(input.taskId, deliveryBucket(input.outcome, input.error));
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          taskError("Could not record webhook delivery.", { taskId: input.taskId, cause }),
        ),
      );
  };

  const markDeliveryFailed = (deliveryId: string, message: string) =>
    sql
      .withTransaction(
        Effect.gen(function* () {
          const [updated] = yield* sql<{ task_id: string }>`
              UPDATE scheduled_task_webhook_deliveries
              SET outcome = 'dispatch_failed', error = ${message}
              WHERE delivery_id = ${deliveryId}
              RETURNING task_id
            `;
          // An oversized prompt moves the row into the suppression bucket.
          if (updated !== undefined)
            yield* pruneDeliveries(updated.task_id, deliveryBucket("dispatch_failed", message));
        }),
      )
      .pipe(Effect.ignore);

  return {
    listWebhookDeliveries,
    getWebhookDelivery,
    replaceDeliveryRequest,
    recordDelivery,
    markDeliveryFailed,
  };
}
