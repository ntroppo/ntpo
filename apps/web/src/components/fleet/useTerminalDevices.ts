import { useAtomValue } from "@effect/atom-react";
import { fleetPageEnvironmentsAtom } from "../../state/fleet";
import { useRegisteredSshHosts } from "../../state/registeredSshHosts";

/** The devices a terminal can open on: registered SSH aliases this computer can resolve. */
export function useTerminalDevices() {
  const environments = useAtomValue(fleetPageEnvironmentsAtom);
  const { data, isPending } = useRegisteredSshHosts(
    environments.flatMap((environment) => environment.sshAliases),
  );
  return { aliases: (data ?? []).map((host) => host.alias), isPending };
}
