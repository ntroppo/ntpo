import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef } from "@ntpo/contracts";
import { TerminalIcon } from "~/components/solar";
import { useResearchLocale } from "~/research/i18n";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { Toggle } from "../ui/toggle";
import { CompanionSshTerminalDrawer } from "./CompanionSshTerminalDrawer";
import { useCompanionSshTerminalStore } from "./companionSshTerminalStore";

/** The SSH server a thread runs on, or null when this client reaches it another way. */
function useCompanionSshServer(environmentId: EnvironmentId) {
  const environment = useAtomValue(fleetPageEnvironmentsAtom).find(
    (candidate) => candidate.environmentId === environmentId,
  );
  const sshAlias = environment?.sshAliases[0];
  if (!environment || !sshAlias) return null;
  return { sshAlias, label: environment.label, connected: environment.connected !== false };
}

export function CompanionSshTerminalToggle({
  threadRef,
  onToggled,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onToggled?: (() => void) | undefined;
}) {
  const ko = useResearchLocale() === "ko";
  const threadKey = scopedThreadKey(threadRef);
  const server = useCompanionSshServer(threadRef.environmentId);
  const open = useCompanionSshTerminalStore((state) => state.isOpen(threadKey));
  if (!server) return null;
  return (
    <Toggle
      pressed={open}
      onPressedChange={() => {
        useCompanionSshTerminalStore.getState().toggle(threadKey);
        onToggled?.();
      }}
      variant="ghost"
      size="sm"
    >
      <TerminalIcon aria-hidden />
      {ko ? "터미널" : "Terminal"}
    </Toggle>
  );
}

export function CompanionSshTerminalLane({
  threadRef,
  onClosed,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onClosed: () => void;
}) {
  const threadKey = scopedThreadKey(threadRef);
  const server = useCompanionSshServer(threadRef.environmentId);
  const open = useCompanionSshTerminalStore((state) => state.isOpen(threadKey));
  if (!server) return null;
  return (
    <CompanionSshTerminalDrawer
      key={threadKey}
      open={open}
      sshAlias={server.sshAlias}
      serverLabel={server.label}
      connected={server.connected}
      onClose={() => {
        useCompanionSshTerminalStore.getState().setOpen(threadKey, false);
        onClosed();
      }}
    />
  );
}
