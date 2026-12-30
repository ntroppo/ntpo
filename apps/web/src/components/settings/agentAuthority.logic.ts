import type { HostStatusEntry, NtpoclawHostSyncState } from "@ntpo/contracts";
import { msg } from "gt-react";

const BEHIND: Readonly<Partial<Record<NtpoclawHostSyncState, string>>> = {
  outdated: msg("needs an ntpo update"),
  pending: msg("waiting"),
};

/** The connected hosts where the chosen limit is not in force yet. */
export function hostsWithoutPolicy(hosts: ReadonlyArray<HostStatusEntry>) {
  return hosts.flatMap(({ host, ntpoclaw }) => {
    const state = ntpoclaw === undefined ? undefined : BEHIND[ntpoclaw.state];
    return host === null || state === undefined ? [] : [{ host, state }];
  });
}
