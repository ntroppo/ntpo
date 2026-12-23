import {
  HOST_HISTORY_BUDGET_BYTES,
  MEMORY_STORE_BUDGET_BYTES,
  MEMORY_STORE_TARGET_BYTES,
  type HostStorageHealth,
  type HostStrayProcesses,
  type ServerEventLoopStall,
} from "@ntpo/contracts";

export type HostHealthTone = "success" | "warning" | "destructive" | "muted";

export const SLOW_CONNECT_MS = 30_000;

export const SLOW_ANSWER_MS = 10_000;

const STORAGE_APPROACHING_RATIO = 0.75;

const STORAGE_CRITICAL_RATIO = 3;

const RECENT_STALL_MS = 10 * 60_000;

export function formatHealthDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return seconds + "s";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + "m " + (seconds % 60) + "s";
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return hours + "h " + (minutes % 60) + "m";
  return Math.floor(hours / 24) + "d " + (hours % 24) + "h";
}

export function formatStorageBytes(bytes: number): string {
  if (bytes < 1024) return Math.round(bytes) + " B";
  const units = ["KB", "MB", "GB", "TB"] as const;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return (value >= 100 ? Math.round(value) : Number(value.toPrecision(2))) + " " + units[unit];
}

export interface HostConnectionWait {
  readonly slow: boolean;
  readonly text: string;
}

export function presentConnectionWait(input: {
  readonly step: string | null;
  readonly sinceMs: number;
  readonly nowMs: number;
}): HostConnectionWait {
  const elapsed = Math.max(0, input.nowMs - input.sinceMs);
  const slow = elapsed >= SLOW_CONNECT_MS;

  const step = input.step === null || /^(re)?connecting$/iu.test(input.step) ? null : input.step;
  return {
    slow,
    text: [slow ? "Still connecting" : "Connecting", formatHealthDuration(elapsed), step]
      .filter((part) => part !== null)
      .join(" · "),
  };
}

export type HostStorageLevel = "ok" | "approaching" | "over" | "critical";

export interface HostStorageMeter {
  readonly bytes: number | null;
  readonly budgetBytes: number | null;

  readonly ratio: number | null;
}

export interface HostStoragePresentation {
  readonly level: HostStorageLevel;
  readonly tone: HostHealthTone;
  readonly memory: HostStorageMeter;
  readonly history: HostStorageMeter;

  readonly summary: string;

  readonly archive: string | null;

  readonly alert: string | null;

  readonly action: "compact" | "memory_settings" | null;

  readonly compactingMs: number | null;

  readonly lastResult: string | null;
}

const meter = (bytes: number | null, budgetBytes: number | null): HostStorageMeter => ({
  bytes,
  budgetBytes,
  ratio: bytes === null || budgetBytes === null ? null : bytes / budgetBytes,
});

const levelOf = (ratio: number | null, approachingRatio: number): HostStorageLevel =>
  ratio === null || ratio < approachingRatio
    ? "ok"
    : ratio < 1
      ? "approaching"
      : ratio < STORAGE_CRITICAL_RATIO
        ? "over"
        : "critical";

const LEVEL_ORDER: Record<HostStorageLevel, number> = {
  ok: 0,
  approaching: 1,
  over: 2,
  critical: 3,
};

const sizeOf = (label: string, part: HostStorageMeter) =>
  label +
  " " +
  (part.bytes === null ? "unknown" : formatStorageBytes(part.bytes)) +
  (part.budgetBytes === null ? "" : " of " + formatStorageBytes(part.budgetBytes));

