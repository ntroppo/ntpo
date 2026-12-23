import type { NtpoMcpToolDefinition } from "./ntpoMcpToolPresentation.ts";

export const lifecycleToolDefinitions = (
  tool: (
    labels: NtpoMcpToolDefinition["labels"],
    summaryAction: NtpoMcpToolDefinition["summaryAction"],
  ) => NtpoMcpToolDefinition,
) => ({
  ntpo_queue_resume: tool(
    ["Resume", "Resuming", "Requested resumption of", "a thread queue"],
    "thread-update",
  ),
  ntpo_queue_receipt: tool(
    ["Read", "Reading", "Read", "a queue resumption receipt"],
    "thread-read",
  ),
  ntpo_queued_run_start: tool(
    ["Start", "Starting", "Requested a start of", "a queued run"],
    "thread-update",
  ),
  ntpo_queued_run_receipt: tool(
    ["Read", "Reading", "Read", "a queued run start receipt"],
    "thread-read",
  ),
  ntpo_thread_delete: tool(
    ["Delete", "Deleting", "Requested deletion of", "an inactive thread"],
    "thread-update",
  ),
  ntpo_thread_lifecycle_receipt: tool(
    ["Read", "Reading", "Read", "a thread deletion receipt"],
    "thread-read",
  ),
  ntpo_provider_session_detach: tool(
    ["Disconnect", "Disconnecting", "Requested disconnection of", "a provider session"],
    "thread-update",
  ),
  ntpo_provider_session_receipt: tool(
    ["Read", "Reading", "Read", "a provider session disconnection receipt"],
    "thread-read",
  ),
});
