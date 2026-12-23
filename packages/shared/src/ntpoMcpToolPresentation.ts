import { pullRequestToolDefinitions } from "./ntpoMcpPullRequestToolPresentation.ts";
import { lifecycleToolDefinitions } from "./ntpoMcpLifecycleToolPresentation.ts";
import { ntpoCallTarget } from "@ntpo/contracts/agentSurface/callArguments";
import { resolveAgentSurfaceEntry } from "@ntpo/contracts/agentSurface/resolve";

import { type NtpoMcpToolDefinition, tool } from "./ntpoMcpToolDefinition.ts";
import { normalizeNtpoMcpToolLabel } from "./ntpoMcpToolLabel.ts";

export type { NtpoMcpToolDefinition, NtpoMcpToolSummaryAction } from "./ntpoMcpToolDefinition.ts";

export type NtpoMcpToolLogo = "t3-code";

export interface NtpoMcpToolPresentation {
  readonly displayName: string;
  readonly logo: NtpoMcpToolLogo;
}

const NTPO_MCP_SERVER_ALIASES = new Set(["ntpo", "ntpodirect", "ntpo-direct", "ntpo_direct"]);

const NTPO_MCP_TOOLS: Readonly<Record<string, NtpoMcpToolDefinition>> = {
  ...lifecycleToolDefinitions(tool),
  ...pullRequestToolDefinitions,
  ntpo_thread_turn_diff: tool(["Read", "Reading", "Read", "a turn's diff"], "read-diff"),
  ntpo_thread_diff: tool(["Read", "Reading", "Read", "a thread's diff"], "read-diff"),
  orchestrator_capabilities: tool(
    ["Get", "Getting", "Got", "orchestration capabilities"],
    "capabilities",
  ),
  delegate_task: tool(["Delegate", "Delegating", "Delegated", "a child task"], "delegate"),
  task_status: tool(["Get", "Getting", "Got", "delegated task status"], "task-status"),
  ntpo_review_findings_record: tool(
    ["Record", "Recording", "Recorded", "review finding decisions"],
    "thread-update",
  ),
  ntpo_review_findings_export: tool(
    ["Export", "Exporting", "Exported", "review finding history"],
    "thread-read",
  ),
  task_cancel: tool(
    ["Cancel", "Canceling", "Requested cancellation of", "a delegated task"],
    "task-cancel",
  ),
  schedule_task: tool(
    ["Schedule", "Scheduling", "Scheduled", "a recurring task"],
    "schedule-create",
  ),
  list_scheduled_tasks: tool(["List", "Listing", "Listed", "scheduled tasks"], "schedule-list"),
  update_scheduled_task: tool(
    ["Update", "Updating", "Updated", "a scheduled task"],
    "schedule-update",
  ),
  delete_scheduled_task: tool(
    ["Delete", "Deleting", "Requested deletion of", "a scheduled task"],
    "schedule-delete",
  ),
  request_secret: tool(["Ask for", "Asking for", "Asked for", "a secret"], "secret-request"),
  ntpo_handoff_withdraw: tool(
    ["Withdraw", "Withdrawing", "Withdrew", "an approval request"],
    "environment-update",
  ),
  create_threads: tool(["Create", "Creating", "Created", "ntpo threads"], "thread-create"),
  ntpo_thread_list: tool(["List", "Listing", "Listed", "ntpo threads"], "thread-list"),
  ntpo_thread_read: tool(["Read", "Reading", "Read", "an ntpo thread"], "thread-read"),
  ntpo_thread_send: tool(["Send", "Sending", "Sent", "to an ntpo thread"], "thread-send"),
  ntpo_thread_wait: tool(["Wait", "Waiting", "Waited", "for an ntpo thread"], "thread-wait"),
  ntpo_thread_status: tool(
    ["Check", "Checking", "Checked", "an ntpo thread's status"],
    "thread-read",
  ),
  ntpo_thread_replication_set: tool(
    ["Set", "Setting", "Set", "checkpoint replication"],
    "thread-watch",
  ),
  ntpo_thread_checkpoint_capture: tool(
    ["Copy", "Copying", "Copied", "a thread checkpoint"],
    "thread-watch",
  ),
  ntpo_thread_checkpoint_reconcile: tool(
    ["Check", "Checking", "Checked", "a checkpoint recovery"],
    "thread-watch",
  ),
  ntpo_thread_checkpoint_restore: tool(
    ["Restore", "Restoring", "Restored", "a thread checkpoint"],
    "thread-watch",
  ),
  ntpo_thread_handoff_host: tool(
    ["Recover", "Recovering", "Recovered", "a watched thread"],
    "thread-watch",
  ),
  ntpo_thread_watch: tool(["Watch", "Watching", "Watched", "an ntpo thread"], "thread-watch"),
  ntpo_thread_unwatch: tool(
    ["Stop watching", "Stopping watch of", "Stopped watching", "an ntpo thread"],
    "thread-unwatch",
  ),
  ntpo_thread_watch_list: tool(
    ["List", "Listing", "Listed", "watched ntpo threads"],
    "thread-watch-list",
  ),
  ntpo_origin_report: tool(["Report", "Reporting", "Reported", "to the origin"], "thread-send"),
  ntpo_origin_report_receipt: tool(
    ["Read", "Reading", "Read", "an origin report receipt"],
    "thread-read",
  ),
  ntpo_origin_report_wait: tool(["Wait", "Waiting", "Waited", "for origin reports"], "thread-wait"),
  ntpo_origin_resolve_binding: tool(
    ["Resolve", "Resolving", "Resolved", "a lost remote launch"],
    "thread-wait",
  ),
  ntpo_origin_bound_delete: tool(
    ["Delete", "Deleting", "Requested deletion of", "a bound origin thread"],
    "thread-update",
  ),
  ntpo_origin_bound_delete_receipt: tool(
    ["Read", "Reading", "Read", "a bound delete receipt"],
    "thread-read",
  ),
  ntpo_origin_force_stop: tool(
    ["Force stop", "Force stopping", "Force stopped", "a bound origin task"],
    "thread-update",
  ),
  ntpo_workflow_stop: tool(
    ["Stop", "Stopping", "Requested a stop for", "a workflow"],
    "workflow-stop",
  ),
  ntpo_message_show: tool(["Send", "Sending", "Sent", "a message"], "message-show"),
  ntpo_background_wait: tool(
    ["Update", "Updating", "Updated", "background waits"],
    "background-wait",
  ),
  ntpo_thread_interrupt: tool(
    ["Interrupt", "Interrupting", "Requested an interrupt of", "an ntpo thread"],
    "thread-interrupt",
  ),
  ntpo_thread_retry: tool(
    ["Retry", "Retrying", "Retried", "an ntpo thread's workspace preparation"],
    "thread-send",
  ),
  ntpo_worktree_handoff: tool(
    ["Hand off", "Handing off", "Handed off", "thread to a git worktree"],
    "worktree-handoff",
  ),
  ntpo_worktree_status: tool(
    ["Get", "Getting", "Got", "thread worktree status"],
    "worktree-status",
  ),
  preview_status: tool(["Get", "Getting", "Got", "preview browser status"], "browser", "browser"),
  preview_logs: tool(["Read", "Reading", "Read", "preview browser logs"], "browser", "browser"),
  preview_open: tool(
    ["Open", "Opening", "Opened", "a page in the preview browser"],
    "browser",
    "browser",
  ),
  preview_navigate: tool(
    ["Navigate", "Navigating", "Navigated", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_back: tool(
    ["Go back in", "Going back in", "Went back in", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_forward: tool(
    ["Go forward in", "Going forward in", "Went forward in", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_reload: tool(
    ["Reload", "Reloading", "Reloaded", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_dialog: tool(
    ["Respond", "Responding", "Responded", "to a preview browser dialog"],
    "browser",
    "browser",
  ),
  preview_snapshot: tool(
    ["Take a snapshot of", "Taking a snapshot of", "Took a snapshot of", "the preview page"],
    "browser",
    "browser",
    "Snapshot the preview page",
  ),
  preview_click: tool(
    ["Click", "Clicking", "Clicked", "in the preview browser"],
    "browser",
    "browser",
  ),
  preview_press: tool(
    ["Press", "Pressing", "Pressed", "a key in the preview browser"],
    "browser",
    "browser",
  ),
  preview_type: tool(["Type", "Typing", "Typed", "in the preview browser"], "browser", "browser"),
  preview_hover: tool(
    ["Hover", "Hovering", "Hovered", "in the preview browser"],
    "browser",
    "browser",
  ),
  preview_select: tool(
    ["Choose", "Choosing", "Chose", "an option in the preview browser"],
    "browser",
    "browser",
  ),
  preview_drag: tool(
    ["Drag", "Dragging", "Dragged", "in the preview browser"],
    "browser",
    "browser",
  ),
  preview_upload: tool(
    ["Upload", "Uploading", "Uploaded", "files to the preview browser"],
    "browser",
    "browser",
  ),
  preview_scroll: tool(
    ["Scroll", "Scrolling", "Scrolled", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_resize: tool(
    ["Resize", "Resizing", "Resized", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_evaluate: tool(
    ["Evaluate", "Evaluating", "Evaluated", "script in the preview browser"],
    "browser",
    "browser",
  ),
  preview_wait_for: tool(
    ["Wait", "Waiting", "Waited", "for the preview page"],
    "browser",
    "browser",
  ),
  preview_set_appearance: tool(
    ["Set", "Setting", "Set", "preview browser appearance"],
    "browser",
    "browser",
  ),
  preview_recording_start: tool(
    ["Start", "Starting", "Started", "recording the preview browser"],
    "browser",
    "browser",
  ),
  preview_recording_stop: tool(
    ["Stop", "Stopping", "Stopped", "recording the preview browser"],
    "browser",
    "browser",
  ),
  device_list: tool(["List", "Listing", "Listed", "simulators and emulators"], "device", "device"),
  device_open: tool(
    ["Open", "Opening", "Opened", "a device in the Device panel"],
    "device",
    "device",
  ),
  device_screenshot: tool(
    ["Take a screenshot of", "Taking a screenshot of", "Took a screenshot of", "the device"],
    "device",
    "device",
  ),
  device_close: tool(["Close", "Closing", "Closed", "a device"], "device", "device"),
  run_scheduled_task_now: tool(
    ["Run", "Running", "Requested a run of", "a scheduled task"],
    "schedule-run",
  ),
  ntpo_queue_list: tool(["List", "Listing", "Listed", "queued messages"], "queue-list"),
  ntpo_queue_read: tool(["Read", "Reading", "Read", "a queued message"], "queue-read"),
  ntpo_queue_edit: tool(["Edit", "Editing", "Edited", "a queued message"], "queue-edit"),
  ntpo_queue_cancel: tool(
    ["Cancel", "Canceling", "Requested cancellation of", "a queued run"],
    "queue-cancel",
  ),
  ntpo_queue_reorder: tool(["Reorder", "Reordering", "Reordered", "a queued run"], "queue-reorder"),
  ntpo_queue_promote_to_steer: tool(
    ["Steer with", "Steering with", "Requested steering with", "a queued message"],
    "queue-steer",
  ),
  ntpo_pending_request_list: tool(
    ["List", "Listing", "Listed", "pending questions"],
    "question-list",
  ),
  ntpo_pending_request_read: tool(["Read", "Reading", "Read", "questions"], "question-read"),
  ntpo_pending_request_respond: tool(
    ["Answer", "Answering", "Answered", "pending questions"],
    "question-respond",
  ),
  ntpo_thread_configuration_read: tool(
    ["Read", "Reading", "Read", "thread configuration"],
    "thread-configuration",
  ),
  ntpo_thread_configure: tool(["Set", "Setting", "Set", "thread model"], "thread-configure"),
  ntpo_thread_fork: tool(["Fork", "Forking", "Requested a fork of", "this thread"], "thread-fork"),
  ntpo_thread_merge_back: tool(
    ["Merge", "Merging", "Requested a merge of", "thread context"],
    "thread-merge",
  ),
  ntpo_thread_search: tool(["Search", "Searching", "Searched", "thread content"], "thread-search"),
  ntpo_thread_transfers: tool(["Read", "Reading", "Read", "thread transfers"], "thread-transfers"),
  ntpo_thread_organize: tool(
    ["Organize", "Organizing", "Organized", "a thread"],
    "thread-organize",
  ),
  ntpo_thread_report_result: tool(
    ["Report", "Reporting", "Reported", "this thread's result"],
    "thread-update",
  ),
  ntpo_thread_update: tool(
    ["Update", "Updating", "Updated", "ntpo thread metadata"],
    "thread-update",
  ),
  ntpo_worktree_list: tool(["List", "Listing", "Listed", "workspace branches"], "worktree-list"),
  ntpo_worktree_inventory: tool(["List", "Listing", "Listed", "worktrees"], "worktree-inventory"),
  ntpo_worktree_remove: tool(["Remove", "Removing", "Removed", "a worktree"], "worktree-remove"),
  ntpo_worktree_cleanup: tool(
    ["Clean up", "Cleaning up", "Cleaned up", "stale worktrees"],
    "worktree-cleanup",
  ),
  ntpo_storage_usage: tool(["Read", "Reading", "Read", "ntpo disk usage"], "storage-usage"),
  ntpo_storage_clean: tool(
    ["Clean up", "Cleaning up", "Cleaned up", "ntpo storage"],
    "storage-clean",
  ),
  ntpo_browser_claim_request: tool(
    ["Request", "Requesting", "Requested", "browser tab access"],
    "browser",
    "browser",
  ),
  ntpo_browser_claim_list: tool(
    ["List", "Listing", "Listed", "browser tab claims"],
    "browser",
    "browser",
  ),
  ntpo_preview_list: tool(["List", "Listing", "Listed", "preview tabs"], "browser", "browser"),
  ntpo_preview_close: tool(["Close", "Closing", "Closed", "a preview tab"], "browser", "browser"),
  ntpo_preview_read: tool(
    ["Read", "Reading", "Read", "rendered browser text"],
    "browser",
    "browser",
  ),
  ntpo_preview_request_handoff: tool(
    ["Ask", "Asking", "Asked", "a person to finish a step"],
    "browser",
    "browser",
  ),
  ntpo_preview_fetch: tool(
    ["Fetch", "Fetching", "Fetched", "from the preview page"],
    "browser",
    "browser",
  ),
  ntpo_preview_fill_card: tool(["Fill", "Filling", "Filled", "a saved card"], "browser", "browser"),
  ntpo_preview_fill_login: tool(
    ["Fill", "Filling", "Filled", "a saved login"],
    "browser",
    "browser",
  ),
  ntpo_preview_fill_one_time_code: tool(
    ["Fill", "Filling", "Filled", "a one-time code"],
    "browser",
    "browser",
  ),
  ntpo_preview_fill_secret: tool(
    ["Fill", "Filling", "Filled", "a saved password"],
    "browser",
    "browser",
  ),
  ntpo_preview_sign_in_state: tool(
    ["Read", "Reading", "Read", "the sign-in state"],
    "browser",
    "browser",
  ),
  ntpo_preview_scroll_collect: tool(
    ["Collect", "Collecting", "Collected", "from the scrolling preview page"],
    "browser",
    "browser",
  ),
  ntpo_preview_stop: tool(
    ["Stop", "Stopping", "Stopped", "the preview page"],
    "browser",
    "browser",
  ),

  ntpo_environment_usage: tool(
    ["Read", "Reading", "Read", "environment usage"],
    "environment-usage",
  ),
  ntpo_host_process_history: tool(
    ["Read", "Reading", "Read", "process resource history"],
    "host-process-history",
  ),
  ntpo_host_resource_history: tool(
    ["Read", "Reading", "Read", "host resource history"],
    "host-resource-history",
  ),
  ntpo_worktree_diff_preview: tool(
    ["Read", "Reading", "Read", "worktree diff preview"],
    "worktree-diff-preview",
  ),
  ntpo_worktree_diff_file: tool(
    ["Read", "Reading", "Read", "worktree file contents"],
    "worktree-diff-file",
  ),
  ntpo_environment_read: tool(
    ["Read", "Reading", "Read", "environment preferences"],
    "environment-read",
  ),
  ntpo_environment_preferences_update: tool(
    ["Update", "Updating", "Updated", "environment preferences"],
    "environment-update",
  ),
  ntpo_environment_settings_read: tool(
    ["Read", "Reading", "Read", "environment settings"],
    "environment-read",
  ),
  ntpo_environment_settings_update: tool(
    ["Update", "Updating", "Updated", "environment settings"],
    "environment-update",
  ),
  ntpo_theme_set: tool(["Set", "Setting", "Set", "environment theme"], "environment-update"),
  ntpo_docs_search: tool(["Search", "Searching", "Searched", "ntpo docs"], "environment-read"),
  ntpo_docs_read: tool(["Read", "Reading", "Read", "ntpo docs"], "environment-read"),
  ntpo_host_status: tool(["Read", "Reading", "Read", "host status"], "host-status"),
  ntpo_schedule_delivery_list: tool(
    ["List", "Listing", "Listed", "webhook deliveries"],
    "schedule-list",
  ),
  ntpo_scheduler_status: tool(["Read", "Reading", "Read", "scheduler status"], "host-status"),
  ntpo_fallback_chain_get: tool(["Read", "Reading", "Read", "fallback chains"], "environment-read"),
  ntpo_fallback_chain_set: tool(
    ["Set", "Setting", "Set", "a fallback chain"],
    "environment-update",
  ),
  ntpo_goal_apply: tool(["Apply", "Applying", "Applied", "a fleet goal"], "environment-update"),
  ntpo_permission_profile_read: tool(
    ["Read", "Reading", "Read", "a permission profile"],
    "environment-read",
  ),
  ntpo_describe: tool(["Describe", "Describing", "Described", "ntpo capabilities"], "capabilities"),
  ntpo_call: tool(["Call", "Calling", "Called", "an ntpo capability"], "environment-update"),
  ntpo_screen_run: tool(["Run", "Running", "Ran", "screen code"], "environment-update"),
  ntpo_eval: tool(["Run", "Running", "Ran", "an ntpo program"], "environment-update"),
  ntpo_operation_read: tool(["Read", "Reading", "Read", "an operation"], "host-status"),
  ntpo_operation_wait: tool(
    ["Wait for", "Waiting for", "Waited for", "an operation"],
    "host-status",
  ),
  ntpo_operation_cancel: tool(
    ["Cancel", "Cancelling", "Cancelled", "an operation"],
    "environment-update",
  ),
  ntpo_permission_profile_sync: tool(
    ["Sync", "Syncing", "Synced", "ntpoclaw policy"],
    "environment-update",
  ),
  ntpo_goal_get: tool(["Read", "Reading", "Read", "a fleet goal"], "host-status"),
  ntpo_goal_list: tool(["List", "Listing", "Listed", "fleet goals"], "host-status"),
  ntpo_goal_delete: tool(["Delete", "Deleting", "Deleted", "a fleet goal"], "environment-update"),
  ntpo_goal_pause: tool(["Pause", "Pausing", "Paused", "a fleet goal"], "environment-update"),
  ntpo_goal_resume: tool(["Resume", "Resuming", "Resumed", "a fleet goal"], "environment-update"),
  ntpo_host_cordon: tool(["Cordon", "Cordoning", "Cordoned", "a host"], "environment-update"),
  ntpo_host_uncordon: tool(
    ["Uncordon", "Uncordoning", "Uncordoned", "a host"],
    "environment-update",
  ),
  ntpo_host_drain: tool(["Drain", "Draining", "Drained", "a host"], "environment-update"),
  ntpo_thread_reschedule: tool(
    ["Reschedule", "Rescheduling", "Rescheduled", "a thread"],
    "thread-update",
  ),
  ntpo_computer_use_request: tool(
    ["Request", "Requesting", "Requested", "computer use approval"],
    "environment-update",
  ),
  ntpo_provider_diagnose: tool(
    ["Diagnose", "Diagnosing", "Diagnosed", "a provider"],
    "provider-diagnose",
  ),
  ntpo_provider_host_matrix: tool(
    ["Read", "Reading", "Read", "providers on each machine"],
    "provider-diagnose",
  ),
  ntpo_provider_sync: tool(
    ["Sync", "Syncing", "Synced", "a provider to other machines"],
    "provider-diagnose",
  ),
  ntpo_provider_sync_read: tool(
    ["Check", "Checking", "Checked", "provider sync progress"],
    "provider-diagnose",
  ),
  ntpo_provider_sync_cancel: tool(
    ["Stop", "Stopping", "Stopped", "a provider sync"],
    "provider-diagnose",
  ),
  ntpo_provider_addable_list: tool(
    ["List", "Listing", "Listed", "addable providers"],
    "provider-diagnose",
  ),
  ntpo_provider_setup_open: tool(
    ["Request", "Requesting", "Requested", "provider setup"],
    "provider-diagnose",
  ),
  ntpo_provider_login_start: tool(
    ["Start", "Starting", "Started", "a provider sign-in"],
    "provider-diagnose",
  ),
  ntpo_provider_login_status: tool(
    ["Check", "Checking", "Checked", "a provider sign-in"],
    "provider-diagnose",
  ),
  ntpo_provider_login_cancel: tool(
    ["Cancel", "Cancelling", "Cancelled", "a provider sign-in"],
    "provider-diagnose",
  ),
  ntpo_provider_update: tool(["Update", "Updating", "Updated", "a provider"], "provider-diagnose"),
  ntpo_provider_add: tool(["Add", "Adding", "Added", "a provider"], "provider-diagnose"),
  ntpo_provider_link: tool(
    ["Link", "Linking", "Linked", "a cloud provider's login"],
    "provider-diagnose",
  ),
  ntpo_provider_remove: tool(["Remove", "Removing", "Removed", "a provider"], "provider-diagnose"),
  ntpo_thread_launch: tool(
    ["Launch", "Launching", "Launched", "a project thread"],
    "thread-create",
  ),
  ntpo_ssh_host_add: tool(["Add", "Adding", "Added", "an SSH device"], "connection-add"),
  ntpo_ssh_host_prepare: tool(
    ["Prepare", "Preparing", "Prepared", "an SSH host"],
    "environment-update",
  ),
  ntpo_ssh_host_forget: tool(["Forget", "Forgetting", "Forgot", "an SSH host"], "ssh-host-list"),
  ntpo_ssh_host_list: tool(["List", "Listing", "Listed", "SSH hosts"], "ssh-host-list"),
  ntpo_host_link_create: tool(["Link", "Linking", "Linked", "an ntpo host"], "ssh-host-list"),
  ntpo_host_link_list: tool(["List", "Listing", "Listed", "linked ntpo hosts"], "ssh-host-list"),
  ntpo_host_link_remove: tool(
    ["Remove", "Removing", "Removed", "a linked ntpo host"],
    "ssh-host-list",
  ),
  ntpo_ssh_host_status: tool(
    ["Check", "Checking", "Checked", "an SSH host's runtime"],
    "host-status",
  ),
  ntpo_ssh_runtime_update: tool(
    ["Update", "Updating", "Updated", "an SSH host's runtime"],
    "environment-update",
  ),
  ntpo_ssh_browse: tool(["Browse", "Browsing", "Browsed", "folders over SSH"], "ssh-browse"),
  ntpo_ssh_reports: tool(["List", "Listing", "Listed", "remote thread reports"], "thread-list"),
  ntpo_ssh_thread_launch: tool(
    ["Start", "Starting", "Started", "a thread on another machine"],
    "ssh-thread-launch",
  ),

  ntpo_ssh_thread_handoff: tool(
    ["Continue", "Continuing", "Continued", "a thread on another machine"],
    "ssh-thread-launch",
  ),
  ntpo_cloud_machine_list: tool(
    ["List", "Listing", "Listed", "cloud machines"],
    "cloud-machine-list",
  ),
  ntpo_cloud_machine_create: tool(
    ["Create", "Creating", "Created", "a cloud machine"],
    "cloud-machine-change",
  ),
  ntpo_cloud_machine_stop: tool(
    ["Stop", "Stopping", "Stopped", "a cloud machine"],
    "cloud-machine-change",
  ),
  ntpo_cloud_machine_resume: tool(
    ["Resume", "Resuming", "Resumed", "a cloud machine"],
    "cloud-machine-change",
  ),
  ntpo_cloud_agent_holders: tool(
    ["List", "Listing", "Listed", "cloud credential holders"],
    "provider-diagnose",
  ),
  ntpo_cloud_agent_launch: tool(
    ["Launch", "Launching", "Launched", "a cloud agent"],
    "thread-create",
  ),
  ntpo_cloud_agent_run_register: tool(
    ["Register", "Registering", "Registered", "a cloud run"],
    "thread-create",
  ),
  ntpo_cloud_agent_run_list: tool(["List", "Listing", "Listed", "cloud runs"], "thread-list"),
  ntpo_cloud_agent_run_forget: tool(
    ["Forget", "Forgetting", "Forgot", "a cloud run"],
    "thread-update",
  ),
  ntpo_connection_list: tool(["List", "Listing", "Listed", "saved connections"], "connection-list"),
  ntpo_connection_add_ssh: tool(["Add", "Adding", "Added", "an SSH device"], "connection-add"),
  ntpo_connection_remove: tool(
    ["Remove", "Removing", "Removed", "a saved connection"],
    "connection-remove",
  ),
  ntpo_project_list: tool(["List", "Listing", "Listed", "projects"], "project-list"),
  ntpo_project_read: tool(["Read", "Reading", "Read", "a project"], "project-read"),
  ntpo_repository_snapshot: tool(
    ["Read", "Reading", "Read", "a repository snapshot"],
    "repository-snapshot",
  ),
  ntpo_project_create: tool(
    ["Register", "Registering", "Registered", "a project"],
    "project-create",
  ),
  ntpo_project_update: tool(["Update", "Updating", "Updated", "a project"], "project-update"),
  ntpo_project_delete: tool(["Delete", "Deleting", "Deleted", "a project"], "project-delete"),
  ntpo_project_clone: tool(["Clone", "Cloning", "Cloned", "a repository"], "project-clone"),
  ntpo_attachment_prepare_upload: tool(
    ["Prepare", "Preparing", "Prepared", "an attachment upload"],
    "attachment-prepare",
  ),
  ntpo_attachment_pending_list: tool(
    ["List", "Listing", "Listed", "pending attachment uploads"],
    "attachment-list",
  ),
  ntpo_attachment_discard: tool(
    ["Discard", "Discarding", "Discarded", "a pending attachment"],
    "attachment-discard",
  ),
  ntpo_thread_send_attachments: tool(["Send", "Sending", "Sent", "attachments"], "attachment-send"),
  html_preview: tool(["Preview", "Previewing", "Previewed", "an HTML page"], "html-preview"),
  ntpo_html_list: tool(["List", "Listing", "Listed", "saved HTML pages"], "html-list"),
  html_render: tool(["Render", "Rendering", "Rendered", "an HTML page"], "html-render"),
  channel_ingest: tool(
    ["Message", "Messaging", "Messaged", "ntpo's front desk"],
    "channel-message",
  ),
  channel_input_get: tool(["Read", "Reading", "Read", "a front desk reply"], "channel-reply"),
  channel_task_get: tool(["Read", "Reading", "Read", "an ntpo ledger task"], "channel-task-read"),
  channel_task_list: tool(["List", "Listing", "Listed", "ntpo ledger tasks"], "channel-task-read"),
  channel_task_export: tool(
    ["Export", "Exporting", "Exported", "ntpo ledger tasks"],
    "channel-task-read",
  ),
  channel_task_follow_up: tool(
    ["Follow up on", "Following up on", "Followed up on", "an ntpo task"],
    "channel-task-report",
  ),
  channel_task_stop: tool(["Stop", "Stopping", "Stopped", "an ntpo task"], "channel-task-report"),
  channel_task_answer: tool(
    ["Answer", "Answering", "Answered", "an ntpo task question"],
    "channel-task-report",
  ),
  ntpo_channel_notes_change: tool(
    ["Request", "Requesting", "Requested", "an ntpo bot notes change"],
    "channel-notes-change",
  ),
  channel_task_move: tool(
    ["Continue", "Continuing", "Continued", "an ntpo task on another machine"],
    "channel-task-move",
  ),
  channel_task_report: tool(
    ["Report on", "Reporting on", "Reported on", "an ntpo ledger task"],
    "channel-task-report",
  ),
  channel_bot_home: tool(
    ["Check", "Checking", "Checked", "where ntpo bot lives"],
    "channel-bot-home-read",
  ),
  channel_bot_home_claim: tool(
    ["Move", "Moving", "Moved", "ntpo bot to this machine"],
    "channel-bot-home-claim",
  ),
  ntpo_channel_bot_list: tool(["List", "Listing", "Listed", "ntpo bots"], "channel-bot-list"),
  ntpo_channel_bot_propose: tool(
    ["Propose", "Proposing", "Proposed", "an ntpo bot"],
    "channel-bot-propose",
  ),
};

export const NTPO_MCP_CANONICAL_TOOL_ALIASES: Readonly<Record<string, string>> = {
  ntpo_channel_bot_home_claim: "channel_bot_home_claim",
  ntpo_channel_bot_home_read: "channel_bot_home",
  ntpo_channel_ingest: "channel_ingest",
  ntpo_channel_input_read: "channel_input_get",
  ntpo_channel_task_export: "channel_task_export",
  ntpo_channel_task_list: "channel_task_list",
  ntpo_channel_task_follow_up: "channel_task_follow_up",
  ntpo_channel_task_stop: "channel_task_stop",
  ntpo_channel_task_answer: "channel_task_answer",
  ntpo_channel_task_move: "channel_task_move",
  ntpo_channel_task_read: "channel_task_get",
  ntpo_channel_task_report: "channel_task_report",
  ntpo_device_close: "device_close",
  ntpo_device_list: "device_list",
  ntpo_device_open: "device_open",
  ntpo_device_screenshot: "device_screenshot",
  ntpo_handoff_create: "request_secret",
  ntpo_html_preview: "html_preview",
  ntpo_html_render: "html_render",
  ntpo_provider_list: "orchestrator_capabilities",
  ntpo_pull_request_guide_read: "read_pull_request_guide",
  ntpo_pull_request_guide_update: "write_pull_request_guides",
  ntpo_pull_request_link: "link_pull_request",
  ntpo_pull_request_list: "list_thread_pull_requests",
  ntpo_pull_request_unlink: "unlink_pull_request",
  ntpo_pull_request_unwatch: "unwatch_pull_request",
  ntpo_pull_request_watch: "watch_pull_request",
  ntpo_schedule_create: "schedule_task",
  ntpo_schedule_delete: "delete_scheduled_task",
  ntpo_schedule_list: "list_scheduled_tasks",
  ntpo_schedule_run: "run_scheduled_task_now",
  ntpo_schedule_update: "update_scheduled_task",
  ntpo_task_cancel: "task_cancel",
  ntpo_task_create: "delegate_task",
  ntpo_task_read: "task_status",
  ntpo_thread_create_many: "create_threads",
};

export const NTPO_MCP_TOOL_NAMES: ReadonlySet<string> = new Set([
  ...Object.keys(NTPO_MCP_TOOLS),
  ...Object.keys(NTPO_MCP_CANONICAL_TOOL_ALIASES),
]);

const KNOWN_TOOL_NAMES: ReadonlySet<string> = NTPO_MCP_TOOL_NAMES;

const toolNameCache = new Map<string, string | null>();
const TOOL_NAME_CACHE_LIMIT = 10_000;
const TOOL_NAME_CACHE_MAX_KEY_LENGTH = 256;

function resolveNtpoMcpToolName(value: string): string | null {
  if (value.length > TOOL_NAME_CACHE_MAX_KEY_LENGTH) return parseNtpoMcpToolName(value);
  const cached = toolNameCache.get(value);
  if (cached !== undefined) return cached;
  const name = parseNtpoMcpToolName(value);
  if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();
  toolNameCache.set(value, name);
  return name;
}

function parseNtpoMcpToolName(value: string): string | null {
  const label = normalizeNtpoMcpToolLabel(value);

  if (KNOWN_TOOL_NAMES.has(label)) return label;
  const mcpMatch = /^mcp__(?<server>.+?)__(?<tool>.+)$/i.exec(label);
  if (mcpMatch?.groups) {
    const { server, tool } = mcpMatch.groups;
    return server !== undefined &&
      tool !== undefined &&
      NTPO_MCP_SERVER_ALIASES.has(server.toLowerCase())
      ? tool
      : null;
  }

  const namespaceMatch =
    /^(?<server>ntpo[-_]direct|ntpodirect|ntpo)(?:[.:/]|\s*·\s*)(?<tool>.+)$/i.exec(label);
  if (namespaceMatch?.groups) {
    return namespaceMatch.groups.tool ?? null;
  }

  const prefixed =
    /^(?:mcp[-_]{1,2})?(?:ntpo[-_]direct|ntpodirect|ntpo)(?:__|[-_.:/ ])(?<tool>.+)$/i.exec(label);
  const candidate = prefixed?.groups?.tool ?? label;
  if (KNOWN_TOOL_NAMES.has(candidate)) return candidate;

  if (!/^ntpo-/i.test(label)) return null;
  let longest: string | null = null;
  for (const tool of KNOWN_TOOL_NAMES) {
    if (label.endsWith(`_${tool}`) && tool.length > (longest?.length ?? 0)) longest = tool;
  }
  return longest;
}

export function resolveNtpoMcpToolId(toolName: string | null | undefined): string | null {
  const name = toolName == null ? null : resolveNtpoMcpToolName(toolName);
  return name !== null && KNOWN_TOOL_NAMES.has(name) ? name : null;
}

export function resolveNtpoMcpShippedToolId(toolName: string | null | undefined): string | null {
  const id = resolveNtpoMcpToolId(toolName);
  return id === null ? null : (NTPO_MCP_CANONICAL_TOOL_ALIASES[id] ?? id);
}

export function resolveNtpoMcpToolDefinition(
  toolName: string | null | undefined,
): NtpoMcpToolDefinition | null {
  const name = toolName == null ? null : resolveNtpoMcpToolName(toolName);
  const current = name;
  const servedName =
    current === null ? null : (NTPO_MCP_CANONICAL_TOOL_ALIASES[current] ?? current);
  return servedName !== null && Object.hasOwn(NTPO_MCP_TOOLS, servedName)
    ? NTPO_MCP_TOOLS[servedName]!
    : null;
}

export function resolveNtpoMcpToolPresentation(
  toolName: string | null | undefined,
): NtpoMcpToolPresentation | null {
  const definition = resolveNtpoMcpToolDefinition(toolName);
  return definition === null ? null : { displayName: definition.displayName, logo: "t3-code" };
}

export function resolveNtpoMcpItemCall(item: {
  readonly toolName: string | null | undefined;
  readonly input?: unknown;
}): {
  readonly toolName: string | null | undefined;
  readonly input: unknown;
  readonly definition: NtpoMcpToolDefinition | null;
  readonly presentation: NtpoMcpToolPresentation | null;
} {
  const input: unknown = item.input;

  const target =
    resolveNtpoMcpShippedToolId(item.toolName) === "ntpo_call" ? ntpoCallTarget(input) : {};
  const path = target.path;
  const entry = typeof path === "string" ? resolveAgentSurfaceEntry(path) : undefined;
  const args = isRecord(target.args) ? target.args : {};
  const call =
    entry === undefined || entry.resource === "surface"
      ? { toolName: item.toolName, input }
      : { toolName: entry.name, input: args };
  return {
    ...call,
    definition: resolveNtpoMcpToolDefinition(call.toolName),
    presentation: resolveNtpoMcpToolPresentation(call.toolName),
  };
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
