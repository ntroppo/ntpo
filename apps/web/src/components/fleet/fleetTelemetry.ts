import { gtFallback, type useGT } from "gt-react";
import type { FleetMachine, FleetSnapshot } from "@ntpo/client-runtime/state/fleet";
import type { EnvironmentThreadShell } from "@ntpo/client-runtime/state/models";
import {
  FLEET_HEAT_LABEL,
  FLEET_HEAT_THRESHOLDS,
  fleetMachineHeat,
  matchFleetHostEntries,
  type FleetHeatTier,
  type FleetMachineHeat,
} from "@ntpo/client-runtime/state/fleet-heat";
import { cpuPercent, loadPerCore } from "@ntpo/client-runtime/state/host-metrics";
import {
  formatHealthDuration,
  plainHostFailure,
  presentConnectionWait,
  presentHostResponsiveness,
  presentHostStorage,
  presentHostStrays,
} from "@ntpo/client-runtime/state/fleet-host-health";
import type {
  EnvironmentId,
  HostStatusEntry,
  HostStatusQuota,
  ServerEventLoopStall,
} from "@ntpo/contracts";

import { formatElapsedDurationLabel } from "~/timestampFormat";

import {
  connectionTextKo,
  durationKo,
  hostFailureKo,
  pressureReasonKo,
  slowCauseKo,
  storageAlertKo,
  storageLinesKo,
} from "./fleetAlertsKo";
import { isFleetConnectionWait, type FleetConnection } from "./fleetConnection";

export interface FleetHostRead {
  readonly environmentId: EnvironmentId;
  readonly hosts: ReadonlyArray<HostStatusEntry>;
}

const HOST_HISTORY_CAPACITY = 40;

const HOST_HISTORY_MAX_AGE_MS = 10 * 60_000;

export function pushBounded<T>(
  list: ReadonlyArray<T>,
  item: T,
  capacity: number,
): ReadonlyArray<T> {
  if (capacity <= 0) return [];
  return [...list.slice(Math.max(0, list.length + 1 - capacity)), item];
}

export interface HostSample {
  readonly at: number;
  readonly seenAt: number;
  readonly cpu: number | null;
  readonly memory: number | null;
  readonly load: number | null;
}

export type HostHistory = ReadonlyMap<string, ReadonlyArray<HostSample>>;

export const hostSourceKey = (environmentId: EnvironmentId, host: string | null) =>
  environmentId + "\u0000" + (host ?? "");

const percent = (value: number) => Math.min(100, Math.max(0, value * 100));

function sampleOf(metrics: NonNullable<HostStatusEntry["metrics"]>, seenAt: number): HostSample {
  return {
    at: metrics.sampledAt,
    seenAt,
    cpu: metrics.cpuUtilization === null ? null : percent(metrics.cpuUtilization),
    memory:
      metrics.totalMemoryBytes > 0
        ? percent(1 - metrics.availableMemoryBytes / metrics.totalMemoryBytes)
        : null,
    load: metrics.loadAvg?.oneMinute ?? null,
  };
}

export function recordHostSamples(
  history: HostHistory,
  reads: ReadonlyArray<FleetHostRead>,
  now: number,
  capacity = HOST_HISTORY_CAPACITY,
): HostHistory {
  let next: Map<string, ReadonlyArray<HostSample>> | null = null;
  const cutoff = now - HOST_HISTORY_MAX_AGE_MS;
  for (const [key, samples] of history) {
    if (samples.length > 0 && samples[0]!.seenAt >= cutoff) continue;
    const kept = samples.filter((sample) => sample.seenAt >= cutoff);
    next ??= new Map(history);
    if (kept.length === 0) next.delete(key);
    else next.set(key, kept);
  }
  for (const read of reads) {
    for (const entry of read.hosts) {
      if (entry.reachability !== "ok" || entry.metrics === undefined) continue;
      const key = hostSourceKey(read.environmentId, entry.host);
      const samples = (next ?? history).get(key) ?? [];
      if (samples.some((sample) => sample.at === entry.metrics!.sampledAt)) continue;
      next ??= new Map(history);
      next.set(key, pushBounded(samples, sampleOf(entry.metrics, now), capacity));
    }
  }
  return next ?? history;
}

