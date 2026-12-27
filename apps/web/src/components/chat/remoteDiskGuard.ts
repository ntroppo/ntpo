import {
  DEFAULT_HOST_PRESSURE_SETTINGS,
  type HostDiskUsage,
  type HostPressureLevel,
} from "@ntpo/contracts";

import { formatBytes } from "~/lib/formatBytes";

const BYTES_PER_GIB = 1024 ** 3;

const DISK_SPACE_ERROR_PATTERN =
  /\b(?:enospc|edquot|disk_space)\b|no space left on device|disk quota|(?:filesystem|storage) quota exceeded|not enough free disk space|out of disk space/iu;

export function isDiskSpaceError(message: string | null | undefined): boolean {
  return message != null && DISK_SPACE_ERROR_PATTERN.test(message);
}

export interface EvaluatedDiskUsage {
  readonly level: HostPressureLevel;
  readonly availableBytes: number;
  readonly totalBytes: number;
  readonly usedBytes: number;
  /** 0 to 100. */
  readonly usedPercent: number;
  /** 0 to 100. */
  readonly freePercent: number;
  readonly path: string;
}

/** Judges one reading by the default fleet limits; the server adds hysteresis and its own settings. */
export function evaluateDiskUsage(
  disk: HostDiskUsage | null | undefined,
): EvaluatedDiskUsage | null {
  if (!disk || disk.totalBytes <= 0) return null;
  const { totalBytes, path } = disk;
  const availableBytes = Math.max(0, Math.min(disk.availableBytes, totalBytes));
  const freePercent = (availableBytes / totalBytes) * 100;
  const availableGiB = availableBytes / BYTES_PER_GIB;
  const limits = DEFAULT_HOST_PRESSURE_SETTINGS;
  const critical =
    availableBytes === 0 ||
    (availableGiB < limits.criticalDiskFreeGiB && freePercent < limits.criticalDiskFreePercent);
  const elevated =
    availableGiB < limits.elevatedDiskFreeGiB && freePercent < limits.elevatedDiskFreePercent;
  return {
    level: critical ? "critical" : elevated ? "elevated" : "ok",
    availableBytes,
    totalBytes,
    usedBytes: totalBytes - availableBytes,
    usedPercent: 100 - freePercent,
    freePercent,
    path,
  };
}

const USUAL_DISK_PATH = /^(?:\/$|~|\/root(?:\/|$)|\/(?:home|Users)\/|[a-z]:[\\/]Users[\\/])/iu;

/** The measured path when it names a volume, null for the root or a home folder. */
export function notableDiskPath(path: string | undefined): string | null {
  return path === undefined || USUAL_DISK_PATH.test(path) ? null : path;
}

export function formatDiskFreeSummary(
  disk: Pick<HostDiskUsage, "availableBytes" | "totalBytes">,
  ko: boolean,
): string {
  const free = formatBytes(disk.availableBytes);
  const total = formatBytes(disk.totalBytes);
  return ko ? `남은 ${free} / ${total}` : `${free} free of ${total}`;
}

export function formatDiskWarningPill(
  level: Exclude<HostPressureLevel, "ok">,
  availableBytes: number,
  ko: boolean,
): string {
  const free = formatBytes(availableBytes);
  if (level === "critical") {
    return ko ? `디스크 거의 가득 참 · 남은 ${free}` : `Disk almost full · ${free} free`;
  }
  return ko ? `디스크 부족 · 남은 ${free}` : `Low disk · ${free} free`;
}
