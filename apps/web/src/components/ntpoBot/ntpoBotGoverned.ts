import { homeWorkGoverns } from "@ntpo/client-runtime/ntpoBot";
import type { EnvironmentId } from "@ntpo/contracts";
import { Atom } from "effect/reactivity";
import { channelEnvironment } from "~/state/channels";

/** Whether Home governs an environment, as one boolean: its readers re-render only when it flips. */
export const ntpoBotGovernedAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) =>
    homeWorkGoverns(get(channelEnvironment.homeCurrentOpenableWorkByEnvironment(environmentId))),
  ).pipe(Atom.withLabel(`ntpo-bot:home-governed:${environmentId}`)),
);