export type HostLastSeen = ReadonlyMap<string, { readonly at: number; readonly seenAt: number }>;

export function recordLastSeen(
  lastSeen: HostLastSeen,
  reads: ReadonlyArray<FleetHostRead>,
  now: number,
): HostLastSeen {
  let next: Map<string, { readonly at: number; readonly seenAt: number }> | null = null;
  for (const read of reads) {
    for (const entry of read.hosts) {
      if (entry.reachability !== "ok" || entry.metrics === undefined) continue;
      const key = hostSourceKey(read.environmentId, entry.host);
      if ((next ?? lastSeen).get(key)?.at === entry.metrics.sampledAt) continue;
      next ??= new Map(lastSeen);
      next.set(key, { at: entry.metrics.sampledAt, seenAt: now });
    }
  }
  return next ?? lastSeen;
}

export function lastKnownLabel(
  row: FleetHostRow,
  lastSeen: HostLastSeen,
  now: number,
  ko = false,
): string | null {
  const sampledAt = row.entry?.metrics?.sampledAt;
  if (row.tone !== "stale" || sampledAt === undefined) return null;
  const seenAt =
    (row.sourceKey === null ? undefined : lastSeen.get(row.sourceKey)?.seenAt) ?? sampledAt;
  if (ko)
    return now - seenAt < 5_000
      ? "마지막 확인: 방금"
      : "마지막 확인: " + durationKo(now - seenAt) + " 전";
  const age = formatElapsedDurationLabel(new Date(Math.min(seenAt, now)).toISOString(), now);
  return age === "just now" ? "last known just now" : "last known " + age + " ago";
}

export type FleetHostTone = "ok" | "stale" | "unreachable" | "unsupported" | "none";

export interface FleetHostRow {
  readonly key: string;
  readonly label: string;

  readonly machineId: string | null;

  readonly sourceKey: string | null;
  readonly entry: HostStatusEntry | null;
  readonly tone: FleetHostTone;
}

function toneOf(entry: HostStatusEntry | null): FleetHostTone {
  if (entry === null) return "none";
  if (entry.reachability === "ok") return "ok";
  if (entry.reachability === "unsupported") return "unsupported";
  return entry.lastKnown === true && entry.metrics !== undefined ? "stale" : "unreachable";
}

export function fleetHostRows(input: {
  readonly machines: ReadonlyArray<FleetMachine>;
  readonly sshAliases: ReadonlyMap<EnvironmentId, ReadonlyArray<string>>;
  readonly reports: ReadonlyMap<EnvironmentId, ReadonlyArray<HostStatusEntry>>;
  readonly primaryEnvironmentId: EnvironmentId | null;

  readonly sharedSshConfigEnvironmentIds?: ReadonlySet<EnvironmentId>;

  readonly hidden?: {
    readonly routes: FleetSnapshot["hiddenRoutes"];
    readonly cloudAliases: FleetSnapshot["hiddenCloudAliases"];
  };
}): ReadonlyArray<FleetHostRow> {
  const matched = matchFleetHostEntries(input);
  const sourceOf = new Map<HostStatusEntry, string>();
  for (const [environmentId, hosts] of input.reports) {
    for (const entry of hosts) sourceOf.set(entry, hostSourceKey(environmentId, entry.host));
  }
  const claimed = new Set<string>();

  for (const machine of input.machines) {
    for (const route of machine.reportedAliases) claimed.add(hostSourceKey(route.via, route.alias));
  }
  for (const route of input.hidden?.routes ?? [])
    claimed.add(hostSourceKey(route.via, route.alias));
  const hiddenAliases = new Set(input.hidden?.cloudAliases);
  const rows: FleetHostRow[] = input.machines.map((machine) => {
    const entry = matched.get(machine.id) ?? null;
    const sourceKey = entry === null ? null : (sourceOf.get(entry) ?? null);
    if (sourceKey !== null) claimed.add(sourceKey);
    return {
      key: machine.id,
      label: machine.label,
      machineId: machine.id,
      sourceKey,
      entry,
      tone: toneOf(entry),
    };
  });
  const ownAliases = new Set([...input.sshAliases.values()].flat());
  const readsClientAliases = (environmentId: EnvironmentId) =>
    environmentId === input.primaryEnvironmentId ||
    input.sharedSshConfigEnvironmentIds?.has(environmentId) === true;
  for (const [environmentId, hosts] of input.reports) {
    for (const entry of hosts) {
      if (entry.host === null) continue;
      const key = hostSourceKey(environmentId, entry.host);
      if (claimed.has(key) || hiddenAliases.has(entry.host)) continue;
      if (readsClientAliases(environmentId) && ownAliases.has(entry.host)) continue;
      claimed.add(key);
      rows.push({
        key,
        label: entry.host,
        machineId: null,
        sourceKey: key,
        entry,
        tone: toneOf(entry),
      });
    }
  }
  return rows;
}

