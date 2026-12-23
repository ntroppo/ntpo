import { pickNtpoBotEnvironment } from "@ntpo/client-runtime/ntpoBot";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { Atom } from "effect/reactivity";

import { ntpoBotAppChannelPort } from "~/components/ntpoBot/ntpoBotAppChannelPort";
import { ntpoBotEnvironmentInputs } from "~/components/ntpoBot/ntpoBotEnvironmentInputs";
import {
  ntpoBotGoverningEnvironmentId,
  useNtpoBotSessions,
} from "~/components/ntpoBot/ntpoBotSessions";
import { useGlobalAgentStore } from "~/globalAgentStore";
import { projectEnvironmentPresentation } from "./environmentProjection";
import { environmentPresentations } from "./presentation";
import { primaryEnvironmentIdAtom } from "./primaryEnvironment";

const ntpoBotRefAtom = Atom.make((get) => {
  get.addFinalizer(
    useGlobalAgentStore.subscribe((state, previous) => {
      if (state.botRef !== previous.botRef) get.setSelf(state.botRef);
    }),
  );
  return useGlobalAgentStore.getState().botRef;
}).pipe(Atom.withLabel("ntpo-bot-ref"));

const ntpoBotSessionsAtom = Atom.make((get) => {
  get.addFinalizer(
    useNtpoBotSessions.subscribe((state, previous) => {
      if (state.sessions !== previous.sessions) get.setSelf(state.sessions);
    }),
  );
  return useNtpoBotSessions.getState().sessions;
}).pipe(Atom.withLabel("ntpo-bot-sessions"));

/**
 * The computer whose bot Home governs Threads, picked as the roster and Home pick it, and only
 * while nothing this client knows keeps its Home from opening (ntpoBotGoverningEnvironmentId).
 * Otherwise null, and every computer keeps the legacy rule.
 */
export const ntpoBotHomeEnvironmentIdAtom = Atom.make((get) => {
  const environments = ntpoBotEnvironmentInputs(
    [...get(environmentPresentations.presentationsAtom).entries()].map(
      ([environmentId, presentation]) =>
        projectEnvironmentPresentation(environmentId, presentation),
    ),
    get(primaryEnvironmentIdAtom),
  );
  const botRef = get(ntpoBotRefAtom);
  const picked = pickNtpoBotEnvironment(environments, botRef);
  return ntpoBotGoverningEnvironmentId({
    port: isNtpoFeatureEnabled("inAppBot") ? ntpoBotAppChannelPort : null,
    environments,
    botRef,
    session: picked === null ? undefined : get(ntpoBotSessionsAtom).get(picked.environmentId),
  });
}).pipe(Atom.withLabel("ntpo-bot-home-environment"));
