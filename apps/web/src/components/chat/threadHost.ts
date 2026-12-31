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
}

// The whole chat view reads these warnings, so a reading that would show the same text is no change.
const sameWarning = (left: DiskWarning | null, right: DiskWarning | null) =>
  left === right ||
  (left !== null &&
    right !== null &&
    left.level === right.level &&
    left.path === right.path &&
    formatDiskFreeSummary(left, false) === formatDiskFreeSummary(right, false));

type LeveledDisk = HostDiskUsage & { readonly level: HostPressureLevel };
const toWarning = (disk: LeveledDisk | null): DiskWarning | null =>
  disk === null || disk.level === "ok"
    ? null
    : {
        level: disk.level,
        availableBytes: disk.availableBytes,
        totalBytes: disk.totalBytes,
        path: disk.path,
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
export const reportedDiskWarningAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get): DiskWarning | null => {
    const reading = get(serverEnvironment.diskPressure({ environmentId, input: {} }));
    return AsyncResult.isSuccess(reading) ? toWarning(reading.value) : null;
  }).pipe(Atom.withEquality(sameWarning)),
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
