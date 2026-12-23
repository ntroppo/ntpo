import { forgetNewBotEnvironment } from "@ntpo/client-runtime/ntpoBot";
import type { EnvironmentId } from "@ntpo/contracts";

let disposeSession: ((environmentId: EnvironmentId) => void) | undefined;

export function registerNtpoBotEnvironmentDisposal(
  dispose: (environmentId: EnvironmentId) => void,
) {
  disposeSession = dispose;
}

export function disposeNtpoBotEnvironment(environmentId: EnvironmentId) {
  // A New bot create, from the roster or the palette, ends with its environment.
  forgetNewBotEnvironment(environmentId);
  disposeSession?.(environmentId);
}
