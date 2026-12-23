import { scopeThreadRef } from "@ntpo/client-runtime/environment";

import { useComposerDraftStore } from "~/composerDraftStore";
import { type GlobalAgentLegacyRoute, legacyGlobalAgentRoute } from "~/globalAgentRoute";
import { useGlobalAgentStore } from "~/globalAgentStore";
import { useThreadShell } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { ntpoBotEnvironmentInputs } from "./ntpoBotEnvironmentInputs";
import { useNtpoBotRefusals } from "./useNtpoBotComputerReadable";

import type { NtpoBotEnvironmentInput } from "@ntpo/client-runtime/ntpoBot";

/** Every machine as ntpo bot sees it: connected, refused, offering channels, primary. */
export function useNtpoBotEnvironments(): ReadonlyArray<NtpoBotEnvironmentInput> {
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const refused = useNtpoBotRefusals(environments, primaryEnvironmentId);
  return ntpoBotEnvironmentInputs(environments, primaryEnvironmentId, refused);
}

/** Where the old global agent still opens in its coding view, if anywhere. */
export function useLegacyGlobalAgentRoute(): GlobalAgentLegacyRoute | null {
  const legacyRef = useGlobalAgentStore((state) => state.ref);
  const legacyThreadRef =
    legacyRef === null ? null : scopeThreadRef(legacyRef.environmentId, legacyRef.threadId);
  const legacyShell = useThreadShell(legacyThreadRef);
  const legacyDraftUnpromoted = useComposerDraftStore((store) => {
    const session = legacyRef === null ? null : store.getDraftSession(legacyRef.draftId);
    return session !== null && session.promotedTo == null;
  });
  return legacyGlobalAgentRoute(legacyRef, legacyShell, legacyDraftUnpromoted);
}
