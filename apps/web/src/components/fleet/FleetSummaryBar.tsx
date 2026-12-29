import { useAtomValue } from "@effect/atom-react";
import { fleetSshConfigScopes, type FleetSnapshot } from "@ntpo/client-runtime/state/fleet";
import { useResearchLocale } from "~/research/i18n";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { cn } from "../../lib/utils";
import { ClaudeAI, OpenAI } from "../Icons";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { fleetConsoleTelemetryAtom } from "./fleetConsoleTelemetry";
import { fleetHostRows, quotaRows, type FleetQuotaRow } from "./fleetTelemetry";
import {
  fleetActivePhases,
  fleetPhaseSummary,
  fleetPhaseTotals,
  type FleetTopologyServer,
  type FleetWorkPhase,
} from "./fleetTopologyModel";
import { useFleetTopology } from "./useFleetTopology";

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

/** The weekly limit first, or the fullest one when the plan has none, then the fullest other. */
export function summaryWindows(
  windows: FleetQuotaRow["windows"],
): ReadonlyArray<FleetQuotaRow["windows"][number]> {
  const lead = windows.find(({ label }) => label === "Weekly") ?? windows[0];
  if (lead === undefined) return [];
  const other = windows.find((window) => window !== lead);
  return other === undefined ? [lead] : [lead, other];
}

/** How many of the ten ticks are lit. Any use at all lights one. */
export function quotaTicks(usedPercent: number): number {
  const used = Math.min(100, Math.max(0, usedPercent));
  return used === 0 ? 0 : Math.max(1, Math.round(used / 10));
}

export function formatQuotaWindowLabel(label: string, ko: boolean): string {
  if (!ko) return label;
  if (label === "Weekly") return "주간";
  if (label === "Session") return "세션";
  return label;
}

function quotaBarClass(percent: number): string {
  if (percent >= 95) return "bg-heat-burning";
  if (percent >= 80) return "bg-heat-hot";
  if (percent >= 60) return "bg-heat-warm";
  return "bg-muted-foreground";
}

function quotaToneClass(percent: number): string {
  if (percent >= 95) return "text-heat-burning";
  if (percent >= 80) return "text-heat-hot";
  if (percent >= 60) return "text-heat-warm";
  return "text-muted-foreground";
}

const TICKS = Array.from({ length: 10 }, (_, index) => index);

function QuotaMeter({ quota, ko }: { readonly quota: FleetQuotaRow; readonly ko: boolean }) {
  const Icon = quota.driver === "claudeAgent" ? ClaudeAI : OpenAI;
  const windows = summaryWindows(quota.windows);
  const lead = windows[0];
  if (lead === undefined) return null;
  const lit = quotaTicks(lead.usedPercent);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="font-medium text-foreground">{quota.label}</span>
      <span aria-hidden className="hidden gap-0.5 @xs:inline-flex">
        {TICKS.map((tick) => (
          <span
            key={tick}
            className={cn(
              "h-2.5 w-0.75 rounded-full",
              tick < lit ? quotaBarClass(lead.usedPercent) : "bg-muted-foreground/25",
            )}
          />
        ))}
      </span>
      {windows.map((window) => (
        <span key={window.id} className={quotaToneClass(window.usedPercent)}>
          {formatQuotaWindowLabel(window.label, ko)} {Math.round(window.usedPercent)}%
        </span>
      ))}
    </span>
  );
}

const PHASE_FILL: Record<FleetWorkPhase, string> = {
  experiment: "bg-experiment",
  iterating: "bg-foreground/75",
  waiting: "bg-warning",
  reporting: "bg-muted-foreground",
};

/** The mix of work across every server. How much waits or runs is counted by the filter tabs. */
function PhaseStrip({
  servers,
  ko,
}: {
  readonly servers: ReadonlyArray<FleetTopologyServer>;
  readonly ko: boolean;
}) {
  const totals = fleetPhaseTotals(servers);
  const label = ko ? "작업 단계" : "Work phases";
  const summary = fleetPhaseSummary(totals, ko);
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="text-muted-foreground">
        {label}
      </span>
      <Tooltip>
        <TooltipTrigger
          render={
            <span
              role="img"
              aria-label={`${label}: ${summary}`}
              tabIndex={0}
              className="inline-flex h-4 w-20 items-center gap-0.5 rounded-sm outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
        >
          {fleetActivePhases(totals).map(({ phase, count }) => (
            <span
              key={phase}
              data-phase={phase}
              className={cn("h-1.5 min-w-1 basis-0 rounded-full", PHASE_FILL[phase])}
              style={{ flexGrow: count }}
            />
          ))}
        </TooltipTrigger>
        <TooltipPopup>{summary}</TooltipPopup>
      </Tooltip>
    </span>
  );
}

const DOT_GRID = {
  backgroundImage:
    "radial-gradient(circle, color-mix(in srgb, var(--border) 70%, transparent) 0.75px, transparent 1px)",
  backgroundSize: "9px 9px",
};

/** Agent quotas and the mix of work, in one line beside the view tabs. */
export function FleetSummaryBar({
  snapshot,
  ...topology
}: { readonly snapshot: FleetSnapshot } & Parameters<typeof useFleetTopology>[0]) {
  const ko = useResearchLocale() === "ko";
  const telemetry = useAtomValue(fleetConsoleTelemetryAtom);
  const environments = useAtomValue(fleetPageEnvironmentsAtom);
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const { servers } = useFleetTopology(topology);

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
  // Every window is kept here, so a busier one cannot push the weekly limit out.
  const quotas = summaryQuotas(quotaRows(hostRows, Number.POSITIVE_INFINITY), 2);
  const working = servers.some((server) => !server.isIdle);
  if (quotas.length === 0 && !working) return null;

  return (
    <section
      aria-label={ko ? "사용량과 작업 단계" : "Usage and work phases"}
      style={DOT_GRID}
      className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1.5 rounded-lg border border-border/70 px-3 py-1 text-meta tabular-nums"
    >
      {quotas.map((quota) => (
        <QuotaMeter key={quota.key} quota={quota} ko={ko} />
      ))}
      {working ? <PhaseStrip servers={servers} ko={ko} /> : null}
    </section>
  );
}
