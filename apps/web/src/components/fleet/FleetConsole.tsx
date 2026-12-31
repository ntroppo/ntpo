import { useResearchLocale } from "~/research/i18n";
import { useGT, useLocale } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import {
  BOAT_MACHINE_STATUS_LABEL,
  type BoatMachineIdentity,
} from "@ntpo/client-runtime/cloud-machines";
import { fleetSshConfigScopes, type FleetSnapshot } from "@ntpo/client-runtime/state/fleet";
import type { FleetHeatTier, FleetMachineHeat } from "@ntpo/client-runtime/state/fleet-heat";
import {
  presentConnectionWait,
  presentHostStorage,
} from "@ntpo/client-runtime/state/fleet-host-health";
import { cpuPercent, memoryPercent } from "@ntpo/client-runtime/state/host-metrics";
import type { EnvironmentId, ServerEventLoopStall } from "@ntpo/contracts";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import { memo, useEffect, useId, useRef, useState } from "react";

import { ClaudeAI, OpenAI } from "../Icons";
import {
  ActivityIcon,
  ChartNoAxesColumnIcon,
  CircleCheckIcon,
  CpuIcon,
  GaugeIcon,
  MemoryStickIcon,
  MonitorIcon,
  ServerIcon,
  TriangleAlertIcon,
} from "~/components/solar";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useNowWhile } from "~/hooks/useNowWhile";
import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { fleetEnvironmentsAtom, fleetPageEnvironmentsAtom } from "~/state/fleet";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { environmentServerConfigsAtom } from "~/state/server";
import { environmentThreadShells } from "~/state/threads";

import { omittedSectionsView, platformLabel } from "../settings/hostStatusView";
import { Button } from "../ui/button";
import { CollapsibleRegion, DisclosureChevron } from "../ui/collapsible";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { fleetHostCount } from "./fleetCount";
import { createFleetClock } from "./fleetClock";
import { FleetAlertAction } from "./FleetAlertAction";
import { isFleetConnectionWait, type FleetConnection } from "./fleetConnection";
import { fleetConsoleFrameClassName, fleetConsoleHeaderClassName } from "./fleetConsoleFrame";
import { fleetConsoleTelemetryAtom, type FleetConsoleTelemetry } from "./fleetConsoleTelemetry";
import { FleetUncountedHosts } from "./FleetUncountedHosts";
import {
  fleetAlerts,
  fleetThroughput,
  fleetHostRows,
  hottestHost,
  hottestReading,
  signalTier,
  sparklinePath,
  throughputEqual,
  THROUGHPUT_BUCKETS,
  type FleetAlert,
  type FleetAlertTone,
  type FleetHostRow,
  type FleetThroughput,
  lastKnownLabel,
  quotaRows,
  type HostLastSeen,
  type HostSample,
} from "./fleetTelemetry";

const fleetThroughputAtom = Atom.make((get): FleetThroughput => {
  const connected = new Set(get(fleetEnvironmentsAtom).map((env) => env.environmentId));
  get(fleetConsoleTelemetryAtom);
  const next = fleetThroughput(
    get(environmentThreadShells.threadShellsAtom),
    connected,
    Date.now(),
  );
  const previous = Option.getOrNull(get.self<FleetThroughput>());
  return previous !== null && throughputEqual(previous, next) ? previous : next;
}).pipe(Atom.withLabel("fleet-throughput"));

const Label = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span className={cn("text-xs font-medium text-muted-foreground", className)}>{children}</span>
);

const tone = (key: Parameters<typeof signalTier>[0], value: number | null) =>
  value === null ? "muted" : signalTier(key, value);

const TONE_TEXT = {
  normal: "text-foreground",
  warm: "text-heat-warm",
  hot: "text-heat-hot",
  burning: "text-heat-burning",
  muted: "text-muted-foreground",
} as const;

const TONE_BAR = {
  normal: "bg-foreground/70",
  warm: "bg-foreground/80",
  hot: "bg-heat-hot",
  burning: "bg-heat-burning",
  muted: "bg-muted-foreground",
} as const;

