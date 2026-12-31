import type { MemoryTaskGrantCeiling } from "@ntpo/contracts";
import type * as SqlClient from "effect/sql/SqlClient";

// Task lists and due scans never need the captured command output.
export const selectTaskRows = (sql: SqlClient.SqlClient) => sql`
  SELECT t.task_id, t.title, t.prompt, t.enabled, t.notification_policy, t.schedule_json,
    t.precheck_json, t.project_id, t.thread_id, t.thread_mode, t.workspace_strategy_json,
    t.model_selection_json, t.memory_grant_ceiling, t.runtime_mode, t.interaction_mode,
    t.created_by, t.creation_source, t.created_at, t.updated_at, t.next_run_at, t.last_run_at,
    t.last_run_status, t.last_run_error, t.run_count, t.webhook_token, t.webhook_secret,
    t.webhook_secret_ref, t.owner_json, r.snapshot_json AS last_run_json
  FROM scheduled_tasks t
  LEFT JOIN scheduled_task_runs r ON r.firing_id=t.last_firing_id AND r.task_id=t.task_id AND r.task_created_at=t.created_at`;

export interface ScheduledTaskRow {
  readonly memory_grant_ceiling?: MemoryTaskGrantCeiling;
  readonly task_id: string;
  readonly title: string;
  readonly prompt: string;
  readonly enabled: number;
  readonly notification_policy: string;
  readonly schedule_json: string;
  readonly precheck_json: string | null;
  readonly project_id: string;
  readonly thread_id: string | null;
  readonly thread_mode: string;
  readonly workspace_strategy_json: string;
  readonly model_selection_json: string;
  readonly runtime_mode: string;
  readonly interaction_mode: string;
  readonly created_by: string;
  readonly creation_source: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly next_run_at: string | null;
  readonly last_run_at: string | null;
  readonly last_run_status: string;
  readonly last_run_error: string | null;
  readonly last_run_json: string | null;
  readonly run_count: number;
  readonly webhook_token: string | null;
  readonly webhook_secret: string | null;
  readonly webhook_secret_ref: string | null;
  readonly owner_json?: string | null;
}

export interface ScheduledTaskPrecheckRow {
  readonly last_precheck_hash: string | null;
  readonly last_precheck_output: string | null;
  readonly last_precheck_checked_at: string | null;
}
