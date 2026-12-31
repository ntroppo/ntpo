import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import { useContext } from "react";
import type { HomeReturnThread } from "~/components/sidebar/homeReturnThread";
import { useThreadRouteRef } from "~/hooks/useThreadRouteTarget";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { environmentThreadShells } from "~/state/threads";
import { useDesignNavigation } from "./designView";
import { useDualPaneSplitStore } from "./dualPaneSplitStore";
import { isSplitThread, splitCandidates } from "./splitThreads";

type OpenTabs = ReadonlyArray<{ readonly target: HomeReturnThread }>;

/** Null where there is no conversation canvas to split, or no second conversation to show. */
export function useDualPaneSplit(open: OpenTabs) {
  const navigation = useDesignNavigation();
  const registry = useContext(RegistryContext);
  const enabled = useDualPaneSplitStore((state) => state.enabled);
  const main = useThreadRouteRef();
  const mainKey = main && scopedThreadKey(main);
  const available = useAtomValue(environmentThreadShells.navigationThreadShellsAtom, (shells) =>
    shells.some(
      (shell) =>
        isSplitThread(shell) &&
        scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)) !== mainKey,
    ),
  );
  if (!navigation || (!available && !enabled)) return null;
  const toggle = () => {
    // The experiment design takes the same space, so the split comes back with the chat.
    if (navigation.view !== "chat") {
      navigation.chat();
      if (enabled) return;
    }
    useDualPaneSplitStore.getState().toggleSplit(
      splitCandidates({
        shells: registry.get(environmentThreadShells.navigationThreadShellsAtom),
        openThreadKeys: open.flatMap(({ target }) =>
          target.kind === "server" ? [`${target.environmentId}:${target.threadId}`] : [],
        ),
        environments: registry.get(fleetPageEnvironmentsAtom),
      }),
      mainKey,
    );
  };
  return { shown: enabled && navigation.view === "chat", toggle };
}
