import type { HostStatusEntry, HostStatusMetrics, HostStatusQuota } from "@ntpo/contracts";
import { cpuPercent, diskPercent, memoryPercent } from "@ntpo/client-runtime/state/host-metrics";

import { formatBytes } from "~/lib/formatBytes";
import { formatElapsedDurationLabel } from "~/timestampFormat";

export const NOT_AVAILABLE = "Not available";
export const notAvailable = (ko: boolean) => (ko ? "알 수 없음" : NOT_AVAILABLE);

const AGE_UNITS: Readonly<Record<string, string>> = { s: "초", m: "분", h: "시간", d: "일" };

export interface HostMeterView {
  readonly label: string;
  readonly usedPercent: number | null;
  readonly detail: string;
}

export interface HostCardView {
  readonly key: string;

  readonly local: boolean;
  readonly label: string;
  readonly platform: string | null;

  readonly version: string | null;
  readonly tone: "ok" | "stale" | "unavailable";

  readonly status: string;
  readonly message: string | null;

  readonly meters: ReadonlyArray<HostMeterView> | null;
  readonly loadAverage: string | null;
  readonly threads: HostStatusMetrics["threads"] | null;
  readonly quotas: ReadonlyArray<HostStatusQuota>;

  readonly omitted: OmittedSectionsView | null;
}

export interface OmittedSectionsView {
  readonly count: number;
  readonly summary: string;

  readonly messages: ReadonlyArray<string>;
}

const PLATFORM_LABELS: Readonly<Record<string, string>> = {
  darwin: "macOS",
  linux: "Linux",
  win32: "Windows",
  freebsd: "FreeBSD",
  openbsd: "OpenBSD",
};

export function platformLabel(platform: string | undefined): string | null {
  if (platform === undefined) return null;
  return PLATFORM_LABELS[platform] ?? platform;
}

export function omittedSectionsView(
  entry: HostStatusEntry,
  ko = false,
): OmittedSectionsView | null {
  const omitted = entry.omittedMetrics ?? [];
  if (omitted.length === 0) return null;
  const sections = [...new Set(omitted.map((item) => item.section))];
  return {
    count: sections.length,
    summary: ko
      ? `${sections.length}개 항목을 읽지 못했어요: ${sections.join(", ")}`
      : `${sections.length} ${sections.length === 1 ? "section" : "sections"} omitted: ${sections.join(", ")}`,
    messages: omitted.map((item) => `${item.section}: ${item.message}`),
  };
}

export function hostMeters(metrics: HostStatusMetrics, ko = false): ReadonlyArray<HostMeterView> {
  const cpu = cpuPercent(metrics);
  const cores = ko
    ? `코어 ${metrics.cpuCount}개`
    : `${metrics.cpuCount} ${metrics.cpuCount === 1 ? "core" : "cores"}`;
  const free = (available: number, total: number) =>
    ko
      ? `${formatBytes(total)} 중 ${formatBytes(available)} 남음`
      : `${formatBytes(available)} free of ${formatBytes(total)}`;
  const memory = memoryPercent(metrics);
  const disk = diskPercent(metrics);
  return [
    {
      label: "CPU",
      usedPercent: cpu,
      detail: cpu === null ? cores : ko ? `${cores} 중 ${cpu}%` : `${cpu}% of ${cores}`,
    },
    {
      label: ko ? "메모리" : "Memory",
      usedPercent: memory,
      detail:
        memory === null
          ? notAvailable(ko)
          : free(metrics.availableMemoryBytes, metrics.totalMemoryBytes),
    },
    {
      label: ko ? "디스크" : "Disk",
      usedPercent: disk,
      detail:
        metrics.disk === null || disk === null
          ? notAvailable(ko)
          : free(metrics.disk.availableBytes, metrics.disk.totalBytes),
    },
  ];
}

export function formatLoadAverage(loadAvg: HostStatusMetrics["loadAvg"]): string | null {
  if (loadAvg === null) return null;
  return [loadAvg.oneMinute, loadAvg.fiveMinutes, loadAvg.fifteenMinutes]
    .map((value) => value.toFixed(2))
    .join(" · ");
}

function statusOf(
  entry: HostStatusEntry,
  now: number,
  ko: boolean,
): Pick<HostCardView, "tone" | "status"> {
  if (entry.reachability === "unsupported") {
    return {
      tone: "unavailable",
      status: ko ? "ntpo 업데이트 필요" : "Update ntpo to report status",
    };
  }
  if (entry.reachability === "ok") {
    if (entry.compatibility === "incompatible")
      return { tone: "unavailable", status: ko ? "함께 쓸 수 없음" : "Incompatible" };
    if (entry.compatibility === "degraded")
      return { tone: "stale", status: ko ? "호환 여부 확인 안 됨" : "Compatibility unknown" };
    return { tone: "ok", status: ko ? "연결됨" : "Reachable" };
  }
  if (entry.lastKnown === true && entry.metrics !== undefined) {
    const age = formatElapsedDurationLabel(new Date(entry.metrics.sampledAt).toISOString(), now);
    return {
      tone: "stale",
      status: ko
        ? age === "just now"
          ? "방금 전 상태"
          : `${age.replace(/([smhd])\b/gu, (unit) => AGE_UNITS[unit] ?? unit)} 전 상태`
        : age === "just now"
          ? "Last known just now"
          : `Last known ${age} ago`,
    };
  }
  return { tone: "unavailable", status: ko ? "연결 안 됨" : "Unreachable" };
}

export function hostCards(
  hosts: ReadonlyArray<HostStatusEntry>,
  now: number,
  localLabel: string,
  ko = false,
): ReadonlyArray<HostCardView> {
  return hosts.map((entry) => {
    const metrics = entry.metrics;
    return {
      key: entry.host ?? "\u0000local",
      local: entry.host === null,
      label: entry.host ?? localLabel,
      platform: platformLabel(metrics?.platform),
      version: entry.serverVersion === undefined ? null : `ntpo ${entry.serverVersion}`,
      ...statusOf(entry, now, ko),
      message:
        entry.reachability !== "ok" ||
        entry.compatibility === "incompatible" ||
        entry.compatibility === "degraded"
          ? (entry.message ?? null)
          : null,
      meters: metrics === undefined ? null : hostMeters(metrics, ko),
      loadAverage: metrics === undefined ? null : formatLoadAverage(metrics.loadAvg),
      threads: metrics?.threads ?? null,
      quotas: metrics?.quotas ?? [],
      omitted: omittedSectionsView(entry, ko),
    };
  });
}
