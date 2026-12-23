import {
  environmentSupportsChannelLedger,
  type NtpoBotEnvironmentInput,
} from "@ntpo/client-runtime/ntpoBot";
import type { EnvironmentId } from "@ntpo/contracts";

import { resolveEnvironmentOptionLabel } from "~/components/BranchToolbar.logic";
import type { EnvironmentPresentation } from "~/state/environments";
import type { NtpoBotRefusal } from "./useNtpoBotComputerReadable";

/** Every machine as ntpo bot sees it, for the hook, the answer-time read and the Home atom. */
export function ntpoBotEnvironmentInputs(
  environments: ReadonlyArray<EnvironmentPresentation>,
  primaryEnvironmentId: EnvironmentId | null,
  /** Only the hook passes refusals; picking a computer never depends on them. */
  refused?: ReadonlyMap<EnvironmentId, NtpoBotRefusal>,
): ReadonlyArray<NtpoBotEnvironmentInput> {
  return environments.map((entry) => ({
    environmentId: entry.environmentId,
    connected: entry.connection.phase === "connected",
    supportsChannelLedger: environmentSupportsChannelLedger(
      entry.serverConfig?.environment.capabilities,
    ),
    supportsBotStatus: entry.serverConfig?.environment.capabilities.ntpoBotStatus === true,
    primary: entry.environmentId === primaryEnvironmentId,
    label: resolveEnvironmentOptionLabel({
      isPrimary: entry.environmentId === primaryEnvironmentId,
      environmentId: entry.environmentId,
      runtimeLabel: entry.serverConfig?.environment.label ?? null,
      savedLabel: entry.label,
    }),
    settingsSnapshot: entry.serverConfig?.settings ?? null,
    homeTarget: {
      environmentId: entry.environmentId,
      connected: entry.connection.phase === "connected",
      supportsHome: entry.serverConfig?.environment.capabilities.ntpoBotHome === true,
      supportsBot: environmentSupportsChannelLedger(entry.serverConfig?.environment.capabilities),
      settingsLoaded: entry.serverConfig?.settings != null,
      home: entry.serverConfig?.settings?.ntpoBotHome ?? null,
    },
    ...(refused?.has(entry.environmentId) ? { refused: true } : {}),
    ...(refused?.get(entry.environmentId) === "session-ended" ? { sessionEnded: true } : {}),
  }));
}