export function presentHostStorage(
  storage: HostStorageHealth,
  nowMs: number,
): HostStoragePresentation {
  const memory = meter(storage.memoryBytes, storage.memoryBudgetBytes ?? null);
  const history = meter(
    storage.historyBytes,
    storage.historyBudgetBytes ?? HOST_HISTORY_BUDGET_BYTES,
  );
  const memoryLevel = levelOf(memory.ratio, MEMORY_STORE_TARGET_BYTES / MEMORY_STORE_BUDGET_BYTES);
  const historyLevel = levelOf(history.ratio, STORAGE_APPROACHING_RATIO);
  const level = LEVEL_ORDER[historyLevel] >= LEVEL_ORDER[memoryLevel] ? historyLevel : memoryLevel;
  const worse = LEVEL_ORDER[historyLevel] >= LEVEL_ORDER[memoryLevel] ? "history" : "memory";
  const compactingMs =
    storage.compactingSince === undefined
      ? null
      : Math.max(0, nowMs - Date.parse(storage.compactingSince));
  let alert: string | null = null;
  const part = worse === "history" ? history : memory;
  if ((level === "over" || level === "critical") && part.budgetBytes !== null) {
    const times = Math.round((part.ratio ?? 0) * 10) / 10;
    alert =
      (worse === "history" ? "Thread history" : "Memory store") +
      " is " +
      formatStorageBytes(part.bytes ?? 0) +
      ", " +
      (times >= 2 ? times + "× its " : "over its ") +
      formatStorageBytes(part.budgetBytes) +
      " budget" +
      (level === "critical" ? "; this slows ntpo down there" : "");
  }
  const last = storage.lastCompaction;
  let lastResult: string | null = null;
  if (last !== undefined) {
    const removed =
      last.removedEvents === 0
        ? "Nothing old enough to remove"
        : "Removed " + last.removedEvents.toLocaleString("en-US") + " old events";
    lastResult =
      removed +
      (last.freedBytes > 0 ? ", freed " + formatStorageBytes(last.freedBytes) : "") +
      (last.needsOfflineCompaction
        ? "; the file shrinks after ntpo doctor runs on that machine"
        : "");
  }
  return {
    level,
    tone: level === "critical" ? "destructive" : level === "over" ? "warning" : "muted",
    memory,
    history,
    summary: sizeOf("History", history) + " · " + sizeOf("memory", memory),
    archive:
      storage.archivedThreads === undefined || storage.archivedThreads === 0
        ? null
        : storage.archivedThreads +
          (storage.archivedThreads === 1 ? " thread" : " threads") +
          " archived, " +
          formatStorageBytes(storage.archiveBytes ?? 0) +
          ", restore on open",
    alert,
    action: alert === null ? null : worse === "history" ? "compact" : "memory_settings",
    compactingMs,
    lastResult,
  };
}

export interface HostResponsiveness {
  readonly kind: "not_answering" | "froze";

  readonly label: string;

  readonly cause: string;
  readonly tone: HostHealthTone;

  readonly compact: boolean;
}

function likelyCause(
  stall: ServerEventLoopStall | undefined,
  storage: HostStoragePresentation | null,
): { readonly cause: string; readonly compact: boolean } {
  if (storage !== null && (storage.level === "over" || storage.level === "critical")) {
    return {
      cause: (storage.alert ?? storage.summary) + ".",
      compact: storage.action === "compact",
    };
  }
  if (stall?.loadAverage !== undefined && stall.loadAverage > stall.cpuCount) {
    return {
      cause:
        "Its CPU is overloaded (load " +
        Math.round(stall.loadAverage) +
        " on " +
        stall.cpuCount +
        " cores).",
      compact: false,
    };
  }
  return {
    cause: "ntpo there is busy or stalled; its load and storage look normal.",
    compact: false,
  };
}

export function presentHostResponsiveness(input: {
  readonly pendingSinceMs: number | null;
  readonly stall: ServerEventLoopStall | undefined;
  readonly storage: HostStoragePresentation | null;
  readonly nowMs: number;
}): HostResponsiveness | null {
  const waited = input.pendingSinceMs === null ? 0 : input.nowMs - input.pendingSinceMs;
  const { cause, compact } = likelyCause(input.stall, input.storage);
  if (waited >= SLOW_ANSWER_MS) {
    return {
      kind: "not_answering",
      label: "Not answering · " + formatHealthDuration(waited),
      cause,
      tone: input.storage?.level === "critical" ? "destructive" : "warning",
      compact,
    };
  }
  const stall = input.stall;
  if (stall !== undefined && input.nowMs - Date.parse(stall.detectedAt) < RECENT_STALL_MS) {
    return {
      kind: "froze",
      label: "Froze for " + formatHealthDuration(stall.durationMs),
      cause,
      tone: "warning",
      compact,
    };
  }
  return null;
}

export interface HostStrayPresentation {
  readonly count: number;

  readonly detail: string;

  readonly lines: ReadonlyArray<string>;
}

export function presentHostStrays(
  strays: HostStrayProcesses | undefined,
  nowMs: number,
): HostStrayPresentation | null {
  if (strays === undefined || strays.processes.length === 0) return null;
  const count = strays.processes.length;
  const oldest = Math.min(...strays.processes.map((process) => Date.parse(process.startedAt)));
  return {
    count,
    detail:
      (count === 1 ? "1 stray ntpo server · " : count + " stray ntpo servers · oldest ") +
      formatHealthDuration(nowMs - oldest),
    lines: strays.processes.map(
      (process) =>
        "PID " +
        process.pid +
        " · " +
        formatHealthDuration(nowMs - Date.parse(process.startedAt)) +
        " · " +
        (process.reason === "home_deleted" ? "home deleted: " : "test home: ") +
        process.baseDir,
    ),
  };
}

export function plainHostFailure(host: string, message: string | undefined): string {
  const text = (message ?? "").trim();
  if (text.length === 0 || text === "host_unavailable" || /\bfetch failed\b/u.test(text)) {
    return "ntpo on " + host + " did not answer; the connection failed before a reply.";
  }
  if (/did not answer .* within \d+s\.?$/u.test(text)) {
    return "ntpo on " + host + " is reachable but too busy to answer in time.";
  }
  return text;
}
