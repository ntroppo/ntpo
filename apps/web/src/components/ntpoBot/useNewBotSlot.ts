import { newBotSlot, subscribeNewBots } from "@ntpo/client-runtime/ntpoBot";
import type { EnvironmentId } from "@ntpo/contracts";
import { useSyncExternalStore } from "react";

/** The environment's New bot create, and the bots it made that the list may not hold yet. */
export function useNewBotSlot(environmentId: EnvironmentId | null) {
  return useSyncExternalStore(subscribeNewBots, () => newBotSlot(environmentId));
}