export function signalTier(
  key: keyof typeof FLEET_HEAT_THRESHOLDS,
  value: number | null,
): FleetHeatTier {
  if (value === null) return "normal";
  const threshold = FLEET_HEAT_THRESHOLDS[key];
  if (value >= threshold.burning) return "burning";
  if (value >= threshold.hot) return "hot";
  return value >= threshold.warm ? "warm" : "normal";
}

const TIER_RANK: Record<FleetHeatTier, number> = { normal: 0, warm: 1, hot: 2, burning: 3 };

export interface HottestHost {
  readonly row: FleetHostRow;

  readonly tier: FleetHeatTier;
  readonly cpu: number | null;
  readonly loadPerCore: number | null;
}

export function hottestReading(hottest: HottestHost): string {
  if (hottest.cpu !== null) return hottest.cpu + "%";
  if (hottest.loadPerCore !== null) return hottest.loadPerCore.toFixed(1) + "/core";
  return FLEET_HEAT_LABEL[hottest.tier];
}

export function hottestHost(
  rows: ReadonlyArray<FleetHostRow>,
  heat: ReadonlyMap<string, FleetMachineHeat>,
): HottestHost | null {
  let best: { host: HottestHost; score: readonly [number, number] } | null = null;
  for (const row of rows) {
    const metrics = row.entry?.metrics;
    if (row.tone !== "ok" || metrics === undefined) continue;
    const cpu = cpuPercent(metrics);
    const perCore = loadPerCore(metrics);
    const tier =
      (row.machineId === null ? undefined : heat.get(row.machineId)?.tier) ??
      fleetMachineHeat(row.entry!).tier;
    const score = [
      TIER_RANK[tier],
      cpu ?? (perCore === null ? -1 : Math.min(100, perCore * 100)),
    ] as const;
    if (
      best === null ||
      score[0] > best.score[0] ||
      (score[0] === best.score[0] && score[1] > best.score[1])
    ) {
      best = { host: { row, tier, cpu, loadPerCore: perCore }, score };
    }
  }
  return best?.host ?? null;
}

export type FleetAlertTone = "destructive" | "warning" | "muted";

export type FleetAlertActionKind =
  | "retry"
  | "compact"
  | "clean_up"
  | "memory_settings"
  | "storage"
  | "cloud_machines";

export interface FleetAlert {
  readonly key: string;
  readonly tone: FleetAlertTone;
  readonly label: string;
  readonly detail: string;
  readonly action?: { readonly kind: FleetAlertActionKind; readonly environmentId: EnvironmentId };

  readonly lines?: ReadonlyArray<string>;
}

const ALERT_ORDER: Record<FleetAlertTone, number> = { destructive: 0, warning: 1, muted: 2 };

