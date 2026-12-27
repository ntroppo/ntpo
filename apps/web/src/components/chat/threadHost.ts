import { matchFleetHostEntries } from "@ntpo/client-runtime/state/fleet-heat";
import type {
  EnvironmentId,
  HostDiskUsage,
  HostPressureLevel,
  HostStatusEntry,
} from "@ntpo/contracts";
import { AsyncResult, Atom } from "effect/reactivity";

import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { serverEnvironment } from "~/state/server";
import { fleetConsoleTelemetryAtom } from "../fleet/fleetConsoleTelemetry";
import { evaluateDiskUsage, formatDiskFreeSummary } from "./remoteDiskGuard";

/** A machine's entry in the shared telemetry, answering for itself or through the primary. */
export function environmentHostEntry(input: {
  readonly environmentId: EnvironmentId;
  readonly environments: Atom.Type<typeof fleetPageEnvironmentsAtom>;
  readonly reports: ReadonlyMap<EnvironmentId, ReadonlyArray<HostStatusEntry>>;
  readonly primaryEnvironmentId: EnvironmentId | null;
}): HostStatusEntry | undefined {
  return matchFleetHostEntries({
    machines: input.environments.map((candidate) => ({
      id: candidate.environmentId,
      label: candidate.label,
      environmentId: candidate.environmentId,
      sshHost: null,
    })),
    sshAliases: new Map(
      input.environments.map((candidate) => [candidate.environmentId, candidate.sshAliases]),
    ),
    reports: input.reports,
    primaryEnvironmentId: input.primaryEnvironmentId,
  }).get(input.environmentId);
}

export interface DiskWarning extends Pick<HostDiskUsage, "availableBytes" | "totalBytes"> {
  readonly level: Exclude<HostPressureLevel, "ok">;
  readonly path?: string | undefined;
  /** When the disk entered this level, from a machine that keeps track. */
  readonly since?: string | undefined;
}

/** `ok` is the machine's own verdict; `unavailable` means it has given none. */
export type ReportedDiskState =
  | { readonly kind: "ok" }
  | { readonly kind: "warning"; readonly warning: DiskWarning }
  | { readonly kind: "unavailable" };

// The whole chat view reads these warnings, so a reading that would show the same text is no change.
const sameWarning = (left: DiskWarning | null, right: DiskWarning | null) =>
  left === right ||
  (left !== null &&
    right !== null &&
    left.level === right.level &&
    left.path === right.path &&
    left.since === right.since &&
    formatDiskFreeSummary(left, false) === formatDiskFreeSummary(right, false));

const sameReportedState = (left: ReportedDiskState, right: ReportedDiskState) =>
  left.kind === "warning" && right.kind === "warning"
    ? sameWarning(left.warning, right.warning)
    : left.kind === right.kind;

type LeveledDisk = HostDiskUsage & {
  readonly level: HostPressureLevel;
  readonly since?: string | undefined;
};
const toWarning = (disk: LeveledDisk | null): DiskWarning | null =>
  disk === null || disk.level === "ok"
    ? null
    : {
        level: disk.level,
        availableBytes: disk.availableBytes,
        totalBytes: disk.totalBytes,
        path: disk.path,
        since: disk.since,
      };

/** For a machine that has no such reading, so a hook can always read an atom. */
export const NO_THREAD_HOST_VALUE_ATOM = Atom.make(null);

/** The alias this client reaches the machine through over SSH. */
export const sshAliasAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(
    (get): string | null =>
      get(fleetPageEnvironmentsAtom).find((candidate) => candidate.environmentId === environmentId)
        ?.sshAliases[0] ?? null,
  ),
);

/** The disk by the machine's own limits. Only for one that reports `storageUsage`. */
export const reportedDiskStateAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get): ReportedDiskState => {
    const reading = get(serverEnvironment.diskPressure({ environmentId, input: {} }));
    if (!AsyncResult.isSuccess(reading) || reading.value === null) return { kind: "unavailable" };
    const warning = toWarning(reading.value);
    return warning === null ? { kind: "ok" } : { kind: "warning", warning };
  }).pipe(Atom.withEquality(sameReportedState)),
);

/** Low disk in the telemetry the fleet already reads; a last known value is no current warning. */
export const telemetryDiskWarningAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get): DiskWarning | null => {
    const entry = environmentHostEntry({
      environmentId,
      environments: get(fleetPageEnvironmentsAtom),
      reports: get(fleetConsoleTelemetryAtom).reports,
      primaryEnvironmentId: get(primaryEnvironmentIdAtom),
    });
    if (entry?.reachability !== "ok" || entry.lastKnown === true) return null;
    return toWarning(evaluateDiskUsage(entry.metrics?.disk));
  }).pipe(Atom.withEquality(sameWarning)),
);
