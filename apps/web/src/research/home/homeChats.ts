import {
  scopeThreadRef,
  scopedThreadKey,
  scopedProjectKey,
  scopeProjectRef,
} from "@ntpo/client-runtime/environment";
import { fleetThreadStates } from "@ntpo/client-runtime/state/fleet";
import type { EnvironmentProject, EnvironmentThreadShell } from "@ntpo/client-runtime/state/models";
import { isLatestRunSettled } from "~/session-logic";
import { homeProjectKey } from "./homeProject";
import type { ChatTask } from "./homeTasks";

function planReady(thread: EnvironmentThreadShell) {
  return (
    thread.interactionMode === "plan" &&
    thread.hasActionableProposedPlan &&
    isLatestRunSettled(thread.latestRun, thread.runtime)
  );
}

function chatStatus(thread: EnvironmentThreadShell, attention: boolean): ChatTask["status"] {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") return "approval";
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") return "reply";
  if (attention) return "delegated";
  if (planReady(thread)) return "plan";
  if (thread.runtime?.status === "queued") return "queued";
  if (thread.runtime?.status === "idle") return "background";
  return "running";
}

// Use Fleet's parent/child folding and quiet shell updates. Home never subscribes
// to individual timelines or opens threads to discover their state.
export function chatTasks(
  threads: readonly EnvironmentThreadShell[],
  projects: readonly EnvironmentProject[],
  hosts: ReadonlyMap<string, string>,
): ChatTask[] {
  if (!threads.length) return [];
  const byProject = new Map(
    projects.filter((p) => p.archivedAt == null).map((p) => [homeProjectKey(p), p]),
  );
  const states = fleetThreadStates(threads, { additionalAttention: planReady });
  const rows: ChatTask[] = [];
  for (const thread of threads) {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const key = scopedThreadKey(ref);
    const state = states.get(key);
    if (state === undefined || (state === null && !planReady(thread))) continue;
    const project = byProject.get(
      scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId)),
    );
    if (!project) continue;
    const status = chatStatus(thread, state === "attention");
    const live = status === "running" || status === "queued" || status === "background";
    rows.push({
      id: "chat:" + key,
      kind: "chat",
      ref,
      project,
      host: hosts.get(thread.environmentId) ?? thread.environmentId,
      title: thread.title,
      status,
      group: live ? "live" : "action",
      live,
      archived: false,
      pinned: thread.pinnedAt != null,
      updatedAt: Date.parse(thread.updatedAt),
    });
  }
  return rows;
}