function connectionAlert(
  connection: FleetConnection,
  now: number,
  ko: boolean,
): (Pick<FleetAlert, "tone" | "detail"> & { readonly retry: boolean }) | null {
  const text = (english: string) => (ko ? connectionTextKo(english) : english);
  const label = text(connection.label);
  const why = connection.reason === null ? null : text(connection.reason);
  const detail = why ?? label;
  const elapsed = connection.since === undefined ? 0 : now - connection.since;
  switch (connection.state) {
    case "attention":
      return { tone: "destructive", detail, retry: false };
    case "connecting":
    case "reconnecting": {
      if (connection.since === undefined) return { tone: "warning", detail, retry: false };
      const wait = presentConnectionWait({
        step: connection.step ?? null,
        sinceMs: connection.since,
        nowMs: now,
      });
      return {
        tone: "warning",
        detail: [
          ko
            ? [
                wait.slow ? "아직 연결 중" : "연결 중",
                durationKo(elapsed),
                connection.step && !/^(re)?connecting$/iu.test(connection.step)
                  ? connectionTextKo(connection.step)
                  : null,
              ]
                .filter((part) => part !== null)
                .join(" · ")
            : wait.text,
          why,
        ]
          .filter((part) => part !== null)
          .join(" · "),
        retry: wait.slow,
      };
    }
    case "degraded":
      return { tone: "warning", detail, retry: true };
    case "unreachable":
      return {
        tone: "muted",
        detail:
          (elapsed < 60_000
            ? label
            : ko
              ? label + " · " + durationKo(elapsed) + "째"
              : label + " for " + formatHealthDuration(elapsed)) +
          (why === null ? "" : " · " + why),
        retry: true,
      };
    case "offline":
    case "stopped":
      return { tone: "muted", detail: label, retry: false };
    default:
      return null;
  }
}

export function slowConnectionWaits(
  connections: ReadonlyMap<string, FleetConnection>,
  now: number,
): ReadonlySet<string> {
  const slow = new Set<string>();
  for (const [machineId, connection] of connections) {
    if (!isFleetConnectionWait(connection.state) || connection.since === undefined) continue;
    if (presentConnectionWait({ step: null, sinceMs: connection.since, nowMs: now }).slow)
      slow.add(machineId);
  }
  return slow;
}

