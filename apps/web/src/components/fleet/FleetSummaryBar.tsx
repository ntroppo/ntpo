import { useAtomValue } from "@effect/atom-react";
import { fleetSshConfigScopes, type FleetSnapshot } from "@ntpo/client-runtime/state/fleet";
import type { DesktopTmuxPane } from "@ntpo/contracts";
import { useResearchLocale } from "~/research/i18n";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { cn } from "../../lib/utils";
import { ClaudeAI, OpenAI } from "../Icons";
import {
  paneIsWorking,
  paneNeedsAttention,
  readablePanes,
  useDeviceTasks,
  type DeviceSnapshot,
} from "./deviceTasks";
import { fleetConsoleTelemetryAtom } from "./fleetConsoleTelemetry";
import { fleetHostRows, quotaRows, type FleetQuotaRow } from "./fleetTelemetry";

export function summaryQuotas(
  rows: ReadonlyArray<FleetQuotaRow>,
  limit = 2,
): ReadonlyArray<FleetQuotaRow> {
  const seen = new Set<string>();
  const out: FleetQuotaRow[] = [];
  for (const row of rows) {
    const key = `${row.driver}\0${row.label.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}

/** Two aliases can reach the same server, so a pane counts once however many lists hold it. */
export function summaryPaneCounts(devices: Iterable<DeviceSnapshot>) {
  const panes = new Map<string, DesktopTmuxPane>();
  for (const device of devices)
    for (const pane of readablePanes(device) ?? [])
      if (!panes.has(pane.key)) panes.set(pane.key, pane);
  let attention = 0;
  let working = 0;
  for (const pane of panes.values()) {
    if (paneNeedsAttention(pane)) attention++;
    else if (paneIsWorking(pane)) working++;
  }
  return { attention, working };
}

export function formatQuotaWindowLabel(label: string, ko: boolean): string {
  if (!ko) return label;
  if (label === "Weekly") return "주간";
  if (label === "Session") return "세션";
  return label;
}

function quotaBarClass(peak: number): string {
  if (peak >= 95) return "bg-heat-burning";
  if (peak >= 80) return "bg-heat-hot";
  if (peak >= 60) return "bg-heat-warm";
  return "bg-muted-foreground/50";
}

function quotaToneClass(peak: number): string {
  if (peak >= 95) return "text-heat-burning";
  if (peak >= 80) return "text-heat-hot";
  if (peak >= 60) return "text-heat-warm";
  return "text-muted-foreground";
}

export function FleetSummaryBar({ snapshot }: { readonly snapshot: FleetSnapshot }) {
  const ko = useResearchLocale() === "ko";
  const tasks = useDeviceTasks();
  const telemetry = useAtomValue(fleetConsoleTelemetryAtom);
  const environments = useAtomValue(fleetPageEnvironmentsAtom);
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);

  const tmux = summaryPaneCounts(tasks.devices.values());
  const attentionCount = snapshot.totals.attention + tmux.attention;
  const workingCount = snapshot.totals.running + tmux.working;

  const scopes = fleetSshConfigScopes(environments);
  const primaryScope = primaryEnvironmentId === null ? undefined : scopes.get(primaryEnvironmentId);
  const hostRows = fleetHostRows({
    machines: snapshot.machines,
    sshAliases: new Map(environments.map((env) => [env.environmentId, env.sshAliases] as const)),
    reports: telemetry.reports,
    primaryEnvironmentId,
    sharedSshConfigEnvironmentIds: new Set(
      environments.flatMap((env) =>
        primaryScope !== undefined && scopes.get(env.environmentId) === primaryScope
          ? [env.environmentId]
          : [],
      ),
    ),
    hidden: { routes: snapshot.hiddenRoutes, cloudAliases: snapshot.hiddenCloudAliases },
  });
  const quotas = summaryQuotas(quotaRows(hostRows, 2), 2);

  return (
    <section
      aria-label={ko ? "작업 요약" : "Work summary"}
      className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border/70 bg-card/60 px-3.5 py-2 text-xs tabular-nums"
    >
      <div className="flex items-center gap-4">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 font-medium",
            attentionCount > 0 ? "text-warning-foreground" : "text-muted-foreground",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "size-2 rounded-full",
              attentionCount > 0 ? "bg-warning" : "bg-muted-foreground/40",
            )}
          />
          {ko ? "답변 대기" : "Waiting for reply"}
          <span className="font-semibold text-foreground">{attentionCount}</span>
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 font-medium",
            workingCount > 0 ? "text-success-foreground" : "text-muted-foreground",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "size-2 rounded-full",
              workingCount > 0 ? "bg-success" : "bg-muted-foreground/40",
            )}
          />
          {ko ? "작업 중" : "Working"}
          <span className="font-semibold text-foreground">{workingCount}</span>
        </span>
      </div>

      {quotas.length > 0 ? (
        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          {quotas.map((quota) => {
            const Icon = quota.driver === "claudeAgent" ? ClaudeAI : OpenAI;
            const summary = quota.windows
              .map((w) => `${formatQuotaWindowLabel(w.label, ko)} ${Math.round(w.usedPercent)}%`)
              .join(" · ");
            const width = Math.min(100, Math.max(0, Math.round(quota.peak)));
            return (
              <span
                key={quota.key}
                className={cn("inline-flex items-center gap-1.5", quotaToneClass(quota.peak))}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden />
                <span className="font-medium text-foreground">{quota.label}</span>
                <span>{summary}</span>
                <span
                  aria-hidden
                  className="inline-flex h-1.5 w-10 overflow-hidden rounded-full bg-muted"
                >
                  <span
                    className={cn(
                      "h-full rounded-full transition-[width]",
                      quotaBarClass(quota.peak),
                    )}
                    style={{ width: `${width}%` }}
                  />
                </span>
              </span>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