const HEAT_DOT = {
  warm: "bg-heat-warm",
  hot: "bg-heat-hot",
  burning: "bg-heat-burning",
} as const;

const ALERT_DOT: Record<FleetAlertTone, string> = {
  destructive: "bg-destructive",
  warning: "bg-warning",
  muted: "border border-muted-foreground",
};

const Sparkline = memo(function Sparkline(props: {
  readonly featured: boolean;
  readonly samples: ReadonlyArray<HostSample>;
  readonly field: "cpu" | "memory" | "load";
  readonly max: number;
  readonly tone: keyof typeof TONE_TEXT;
}) {
  const values = props.samples.map((sample) => sample[props.field]);
  if (values.length < 2) return null;
  const span = props.featured && values.length > 1 ? values.length : undefined;
  const path = sparklinePath(values, 100, 16, props.max, span);
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 16"
      preserveAspectRatio="none"
      className={cn(
        "min-w-0 overflow-visible",
        props.featured ? "h-5 w-full" : "hidden h-4 flex-1 @min-[32rem]/fleet-console:block",
        props.tone === "normal" ? "text-info" : TONE_TEXT[props.tone],
      )}
    >
      {props.featured && (
        <path d="M0 0H100 M0 8H100" className="fleet-console-baseline opacity-50" />
      )}
      <line x1="0" x2="100" y1="15.5" y2="15.5" className="fleet-console-baseline" />
      {span !== undefined && !values.includes(null) && (
        <path d={path + "L100 16H0Z"} className="fill-current opacity-10" />
      )}
      <path d={path} className="fleet-console-spark" vectorEffect="non-scaling-stroke" />
    </svg>
  );
});

const NO_SAMPLES: ReadonlyArray<HostSample> = [];

const HOST_GRID =
  "grid grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))] items-center gap-2 @min-[32rem]/fleet-console:gap-5";

function formatPercent(value: number | null) {
  return value === null ? "–" : Math.round(value) + "%";
}

function noMetricsText(
  connection: FleetConnection | undefined,
  reading: boolean,
  now: number,
): string {
  if (
    connection !== undefined &&
    isFleetConnectionWait(connection.state) &&
    connection.since !== undefined
  ) {
    return presentConnectionWait({
      step: connection.step ?? null,
      sinceMs: connection.since,
      nowMs: now,
    }).text;
  }
  switch (connection?.state) {
    case "connecting":
    case "reconnecting":
    case "unreachable":
    case "offline":
    case "stopped":
      return connection.label;
    default:
      return reading ? "Reading…" : "No metrics";
  }
}

function hostDetail(row: FleetHostRow, lastSeen: HostLastSeen, now: number): string {
  const metrics = row.entry?.metrics;
  const parts = [row.label, platformLabel(metrics?.platform)];
  if (metrics !== undefined)
    parts.push(metrics.cpuCount + (metrics.cpuCount === 1 ? " core" : " cores"));
  parts.push(lastKnownLabel(row, lastSeen, now));
  if (metrics?.storage !== undefined) {
    const storage = presentHostStorage(metrics.storage, now);
    parts.push(storage.summary, storage.archive);
  }
  if (row.tone === "none") parts.push("no host status describes this machine");
  return parts.filter((part) => part !== null).join(" · ");
}

