import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { cpuPercent, memoryPercent } from "@ntpo/client-runtime/state/host-metrics";
import type { EnvironmentId, HostGpuMetric, HostStatusMetrics } from "@ntpo/contracts";
import { useContext, useId, useState } from "react";

import { ChevronDownIcon } from "~/components/solar";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { fleetHostReportsAtom } from "~/state/fleetHostMetrics";
import { HOST_STATUS_REFRESH_MS, refreshHostStatus } from "~/state/hostStatus";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { fleetConsoleTelemetryAtom } from "../fleet/fleetConsoleTelemetry";
import { OpenServerTerminalButton } from "./OpenServerTerminalButton";
import { evaluateDiskUsage, formatDiskFreeSummary, formatDiskWarningPill } from "./remoteDiskGuard";
import { environmentHostEntry } from "./threadHost";

const HOT_GPU_CELSIUS = 85;
const HIGH_LOAD_PERCENT = 85;
const MIB_PER_GIB = 1024;
const BYTES_PER_GIB = 1024 ** 3;

const usedOfTotal = (used: number, total: number) => `${used.toFixed(1)}/${total.toFixed(1)} GiB`;
const gpuMemory = (used: number, total: number) =>
  usedOfTotal(used / MIB_PER_GIB, total / MIB_PER_GIB);
const hostMemory = (metrics: HostStatusMetrics) =>
  usedOfTotal(
    (metrics.totalMemoryBytes - metrics.availableMemoryBytes) / BYTES_PER_GIB,
    metrics.totalMemoryBytes / BYTES_PER_GIB,
  );
/** Null for a GPU that shares the host's memory and reports none of its own. */
function gpuVram({ memoryUsedMiB: used, memoryTotalMiB: total }: HostGpuMetric) {
  return used === undefined || total === undefined || total <= 0 ? null : { used, total };
}
const sum = (values: ReadonlyArray<number>) => values.reduce((total, value) => total + value, 0);

/** The thread's machine in the shared telemetry, answering for itself or through the primary. */
function useServerTelemetry(environmentId: EnvironmentId) {
  const registry = useContext(RegistryContext);
  const { reports } = useAtomValue(fleetConsoleTelemetryAtom);
  const environments = useAtomValue(fleetPageEnvironmentsAtom);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environment = environments.find((candidate) => candidate.environmentId === environmentId);
  const entry = environmentHostEntry({
    environmentId,
    environments,
    reports,
    primaryEnvironmentId,
  });
  const relayed = entry !== undefined && entry.host !== null;

  // The Fleet page refreshes every machine; a chat refreshes only the read that covers its own.
  useLiveRefresh(
    () => {
      const reader = relayed ? primaryEnvironmentId : environmentId;
      const sources = registry
        .get(fleetHostReportsAtom)
        .sources.filter((source) => source.environmentId === reader);
      const own = relayed ? undefined : sources.find((source) => source.local);
      const source = own ?? sources.find((candidate) => !candidate.local);
      if (source) refreshHostStatus(registry, source.atom);
    },
    { key: `server-monitor:${environmentId}`, intervalMs: HOST_STATUS_REFRESH_MS },
  );

  if (environment === undefined || entry?.metrics === undefined) return null;
  return {
    label: environment.label,
    metrics: entry.metrics,
    gpus: entry.metrics.gpus ?? [],
    live: entry.reachability === "ok" && entry.lastKnown !== true,
    remote: relayed || environment.sshAliases.length > 0,
    sshAlias: environment.sshAliases[0] ?? null,
  };
}

function gpuReadings(gpus: ReadonlyArray<HostGpuMetric>, ko: boolean): ReadonlyArray<string> {
  const many = gpus.length > 1;
  const load = Math.round(sum(gpus.map((gpu) => gpu.utilizationPct)) / gpus.length);
  const temperatures = gpus.flatMap((gpu) => gpu.temperatureC ?? []);
  const vram = gpus.flatMap((gpu) => gpuVram(gpu) ?? []);
  const hottest = temperatures.length > 0 ? `${Math.round(Math.max(...temperatures))}°C` : null;
  return [
    many
      ? ko
        ? `GPU ${gpus.length}개 평균 ${load}%`
        : `${gpus.length} GPUs avg ${load}%`
      : `GPU ${load}%`,
    ...(vram.length === 0
      ? []
      : [
          `VRAM ${gpuMemory(sum(vram.map(({ used }) => used)), sum(vram.map(({ total }) => total)))}`,
        ]),
    ...(hottest === null ? [] : [many ? `${ko ? "최고" : "max"} ${hottest}` : hottest]),
  ];
}

function hostReadings(metrics: HostStatusMetrics): ReadonlyArray<string> {
  const cpu = cpuPercent(metrics);
  return [
    ...(cpu === null ? [] : [`CPU ${cpu}%`]),
    ...(memoryPercent(metrics) === null ? [] : [`RAM ${hostMemory(metrics)}`]),
  ];
}