export function fleetAlerts(
  rows: ReadonlyArray<FleetHostRow>,
  connections: ReadonlyMap<string, FleetConnection>,
  now: number,
  options: {
    readonly unreadable?: ReadonlyArray<{ readonly key: string; readonly label: string }>;
    readonly lastSeen?: HostLastSeen;

    readonly environmentOf?: ReadonlyMap<string, EnvironmentId>;

    readonly pendingSince?: ReadonlyMap<EnvironmentId, number>;

    readonly stalls?: ReadonlyMap<EnvironmentId, ServerEventLoopStall>;

    readonly idleBilling?: ReadonlyMap<
      string,
      { readonly owner: EnvironmentId; readonly ownerLabel: string; readonly ownedHere: boolean }
    >;

    readonly ko?: boolean;
  } = {},
  gt: ReturnType<typeof useGT> = gtFallback,
): ReadonlyArray<FleetAlert> {
  const { ko = false, unreadable = [] } = options;
  const lastSeen = options.lastSeen ?? new Map();
  const alerts: FleetAlert[] = unreadable.map(({ key, label }) => ({
    key: key + ":unreadable",
    tone: "warning",
    label,
    detail: gt("Could not read its host status; showing what it last reported"),
  }));
  for (const row of rows) {
    const connection = row.machineId === null ? undefined : connections.get(row.machineId);
    const environmentId =
      row.machineId === null ? undefined : options.environmentOf?.get(row.machineId);
    const act = (kind: FleetAlertActionKind) =>
      environmentId === undefined ? {} : { action: { kind, environmentId } };
    const fromConnection = connection === undefined ? null : connectionAlert(connection, now, ko);
    if (fromConnection !== null) {
      const { retry, ...alert } = fromConnection;
      alerts.push({
        key: row.key + ":connection",
        label: row.label,
        ...alert,
        ...(retry ? act("retry") : {}),
      });
    }
    const billing = row.machineId === null ? undefined : options.idleBilling?.get(row.machineId);
    if (billing !== undefined) {
      const detail = ko
        ? "작업 없이 켜져 있어요. 켜져 있는 동안 Boat 요금이 나와요"
        : "Running with nothing on it; Boat bills while it runs";
      alerts.push({
        key: row.key + ":idle-billing",
        tone: "warning",
        label: row.label,
        ...(billing.ownedHere
          ? { detail, action: { kind: "cloud_machines", environmentId: billing.owner } }
          : {
              detail:
                detail +
                (ko
                  ? ". " + billing.ownerLabel + "의 설정 → 연결 → 클라우드 머신에서 멈출 수 있어요"
                  : ". Stop it from " +
                    billing.ownerLabel +
                    "'s Settings → Connections → Cloud machines"),
            }),
      });
    }
    const entry = row.entry;
    if (entry === null) continue;
    if (fromConnection === null && (row.tone === "stale" || row.tone === "unreachable")) {
      const lastKnown = lastKnownLabel(row, lastSeen, now, ko);
      const why =
        entry.message === undefined
          ? null
          : (ko ? hostFailureKo : plainHostFailure)(row.label, entry.message);
      const unreachable = ko ? "연결할 수 없음" : "Unreachable";
      alerts.push({
        key: row.key + ":reach",
        tone: "warning",
        label: row.label,
        detail:
          why === null
            ? lastKnown === null
              ? unreachable
              : unreachable + ", " + lastKnown
            : lastKnown === null
              ? why
              : why + " · " + lastKnown,
      });
    }
    const metrics = row.tone === "ok" ? entry.metrics : undefined;
    const storage =
      metrics?.storage === undefined ? null : presentHostStorage(metrics.storage, now);

    let storageExplained = false;
    if (fromConnection === null && row.tone === "ok") {
      const pendingSinceMs =
        environmentId === undefined ? null : (options.pendingSince?.get(environmentId) ?? null);
      const stall = environmentId === undefined ? undefined : options.stalls?.get(environmentId);
      const responsiveness = presentHostResponsiveness({
        pendingSinceMs,
        stall,
        storage,
        nowMs: now,
      });
      if (responsiveness !== null) {
        storageExplained = responsiveness.compact;
        alerts.push({
          key: row.key + ":responsive",
          tone: responsiveness.tone === "destructive" ? "destructive" : "warning",
          label: row.label,
          detail: ko
            ? (responsiveness.kind === "froze"
                ? durationKo(stall?.durationMs ?? 0) + " 동안 멈췄어요"
                : "응답 없음 · " + durationKo(now - (pendingSinceMs ?? now))) +
              " · " +
              slowCauseKo(storage, stall)
            : responsiveness.label + " · " + responsiveness.cause,
          ...(responsiveness.compact ? act("compact") : {}),
        });
      }
    }
    if (
      storage !== null &&
      (storage.compactingMs !== null || (storage.alert !== null && !storageExplained))
    ) {
      const progress =
        storage.compactingMs === null
          ? null
          : ko
            ? "기록 정리 중 · " + durationKo(storage.compactingMs)
            : "Compacting history · " + formatHealthDuration(storage.compactingMs);
      alerts.push({
        key: row.key + ":storage",
        tone:
          storage.tone === "destructive"
            ? "destructive"
            : storage.alert === null
              ? "muted"
              : "warning",
        label: row.label,
        detail: [ko ? storageAlertKo(storage) : storage.alert, progress]
          .filter((part) => part !== null)
          .join(" · "),
        lines:
          ko && metrics?.storage
            ? storageLinesKo(storage, metrics.storage)
            : [storage.summary, storage.archive, storage.lastResult].filter(
                (line) => line !== null,
              ),
        ...(storage.action === null || progress !== null ? {} : act(storage.action)),
      });
    }
    const strays = presentHostStrays(metrics?.strays, now);
    if (strays !== null) {
      alerts.push({
        key: row.key + ":strays",
        tone: "muted",
        label: row.label,
        detail: ko ? "남아 있는 ntpo 서버 " + strays.count + "개" : strays.detail,
        lines: strays.lines,
        ...act("clean_up"),
      });
    }
    if (row.tone === "unsupported") {
      alerts.push({
        key: row.key + ":unsupported",
        tone: "muted",
        label: row.label,
        detail: ko ? "ntpo를 업데이트하면 상태를 볼 수 있어요" : "Update ntpo to report status",
      });
    }

    const pressure = entry.pressure;
    if (row.tone === "ok" && pressure !== undefined && pressure.level !== "ok") {
      const top = pressure.reasons[0];
      const reason =
        top === undefined ? undefined : ko ? pressureReasonKo(top.message) : top.message;
      const critical = pressure.level === "critical";
      const heading =
        top?.signal === "disk"
          ? critical
            ? ko
              ? "디스크가 거의 찼어요"
              : "Almost out of disk space"
            : ko
              ? "디스크 공간이 부족해요"
              : "Low on disk space"
          : critical
            ? ko
              ? "과부하"
              : "Overloaded"
            : ko
              ? "부하가 높아요"
              : "Under heavy load";

      const disk = pressure.reasons.some((entry) => entry.signal === "disk");
      alerts.push({
        key: row.key + ":pressure",
        tone: pressure.level === "critical" ? "destructive" : "warning",
        label: row.label,
        detail: heading + (reason === undefined ? "" : (ko ? " · " : ", ") + reason),
        ...(disk ? act("storage") : {}),
      });
    }

    const version =
      entry.serverVersion === undefined
        ? ""
        : (ko ? " · ntpo " : ", runs ntpo ") + entry.serverVersion;
    if (row.tone === "ok" && entry.compatibility === "incompatible") {
      alerts.push({
        key: row.key + ":version",
        tone: "destructive",
        label: row.label,
        detail: (ko ? "호환되지 않는 버전" : "Incompatible") + version,
      });
    } else if (row.tone === "ok" && entry.compatibility === "degraded") {
      alerts.push({
        key: row.key + ":version",
        tone: "muted",
        label: row.label,
        detail: (ko ? "호환 여부를 알 수 없음" : "Compatibility unknown") + version,
      });
    } else if (entry.compatibility === undefined && entry.versionMismatch === true) {
      alerts.push({
        key: row.key + ":version",
        tone: "warning",
        label: row.label,
        detail:
          entry.serverVersion === undefined
            ? ko
              ? "ntpo 버전이 달라요"
              : "Different ntpo version"
            : (ko ? "ntpo 버전 " : "Runs ntpo ") + entry.serverVersion,
      });
    }
  }
  return alerts.toSorted((left, right) => ALERT_ORDER[left.tone] - ALERT_ORDER[right.tone]);
}