function HostRow({
  featured,
  row,
  boat,
  samples,
  lastSeen,
  observedAt,
  heatTier,
  connection,
  reading,
  now,
  answeringLate,
}: {
  readonly featured: boolean;
  readonly row: FleetHostRow;
  readonly boat: BoatMachineIdentity | null;
  readonly samples: ReadonlyArray<HostSample>;
  readonly lastSeen: HostLastSeen;
  readonly observedAt: number;

  readonly heatTier: FleetHeatTier;
  readonly connection: FleetConnection | undefined;

  readonly reading: boolean;
  readonly now: number;

  readonly answeringLate: FleetAlertTone | null;
}) {
  const metrics = row.entry?.metrics;
  const omitted = row.entry === null ? null : omittedSectionsView(row.entry);
  const gt = useGT();
  const locale = useLocale();
  const stale = row.tone === "stale";
  const statusText =
    row.tone === "none"
      ? noMetricsText(connection, reading, now)
      : row.tone === "unsupported"
        ? "Update ntpo to report"
        : metrics === undefined
          ? boat !== null && boat.status !== "running" && boat.status !== "unknown"
            ? BOAT_MACHINE_STATUS_LABEL[boat.status]
            : "Unreachable"
          : null;

  const cpu = metrics === undefined ? null : cpuPercent(metrics);
  const memory = metrics === undefined ? null : memoryPercent(metrics);
  const load = metrics?.loadAvg?.oneMinute ?? null;
  const cores = metrics?.cpuCount ?? 1;
  const loadMax = Math.max(cores, ...samples.map((sample) => sample.load ?? 0));
  const loadTone = tone("load", load === null ? null : load / cores);
  return (
    <li className={featured ? "grid grid-cols-3 gap-y-3" : cn("min-h-9", HOST_GRID)}>
      <span
        className={cn(
          "flex min-w-0 items-center gap-2",
          featured ? "col-span-3 h-7 pr-26 text-sm" : "text-xs",
        )}
      >
        {featured && <ServerIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            featured && "order-last",
            row.tone === "ok" && answeringLate !== null
              ? answeringLate === "destructive"
                ? "bg-destructive"
                : "bg-warning"
              : row.tone === "ok"
                ? heatTier === "normal"
                  ? "bg-success"
                  : HEAT_DOT[heatTier]
                : row.tone === "stale" || row.tone === "unreachable"
                  ? "bg-warning"
                  : "border border-muted-foreground",
          )}
        />
        <Tooltip>
          <TooltipTrigger
            render={<span className="min-w-0 font-medium outline-hidden" tabIndex={0} />}
          >
            <span className="flex min-w-0 items-center gap-1">
              <span className="min-w-0 truncate">{row.label}</span>
            </span>
            {omitted === null ? null : (
              <span className="flex min-w-0 gap-1 overflow-hidden text-3xs text-muted-foreground">
                <span className="shrink-0 text-warning">
                  {gt("{count} omitted", { count: omitted.count })}
                </span>
              </span>
            )}
          </TooltipTrigger>
          <TooltipPopup side="top">
            {hostDetail(row, lastSeen, observedAt)}
            {omitted === null ? null : (
              <span className="mt-1 block">
                {omitted.summary}
                {omitted.messages.map((message) => (
                  <span key={message} className="block text-muted-foreground">
                    {message}
                  </span>
                ))}
              </span>
            )}
          </TooltipPopup>
        </Tooltip>
        {featured && metrics && (
          <span className="order-last hidden shrink-0 text-xs text-muted-foreground @min-[28rem]/fleet-console:block">
            {[
              platformLabel(metrics.platform),
              metrics.cpuCount +
                (locale?.startsWith("ko") ? "코어" : metrics.cpuCount === 1 ? " core" : " cores"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </span>
      {statusText !== null ? (
        <span className="col-span-3 truncate text-2xs text-muted-foreground">{statusText}</span>
      ) : (
        <>
          <MetricCell
            value={formatPercent(cpu)}
            tone={tone("cpu", cpu)}
            stale={stale}
            samples={samples}
            featured={featured}
            label={"CPU"}
            field="cpu"
            max={100}
          />
          <MetricCell
            value={formatPercent(memory)}
            tone={tone("memory", memory)}
            stale={stale}
            samples={samples}
            featured={featured}
            label={gt("Mem")}
            field="memory"
            max={100}
          />
          <MetricCell
            value={load === null ? "–" : load.toFixed(load >= 10 ? 0 : 1)}
            tone={loadTone}
            stale={stale}
            samples={samples}
            featured={featured}
            label={gt("Load 1m")}
            field="load"
            max={loadMax}
          />
        </>
      )}
    </li>
  );
}

function MetricCell(props: {
  readonly featured: boolean;
  readonly label: string;
  readonly value: string;
  readonly tone: keyof typeof TONE_TEXT;
  readonly stale: boolean;
  readonly samples: ReadonlyArray<HostSample>;
  readonly field: "cpu" | "memory" | "load";
  readonly max: number;
}) {
  const Icon =
    props.field === "cpu" ? CpuIcon : props.field === "memory" ? MemoryStickIcon : ActivityIcon;
  return (
    <span
      className={cn(
        "flex min-w-0 gap-1",
        props.featured && props.field !== "cpu" && "border-l border-border/70",
        props.stale && "opacity-55",
        props.featured
          ? "flex-col px-2 @min-[32rem]/fleet-console:px-3"
          : "items-center justify-end gap-2",
      )}
    >
      {props.featured && (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Icon aria-hidden className="hidden size-4 @min-[24rem]/fleet-console:block" />
          {props.label}
        </span>
      )}
      <span
        className={cn(
          "shrink-0 tabular-nums",
          props.featured
            ? "text-xl font-semibold tracking-tight"
            : "order-last text-right text-xs @min-[32rem]/fleet-console:w-10",
          TONE_TEXT[props.tone],
        )}
      >
        {props.value}
      </span>
      {props.featured &&
      props.field !== "load" &&
      props.value !== "–" &&
      props.samples.length < 2 ? (
        <span aria-hidden className="my-1 h-1.5 overflow-hidden rounded-full bg-foreground/10">
          <span
            className={cn(
              "block h-full rounded-full",
              props.tone === "normal" ? "bg-info" : TONE_BAR[props.tone],
            )}
            style={{ width: props.value }}
          />
        </span>
      ) : (
        <Sparkline
          featured={props.featured}
          samples={props.samples}
          field={props.field}
          max={props.max}
          tone={props.tone}
        />
      )}
    </span>
  );
}

const ThroughputBars = memo(function ThroughputBars({
  throughput,
}: {
  readonly throughput: FleetThroughput;
}) {
  const width = 120;
  const half = 14;
  const slot = width / THROUGHPUT_BUCKETS;
  const peak = Math.max(1, ...throughput.startedBuckets, ...throughput.finishedBuckets);
  const bars = (counts: ReadonlyArray<number>, direction: 1 | -1) =>
    counts
      .map((count, index) => {
        if (count === 0) return "";
        const height = Math.max(1.5, (count / peak) * (half - 1));
        const x = (index * slot + 1).toFixed(2);
        const y = direction === 1 ? half - height : half + 1;
        return (
          "M" +
          x +
          " " +
          y.toFixed(2) +
          "h" +
          (slot - 2).toFixed(2) +
          "v" +
          height.toFixed(2) +
          "h-" +
          (slot - 2).toFixed(2) +
          "Z"
        );
      })
      .join("");
  return (
    <svg
      aria-hidden
      viewBox={"0 0 " + width + " " + (half * 2 + 1)}
      preserveAspectRatio="none"
      className="h-7 min-w-0 flex-1"
    >
      <line x1="0" x2={width} y1={half + 0.5} y2={half + 0.5} className="fleet-console-baseline" />
      <path d={bars(throughput.startedBuckets, 1)} className="fill-foreground/85" />
      <path d={bars(throughput.finishedBuckets, -1)} className="fill-foreground/40" />
    </svg>
  );
});

function Stat(props: {
  readonly label: string;
  readonly value: number;
  readonly attention?: boolean;
}) {
  return (
    <div className="flex flex-col flex-wrap gap-1 @max-[36rem]/fleet-console:flex-row @max-[36rem]/fleet-console:items-center">
      <Label>{props.label}</Label>
      <span
        className={cn(
          "text-xl font-medium leading-none tracking-tight tabular-nums",
          props.attention && props.value > 0 && "text-warning-foreground",
        )}
      >
        {props.value}
      </span>
    </div>
  );
}

type ConsoleProps = {
  readonly pinned?: boolean;
  readonly snapshot: FleetSnapshot;
  readonly connections: ReadonlyMap<string, FleetConnection>;
  readonly heat: ReadonlyMap<string, FleetMachineHeat>;
};

export default function FleetConsole(props: ConsoleProps) {
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const locale = useLocale();
  const { snapshot, connections, heat } = props;
  const [view, setView] = useState<"initial" | "expanded" | "collapsed">(
    props.pinned ? "expanded" : "initial",
  );
  const expanded = props.pinned || view === "expanded";
  const status = useAtomValue(fleetConsoleTelemetryAtom);
  const clock = expanded && status.sampledAt > 0 ? createFleetClock(locale) : null;
  const environments = useAtomValue(fleetPageEnvironmentsAtom);
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const configs = useAtomValue(environmentServerConfigsAtom);
  const scopes = fleetSshConfigScopes(environments);
  const primaryScope = primaryEnvironmentId === null ? null : scopes.get(primaryEnvironmentId);
  const rows = fleetHostRows({
    machines: snapshot.machines,
    sshAliases: new Map(environments.map((env) => [env.environmentId, env.sshAliases] as const)),
    reports: status.reports,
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
  const unreadable = status.failed.map((environmentId) => ({
    key: environmentId,
    label: environments.find((env) => env.environmentId === environmentId)?.label ?? environmentId,
  }));
  const environmentOf = new Map<string, EnvironmentId>(
    snapshot.machines.flatMap((machine) =>
      machine.environmentId === null ? [] : [[machine.id, machine.environmentId] as const],
    ),
  );
  const stalls = new Map<EnvironmentId, ServerEventLoopStall>();
  for (const [environmentId, config] of configs) {
    if (config.lastEventLoopStall !== undefined)
      stalls.set(environmentId, config.lastEventLoopStall);
  }

  const inProgress =
    status.pendingSince.size > 0 ||
    [...connections.values()].some((connection) => isFleetConnectionWait(connection.state)) ||
    rows.some((row) => row.entry?.metrics?.storage?.compactingSince !== undefined);
  const now = Math.max(useNowWhile(inProgress), status.observedAt);
  const alerts = fleetAlerts(
    rows,
    connections,
    now,
    {
      unreadable,
      lastSeen: status.lastSeen,
      environmentOf,
      pendingSince: status.pendingSince,
      stalls,
      ko,
      idleBilling: new Map(
        snapshot.idleCloudMachines.map(({ machineId, owner, ownerLabel }) => [
          machineId,
          { owner, ownerLabel, ownedHere: owner === primaryEnvironmentId },
        ]),
      ),
    },
    gt,
  );

  const featured = rows.length === 1 && rows[0]?.entry?.metrics !== undefined;
  const singleSource = featured ? rows[0]?.sourceKey : null;
  const firstSample = singleSource ? status.history.get(singleSource)?.[0]?.at : undefined;
  const hottest = !expanded || featured ? null : hottestHost(rows, heat);
  return (
    <section
      aria-label={gt("Fleet telemetry")}
      className={cn(fleetConsoleFrameClassName, props.pinned && "mb-5")}
    >
      <ConsoleHeader
        alerts={alerts}
        expanded={expanded}
        toggle={props.pinned ? undefined : () => setView(expanded ? "collapsed" : "expanded")}
      >
        {hottest === null ? null : (
          <span className="hidden min-w-0 items-baseline gap-1.5 @min-[34rem]/fleet-console:flex">
            <Label>{gt("Hottest")}</Label>
            <span className="truncate text-xs font-medium">{hottest.row.label}</span>
            <span className={cn("text-xs tabular-nums", TONE_TEXT[hottest.tier])}>
              {hottestReading(hottest)}
            </span>
          </span>
        )}
        {clock ? (
          <span className="ml-auto hidden shrink-0 items-baseline gap-1.5 @min-[22rem]/fleet-console:flex">
            <Label>{gt("Sampled")}</Label>
            <span className="text-xs text-muted-foreground tabular-nums">
              {firstSample !== undefined && firstSample < status.sampledAt ? (
                <span className="hidden @min-[32rem]/fleet-console:inline">
                  {clock.format(firstSample)} –{" "}
                </span>
              ) : null}
              {clock.format(status.sampledAt)}
            </span>
          </span>
        ) : null}
      </ConsoleHeader>
      {/* Mount charts on demand and keep any in-flight maintenance result across toggles. */}
      {(props.pinned || view !== "initial") && (
        <CollapsibleRegion open={expanded} keepMounted>
          <ConsoleDetails
            {...props}
            rows={rows}
            status={status}
            featured={featured}
            now={now}
            alerts={alerts}
          />
        </CollapsibleRegion>
      )}
    </section>
  );
}

function ConsoleDetails(
  props: ConsoleProps & {
    readonly rows: readonly FleetHostRow[];
    readonly status: FleetConsoleTelemetry;
    readonly alerts: readonly FleetAlert[];
    readonly now: number;
    readonly featured: boolean;
  },
) {
  const { snapshot, connections, heat, rows, status, alerts, now, featured } = props;
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const throughput = useAtomValue(fleetThroughputAtom);
  const detailsRef = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Suspend telemetry animation while its pane is offscreen.
  useEffect(() => observeVisibleAnimation(detailsRef.current), []);
  const answeringLate = new Map(
    alerts.flatMap((alert) =>
      alert.key.endsWith(":responsive")
        ? [[alert.key.slice(0, -":responsive".length), alert.tone] as const]
        : [],
    ),
  );
  const quotas = quotaRows(rows, 2).slice(0, 3);
  const { totals } = snapshot;
  const hostCount = fleetHostCount({ rows, machines: snapshot.machines, connections });
  const boatByMachine = new Map(
    snapshot.machines.flatMap((machine) =>
      machine.boat === null ? [] : [[machine.id, machine.boat] as const],
    ),
  );

  return (
    <div
      ref={detailsRef}
      className={cn(
        "grid grid-cols-1 gap-3 pt-1 @min-[36rem]/fleet-console:grid-cols-2",
        featured && "@min-[58rem]/fleet-console:grid-cols-[1.45fr_1fr_1.15fr]",
      )}
    >
      {reduced || status.sampledAt === 0 ? null : (
        <span key={status.sampledAt} aria-hidden className="fleet-console-sweep" />
      )}
      <section
        aria-label={gt("Hosts")}
        className={cn(
          "relative col-span-full flex max-h-52 min-h-0 flex-col rounded-lg bg-card p-3 ring-1 ring-inset ring-border/60 @min-[32rem]/fleet-console:px-4",
          featured && "@min-[58rem]/fleet-console:col-span-1",
        )}
      >
        <div
          className={
            featured
              ? "absolute top-3 right-4 flex h-7 items-center"
              : cn("mb-1 h-7 shrink-0 border-b", HOST_GRID)
          }
        >
          <span className="flex min-w-0 items-center gap-1">
            <Label>
              {gt("Hosts")}{" "}
              <span className="tabular-nums">
                {hostCount.reporting}/{totals.machines}
              </span>
            </Label>
            <FleetUncountedHosts hosts={hostCount.uncounted} />
          </span>
          {!featured && (
            <>
              <Label className="text-right">CPU</Label>
              <Label className="text-right">{gt("Mem")}</Label>
              <Label className="text-right">{gt("Load 1m")}</Label>
            </>
          )}
        </div>
        {rows.length === 0 && status.loading ? (
          <p className="text-2xs text-muted-foreground">{gt("Reading hosts…")}</p>
        ) : (
          <ul className="flex min-h-0 flex-col divide-y divide-border/60 overflow-y-auto">
            {rows.map((row) => (
              <HostRow
                featured={featured}
                key={row.key}
                row={row}
                boat={row.machineId === null ? null : (boatByMachine.get(row.machineId) ?? null)}
                lastSeen={status.lastSeen}
                heatTier={
                  row.machineId === null ? "normal" : (heat.get(row.machineId)?.tier ?? "normal")
                }
                connection={row.machineId === null ? undefined : connections.get(row.machineId)}
                reading={status.loading}
                observedAt={status.observedAt}
                now={now}
                answeringLate={answeringLate.get(row.key) ?? null}
                samples={
                  (row.sourceKey === null ? undefined : status.history.get(row.sourceKey)) ??
                  NO_SAMPLES
                }
              />
            ))}
          </ul>
        )}
      </section>

      <section
        aria-label={gt("Threads")}
        className="flex max-h-72 min-h-0 flex-col gap-2 overflow-y-auto rounded-lg bg-card px-4 py-3 ring-1 ring-inset ring-border/60"
      >
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <ChartNoAxesColumnIcon aria-hidden className="size-4 text-muted-foreground" />
          {gt("Threads")} · {gt("Activity")}
        </h3>
        <div className="grid grid-cols-3 gap-2">
          <Stat label={gt("Running")} value={totals.running} />
          <Stat label={gt("Need you")} value={totals.attention} attention />
          <Stat label={gt("Reported")} value={totals.reported} />
        </div>
        <div className="mt-auto flex items-center gap-3 border-t border-border/70 pt-2">
          <Label className="shrink-0">{gt("1h")}</Label>
          {throughput.started + throughput.finished > 0 ? (
            <ThroughputBars throughput={throughput} />
          ) : null}
          <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
            {gt("{count} started", { count: throughput.started })} ·{" "}
            {gt("{count} done", { count: throughput.finished })}
          </span>
        </div>
      </section>
      <section
        aria-label={gt("Status")}
        className="flex max-h-72 min-h-0 flex-col gap-2 overflow-y-auto rounded-lg bg-card px-4 py-3 ring-1 ring-inset ring-border/60"
      >
        {quotas.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="flex items-center gap-2 text-sm font-medium">
              <GaugeIcon aria-hidden className="size-4 text-muted-foreground" />
              {gt("Usage limits")}
            </h3>
            {quotas.map((quota) => (
              <div key={quota.key} data-fleet-quota className="flex flex-col gap-1.5">
                <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                  {quota.driver === "codex" ? (
                    <OpenAI aria-hidden className="size-3.5 shrink-0" />
                  ) : quota.driver === "claudeAgent" ? (
                    <ClaudeAI aria-hidden className="size-3.5 shrink-0 fill-current" />
                  ) : null}
                  <span className="truncate font-medium">
                    {quota.label}
                    {quota.host === null || featured ? null : (
                      <span className="text-muted-foreground"> · {quota.host}</span>
                    )}
                  </span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                    {quota.windows
                      .map(
                        (window) =>
                          (window.label === "Weekly"
                            ? gt("Weekly")
                            : window.label === "Session"
                              ? ko
                                ? "5h"
                                : gt("Session")
                              : window.label) +
                          " " +
                          Math.round(window.usedPercent) +
                          "%",
                      )
                      .join(" · ")}
                  </span>
                </span>
                <span
                  className="h-1 overflow-hidden rounded-xs bg-foreground/10"
                  role="meter"
                  aria-label={gt("{label} quota used", { label: quota.label })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(quota.peak)}
                >
                  <span
                    className={cn("block h-full rounded-xs", TONE_BAR[tone("quota", quota.peak)])}
                    style={{ width: Math.min(100, Math.max(0, quota.peak)) + "%" }}
                  />
                </span>
              </div>
            ))}
          </div>
        ) : null}
        <div className={cn("flex flex-col gap-1.5", alerts.length ? "order-first" : "mt-auto")}>
          {alerts.length > 0 || !quotas.length ? (
            <Label>
              {gt("Alerts")}{" "}
              {alerts.length > 0 && <span className="tabular-nums">{alerts.length}</span>}
            </Label>
          ) : null}
          {alerts.length === 0 ? (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CircleCheckIcon className="size-4" aria-hidden />
              {gt("All clear")}
            </span>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {alerts.slice(0, 3).map((alert) => (
                <AlertRow key={alert.key} alert={alert} />
              ))}
              {alerts.length > 3 ? (
                <li>
                  <Popover>
                    <PopoverTrigger
                      render={
                        <button
                          type="button"
                          className="rounded-sm text-2xs text-muted-foreground outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        />
                      }
                    >
                      {gt("+{count} more", { count: alerts.length - 3 })}
                    </PopoverTrigger>
                    <PopoverPopup side="top" align="start" width="md">
                      <ul aria-label={gt("More alerts")} className="flex flex-col gap-1">
                        {alerts.slice(3).map((alert) => (
                          <AlertRow key={alert.key} alert={alert} expanded />
                        ))}
                      </ul>
                    </PopoverPopup>
                  </Popover>
                </li>
              ) : null}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function AlertRow({
  alert,
  expanded = false,
}: {
  readonly alert: FleetAlert;
  readonly expanded?: boolean;
}) {
  return (
    <li data-fleet-alert className="flex min-w-0 items-start gap-1.5 text-xs leading-4">
      <span
        aria-hidden
        className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", ALERT_DOT[alert.tone])}
      />
      <Tooltip>
        <TooltipTrigger
          render={
            <span
              className={cn(
                "min-w-0 flex-1 text-muted-foreground wrap-anywhere outline-hidden",
                !expanded && "line-clamp-2",
              )}
              tabIndex={0}
            />
          }
        >
          <span className="font-medium text-foreground">{alert.label}</span>{" "}
          <span>{alert.detail}</span>
        </TooltipTrigger>
        <TooltipPopup side="top">
          <span className="flex max-w-sm flex-col gap-0.5">
            <span>{alert.detail}</span>
            {alert.lines?.map((line) => (
              <span key={line} className="text-2xs opacity-80">
                {line}
              </span>
            ))}
          </span>
        </TooltipPopup>
      </Tooltip>
      {alert.action === undefined ? null : (
        <span className="-my-0.5 flex min-w-0 shrink-0 items-center gap-1.5">
          <FleetAlertAction
            kind={alert.action.kind}
            environmentId={alert.action.environmentId}
            label={alert.label}
          />
        </span>
      )}
    </li>
  );
}

function ConsoleHeader({
  alerts,
  expanded,
  toggle,
  children,
}: {
  readonly alerts: readonly FleetAlert[];
  readonly expanded: boolean;
  readonly toggle: (() => void) | undefined;
  readonly children: React.ReactNode;
}) {
  const gt = useGT();
  const summaryId = useId();
  if (!toggle)
    return (
      <h2 className={cn(fleetConsoleHeaderClassName, "gap-3 text-sm font-semibold")}>
        <span className="flex shrink-0 items-center gap-2">
          <MonitorIcon aria-hidden className="size-4 text-muted-foreground" />
          {gt("Fleet telemetry")}
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-2 font-normal">{children}</span>
      </h2>
    );
  const first = expanded ? undefined : alerts[0];
  return (
    <h2 className={fleetConsoleHeaderClassName}>
      <Button
        variant="ghost"
        size="lg"
        className="w-full min-w-0 justify-start"
        aria-expanded={expanded}
        aria-label={expanded ? gt("Collapse fleet telemetry") : gt("Expand fleet telemetry")}
        aria-describedby={first ? summaryId : undefined}
        onClick={toggle}
      >
        <span
          className={cn(
            "flex shrink-0 items-center gap-2 font-semibold",
            first && "hidden @min-[36rem]/fleet-console:flex",
          )}
        >
          <MonitorIcon aria-hidden />
          {gt("Fleet telemetry")}
        </span>
        {first ? (
          <span
            data-fleet-alert-summary
            id={summaryId}
            className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm @min-[36rem]/fleet-console:ml-3"
          >
            <TriangleAlertIcon
              aria-hidden
              className={
                first.tone === "destructive"
                  ? "text-destructive-foreground"
                  : first.tone === "warning"
                    ? "text-warning-foreground"
                    : "text-muted-foreground"
              }
            />
            <span className="max-w-[30%] truncate">{first.label}</span>
            <span className="min-w-0 truncate font-normal text-secondary-ink">{first.detail}</span>
            {alerts.length > 1 && (
              <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
                {gt("+{count} more", { count: alerts.length - 1 })}
              </span>
            )}
          </span>
        ) : expanded ? (
          <span className="flex min-w-0 flex-1 items-center gap-3">{children}</span>
        ) : null}
        <span className="ml-auto flex shrink-0 items-center">
          <DisclosureChevron
            open={expanded}
            placement="trailing"
            tone="secondary"
            className="size-5"
          />
        </span>
      </Button>
    </h2>
  );
}
