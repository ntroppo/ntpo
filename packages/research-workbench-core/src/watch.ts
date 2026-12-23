import type { LocalWatchBookmark, WatchFileSummary } from "./model.ts";

export function validWatchPattern(pattern: string) {
  return (
    typeof pattern === "string" &&
    /^[\p{L}0-9_.-]{0,48}\*$/u.test(pattern) &&
    !pattern.includes("..")
  );
}

export function validMarkerName(marker: string) {
  return (
    typeof marker === "string" &&
    marker.length > 0 &&
    marker.length <= 64 &&
    marker.trim() === marker &&
    marker !== "." &&
    !marker.includes("..") &&
    !/[/\\:\p{Cc}]/u.test(marker)
  );
}

export function validWatchBookmark(value: LocalWatchBookmark) {
  return (
    typeof value.dir === "string" &&
    !!value.dir &&
    !value.dir.includes("\0") &&
    validWatchPattern(value.pattern) &&
    (value.depth === 0 || value.depth === 1) &&
    (value.marker === undefined || validMarkerName(value.marker)) &&
    (value.paused === undefined || typeof value.paused === "boolean") &&
    (value.dismissedFingerprint === undefined ||
      (typeof value.dismissedFingerprint === "string" &&
        value.dismissedFingerprint.length <= 32768))
  );
}

export function isIgnoredWatchFile(name: string, marker?: string) {
  return name !== marker && /^(?:\.|~\$)|\.(?:tmp|part|crdownload|swp|lock)$/iu.test(name);
}

export function isAllowedWatchFile(name: string) {
  return /\.(?:md|markdown|txt|csv|json|png|jpe?g)$/iu.test(name);
}

export function watchFingerprint(files: readonly WatchFileSummary[]) {
  return JSON.stringify(
    files.map(({ name, size, mtimeMs }) => JSON.stringify([name, size, mtimeMs])).sort(),
  );
}

export const watchSettleMs = 5000;
export function evaluateWatchStability({
  files,
  now,
  previous,
  settleMs = watchSettleMs,
  markerRequired,
  markerMtimeMs,
  dismissedFingerprint,
  fingerprint = watchFingerprint(files),
}: {
  files: readonly WatchFileSummary[];
  now: number;
  previous?: { fingerprint: string; observedAt: number } | undefined;
  settleMs?: number;
  markerRequired?: boolean;
  markerMtimeMs?: number | undefined;
  dismissedFingerprint?: string | undefined;
  fingerprint?: string;
}) {
  if (!files.length || dismissedFingerprint === fingerprint) return "idle";
  if (markerRequired || markerMtimeMs !== undefined)
    return markerMtimeMs !== undefined && files.every((f) => f.mtimeMs <= markerMtimeMs)
      ? "ready"
      : "writing";
  return previous?.fingerprint === fingerprint && now - previous.observedAt >= settleMs
    ? "ready"
    : "writing";
}