export type ThroughputShell = Pick<
  EnvironmentThreadShell,
  "environmentId" | "archivedAt" | "deletedAt" | "sideChatOf" | "lineage" | "latestRun"
>;

export interface FleetThroughput {
  readonly started: number;
  readonly finished: number;

  readonly startedBuckets: ReadonlyArray<number>;
  readonly finishedBuckets: ReadonlyArray<number>;
}

const THROUGHPUT_WINDOW_MS = 60 * 60_000;
export const THROUGHPUT_BUCKETS = 12;

interface RunTimes {
  readonly started: number | null;
  readonly finished: number | null;
}

const runTimesByShell = new WeakMap<ThroughputShell, RunTimes | null>();

function runTimesOf(shell: ThroughputShell): RunTimes | null {
  const cached = runTimesByShell.get(shell);
  if (cached !== undefined) return cached;
  const run = shell.latestRun;
  const times =
    run === null ||
    shell.archivedAt !== null ||
    shell.deletedAt !== null ||
    shell.sideChatOf != null ||
    shell.lineage.relationshipToParent === "subagent"
      ? null
      : {
          started: run.startedAt === null ? null : Date.parse(run.startedAt),
          finished: run.completedAt === null ? null : Date.parse(run.completedAt),
        };
  runTimesByShell.set(shell, times);
  return times;
}

