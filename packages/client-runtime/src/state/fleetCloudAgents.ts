import type {
  CloudAgentProvider,
  CloudRunSummary,
  EnvironmentId,
  ScopedThreadRef,
} from "@ntpo/contracts";

import { scopeThreadRef } from "../environment/scoped.ts";

export type FleetCloudRunState = "running" | "finished" | "link-only";

export interface FleetCloudRun {
  readonly key: string;
  readonly ref: ScopedThreadRef;
  readonly provider: CloudAgentProvider;
  readonly title: string;
  readonly state: FleetCloudRunState;
  readonly status: CloudRunSummary["status"];
  readonly url: string | null;
  readonly repository: string;
  readonly branch: string | null;

  readonly holder: string;

  readonly launchedBy: string;
  readonly updatedAt: string;
}

export interface FleetCloudAgentGroup {
  readonly kind: "cloud-agent";
  readonly provider: CloudAgentProvider;
  readonly label: string;
  readonly running: number;
  readonly runs: ReadonlyArray<FleetCloudRun>;
}

export interface FleetCloudRunSource {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly runs: ReadonlyArray<CloudRunSummary>;
}

const LABELS: Record<CloudAgentProvider, string> = {
  claudeCloud: "Claude Cloud",
  cursorCloud: "Cursor Cloud",
};
const ORDER: ReadonlyArray<CloudAgentProvider> = ["claudeCloud", "cursorCloud"];

const FLEET_CLOUD_RUN_RECENT_MS = 15 * 60_000;

const shownUntil = (run: Pick<FleetCloudRun, "updatedAt">) =>
  Date.parse(run.updatedAt) + FLEET_CLOUD_RUN_RECENT_MS;

function stateOf(run: CloudRunSummary): FleetCloudRunState {
  if (run.tracking === "link-only") return "link-only";
  return run.status === "running" || run.status === "submitting" ? "running" : "finished";
}

const shortRepository = (repository: string) => repository.replace(/^https:\/\/github\.com\//u, "");

export function groupCloudAgentRuns(
  sources: ReadonlyArray<FleetCloudRunSource>,
  nowMs: number,
): ReadonlyArray<FleetCloudAgentGroup> {
  const byProvider = new Map<CloudAgentProvider, FleetCloudRun[]>();
  for (const source of sources) {
    for (const run of source.runs) {
      const state = stateOf(run);
      if (state !== "running" && !(nowMs < shownUntil(run))) continue;
      const list = byProvider.get(run.provider) ?? [];
      list.push({
        key: `${source.environmentId}:${run.threadId}`,
        ref: scopeThreadRef(source.environmentId, run.threadId),
        provider: run.provider,
        title: run.title,
        state,
        status: run.status,
        url: run.url ?? null,
        repository: shortRepository(run.repository),
        branch: run.branch ?? null,
        holder: source.label,
        launchedBy: run.launchedBy ?? "ntpo",
        updatedAt: run.updatedAt,
      });
      byProvider.set(run.provider, list);
    }
  }
  return ORDER.flatMap((provider) => {
    const runs = byProvider.get(provider);
    if (runs === undefined) return [];
    const sorted = [...runs].sort(
      (left, right) =>
        Number(right.state === "running") - Number(left.state === "running") ||
        right.updatedAt.localeCompare(left.updatedAt) ||
        left.key.localeCompare(right.key),
    );
    return [
      {
        kind: "cloud-agent" as const,
        provider,
        label: LABELS[provider],
        running: sorted.filter((run) => run.state === "running").length,
        runs: sorted,
      },
    ];
  });
}

export function nextCloudRunExpiry(groups: ReadonlyArray<FleetCloudAgentGroup>): number | null {
  let next: number | null = null;
  for (const group of groups) {
    for (const run of group.runs) {
      if (run.state === "running") continue;
      const until = shownUntil(run);
      if (next === null || until < next) next = until;
    }
  }
  return next;
}