function Meter({
  name,
  label,
  percent,
  detail,
  hot = false,
  highPercent = HIGH_LOAD_PERCENT,
}: {
  /** What the reading belongs to, for assistive tech; the row already shows it. */
  readonly name: string;
  readonly label: string;
  readonly percent: number;
  readonly detail: string;
  /** Marks the bar whatever its level, for a GPU running hot. */
  readonly hot?: boolean | undefined;
  /** Where the level alone marks the bar. */
  readonly highPercent?: number | undefined;
}) {
  const value = Math.min(100, Math.max(0, percent));
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-muted-foreground">{label}</span>
        <span className="truncate text-foreground">{detail}</span>
      </div>
      <div
        role="meter"
        aria-label={`${name} ${label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        aria-valuetext={detail}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn(
            "h-full rounded-full",
            hot || value >= highPercent ? "bg-warning" : "bg-foreground/55",
          )}
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  );
}

function GpuRow({ gpu, ko }: { readonly gpu: HostGpuMetric; readonly ko: boolean }) {
  const temperature = gpu.temperatureC;
  const hot = temperature !== undefined && temperature >= HOT_GPU_CELSIUS;
  const vram = gpuVram(gpu);
  return (
    <li className="space-y-1.5 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate font-medium text-foreground">{gpu.name}</span>
        {temperature === undefined ? null : (
          <span
            className={cn(
              "shrink-0 rounded-full px-1.5",
              hot ? "bg-warning/12 text-warning-foreground" : "bg-muted text-muted-foreground",
            )}
          >
            {Math.round(temperature)}°C
          </span>
        )}
      </div>
      <div className="flex gap-4">
        <Meter
          name={gpu.name}
          label={ko ? "사용률" : "Load"}
          percent={gpu.utilizationPct}
          detail={`${Math.round(gpu.utilizationPct)}%`}
          hot={hot}
        />
        {vram === null ? null : (
          <Meter
            name={gpu.name}
            label="VRAM"
            percent={(vram.used / vram.total) * 100}
            detail={gpuMemory(vram.used, vram.total)}
          />
        )}
      </div>
    </li>
  );
}

/** nvidia-smi lists identical boards under one name, so a repeat is told apart by its count. */
function keyedGpus(gpus: ReadonlyArray<HostGpuMetric>) {
  const seen = new Map<string, number>();
  return gpus.map((gpu) => {
    const count = (seen.get(gpu.name) ?? 0) + 1;
    seen.set(gpu.name, count);
    return { key: `${gpu.name}#${count}`, gpu };
  });
}

/** One line of the thread's server load above the chat; nothing when that server reports none. */
export function ServerMonitorBar({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const ko = useResearchLocale() === "ko";
  const telemetry = useServerTelemetry(environmentId);
  const [expanded, setExpanded] = useState(false);
  const detailId = useId();
  if (telemetry === null) return null;
  const { label, metrics, gpus, live, remote, sshAlias } = telemetry;
  const readings = gpus.length > 0 ? gpuReadings(gpus, ko) : remote ? hostReadings(metrics) : [];
  const diskInfo = evaluateDiskUsage(metrics.disk);
  const diskLow = diskInfo !== null && diskInfo.level !== "ok";
  // A last known value may have been fixed since, so only the details show it.
  const diskAlert = live && diskLow;
  if (readings.length === 0 && !diskAlert) return null;

  const cpu = cpuPercent(metrics);
  const memory = memoryPercent(metrics);
  const line = live ? readings : [ko ? "마지막 확인 값" : "Last known", ...readings];
  return (
    <section
      aria-label={ko ? "서버 상태" : "Server status"}
      data-server-monitor
      className="shrink-0 border-b border-border/60 text-meta tabular-nums"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? detailId : undefined}
        onClick={() => setExpanded((value) => !value)}
        className="flex h-8 w-full cursor-pointer items-center gap-2 px-4 text-start outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            live ? "bg-success" : "bg-muted-foreground/40",
          )}
        />
        <span className="max-w-2/5 shrink-0 truncate font-medium text-foreground">{label}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{line.join(" · ")}</span>
        {live && diskInfo !== null && diskInfo.level !== "ok" ? (
          <span
            className={cn(
              "min-w-0 truncate rounded-full px-1.5",
              diskInfo.level === "critical"
                ? "bg-destructive/12 text-destructive-foreground"
                : "bg-warning/12 text-warning-foreground",
            )}
          >
            {formatDiskWarningPill(diskInfo.level, diskInfo.availableBytes, ko)}
          </span>
        ) : null}
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3.5 shrink-0 text-muted-foreground", expanded && "rotate-180")}
        />
      </button>
      {expanded ? (
        <div
          id={detailId}
          className="max-h-72 divide-y divide-border/60 overflow-y-auto border-t border-border/60 px-4"
        >
          {gpus.length > 0 ? (
            <ul aria-label="GPU" className="divide-y divide-border/60">
              {keyedGpus(gpus).map(({ key, gpu }) => (
                <GpuRow key={key} gpu={gpu} ko={ko} />
              ))}
            </ul>
          ) : null}
          {cpu !== null || memory !== null ? (
            <div className="flex gap-4 py-2.5">
              {cpu === null ? null : (
                <Meter name={label} label="CPU" percent={cpu} detail={`${cpu}%`} />
              )}
              {memory === null ? null : (
                <Meter name={label} label="RAM" percent={memory} detail={hostMemory(metrics)} />
              )}
            </div>
          ) : null}
          {diskInfo !== null ? (
            <div className="flex items-center gap-4 py-2.5">
              <Meter
                name={label}
                label={ko ? "디스크" : "Disk"}
                percent={diskInfo.usedPercent}
                detail={formatDiskFreeSummary(diskInfo, ko)}
                hot={diskLow}
                // A large disk is fine at 90% used, so only the disk's own level marks it.
                highPercent={Infinity}
              />
              {diskLow ? <OpenServerTerminalButton sshAlias={sshAlias} label={label} /> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