export function fleetThroughput(
  shells: ReadonlyArray<ThroughputShell>,
  connected: ReadonlySet<EnvironmentId>,
  now: number,
  windowMs = THROUGHPUT_WINDOW_MS,
  buckets = THROUGHPUT_BUCKETS,
): FleetThroughput {
  const from = now - windowMs;
  const bucketMs = windowMs / buckets;
  const startedBuckets: number[] = Array.from({ length: buckets }, () => 0);
  const finishedBuckets: number[] = Array.from({ length: buckets }, () => 0);
  const place = (at: number | null, into: number[]) => {
    if (at === null || !(at >= from && at <= now)) return false;
    into[Math.min(buckets - 1, Math.floor((at - from) / bucketMs))]! += 1;
    return true;
  };
  let started = 0;
  let finished = 0;
  for (const shell of shells) {
    const times = runTimesOf(shell);
    if (times === null || !connected.has(shell.environmentId)) continue;
    if (place(times.started, startedBuckets)) started += 1;
    if (place(times.finished, finishedBuckets)) finished += 1;
  }
  return { started, finished, startedBuckets, finishedBuckets };
}

export function throughputEqual(left: FleetThroughput, right: FleetThroughput): boolean {
  return (
    left.started === right.started &&
    left.finished === right.finished &&
    left.startedBuckets.every((count, index) => count === right.startedBuckets[index]) &&
    left.finishedBuckets.every((count, index) => count === right.finishedBuckets[index])
  );
}

export interface FleetQuotaRow {
  readonly key: string;
  readonly label: string;

  readonly host: string | null;
  readonly driver: HostStatusQuota["driver"];
  readonly windows: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly usedPercent: number;
  }>;
  readonly peak: number;
}

export function quotaRows(
  rows: ReadonlyArray<FleetHostRow>,
  maxWindows = 2,
): ReadonlyArray<FleetQuotaRow> {
  const byAccount = new Map<string, { quota: HostStatusQuota; host: string | null }>();
  for (const row of rows) {
    for (const quota of row.entry?.metrics?.quotas ?? []) {
      if (quota.limits.unavailable !== undefined || quota.limits.windows.length === 0) continue;
      const fingerprint = quota.limits.credentialFingerprint;
      const key =
        fingerprint === undefined
          ? JSON.stringify([row.key, quota.instanceId])
          : JSON.stringify([quota.driver, fingerprint]);
      const existing = byAccount.get(key);
      if (existing === undefined || existing.quota.limits.checkedAt < quota.limits.checkedAt) {
        byAccount.set(key, { quota, host: fingerprint === undefined ? row.label : null });
      }
    }
  }
  return [...byAccount]
    .map(([key, { quota, host }]): FleetQuotaRow => {
      const windows = quota.limits.windows
        .toSorted((left, right) => right.usedPercent - left.usedPercent)
        .slice(0, maxWindows)
        .map(({ id, label, usedPercent }) => ({ id, label, usedPercent }));
      return {
        key,
        label: quota.displayName ?? quota.instanceId,
        host,
        driver: quota.driver,
        windows,
        peak: windows[0]?.usedPercent ?? 0,
      };
    })
    .toSorted((left, right) => right.peak - left.peak);
}

export function sparklinePath(
  values: ReadonlyArray<number | null>,
  width: number,
  height: number,
  max: number,
  slots = HOST_HISTORY_CAPACITY,
  shape: "line" | "step" = "line",
): string {
  if (values.length === 0 || max <= 0) return "";
  const step = width / Math.max(1, slots - 1);
  const offset = width - step * (values.length - 1);
  const y = (value: number) =>
    +(height - (Math.min(max, Math.max(0, value)) / max) * height).toFixed(2);
  let path = "";
  let open = false;
  values.forEach((value, index) => {
    if (value === null) {
      open = false;
      return;
    }
    const x = +(offset + step * index).toFixed(2);
    path += !open
      ? "M" + x + " " + y(value)
      : shape === "step"
        ? "H" + x + "V" + y(value)
        : "L" + x + " " + y(value);
    open = true;
  });
  if (values.length === 1 && values[0] !== null) {
    const level = y(values[0]!);
    return "M" + +(width - step).toFixed(2) + " " + level + "L" + width + " " + level;
  }
  return path;
}
