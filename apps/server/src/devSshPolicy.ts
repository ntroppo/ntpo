import type * as ServerConfig from "./config.ts";
import { DEV_SSH_REFUSAL, refuseSshHosts } from "@ntpo/ssh/hostAccess";
import * as Effect from "effect/Effect";

// Git runs this through sh with the host and command appended, which `false` ignores.
const GIT_SSH_REFUSAL = `echo '${DEV_SSH_REFUSAL}' >&2; false`;

export const applyDevSshPolicy = Effect.fn("applyDevSshPolicy")(function* (
  config: Pick<ServerConfig.ServerConfig["Service"], "devUrl">,
  environment: NodeJS.ProcessEnv,
) {
  if (config.devUrl === undefined) return;
  if (environment.NTPO_DEV_SSH === "on") {
    yield* Effect.logWarning(
      "NTPO_DEV_SSH=on: this dev server may SSH into other machines, including hosts from your SSH config.",
    );
    return;
  }
  yield* refuseSshHosts(DEV_SSH_REFUSAL);
  environment.GIT_SSH_COMMAND = GIT_SSH_REFUSAL;
  yield* Effect.logInfo(
    "This dev server does not SSH into other machines. Set NTPO_DEV_SSH=on to test remote features.",
  );
});
