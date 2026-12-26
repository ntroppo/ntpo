import type { ScopedThreadRef } from "@ntpo/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useThreadRouteTarget } from "~/hooks/useThreadRouteTarget";
import { buildThreadRouteParams } from "~/threadRoutes";
import { useDualPaneSplitStore } from "./dualPaneSplitStore";

/** Moves the split's conversation into the main pane and keeps the one it replaces beside it. */
export function useOpenSplitThread(ref: ScopedThreadRef) {
  const navigate = useNavigate();
  const main = useThreadRouteTarget();
  return () => {
    const split = useDualPaneSplitStore.getState();
    // An unsent draft has no conversation to follow yet.
    if (main?.kind === "server") split.setSecondaryThread(main.threadRef);
    else split.closeSplit();
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };
}
