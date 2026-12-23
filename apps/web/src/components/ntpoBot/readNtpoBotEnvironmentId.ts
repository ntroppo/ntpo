import { pickNtpoBotEnvironment } from "@ntpo/client-runtime/ntpoBot";
import type { EnvironmentId } from "@ntpo/contracts";

import { useGlobalAgentStore } from "~/globalAgentStore";
import { readEnvironments, readPrimaryEnvironmentId } from "~/state/environments";
import { ntpoBotEnvironmentInputs } from "./ntpoBotEnvironmentInputs";

/** The environment ntpo bot runs on now, chosen as the roster chooses it, for answer-time checks. */
export function readNtpoBotEnvironmentId(): EnvironmentId | null {
  const environments = ntpoBotEnvironmentInputs(readEnvironments(), readPrimaryEnvironmentId());
  return (
    pickNtpoBotEnvironment(environments, useGlobalAgentStore.getState().botRef)?.environmentId ??
    null
  );
}
