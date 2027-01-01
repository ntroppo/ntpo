import { englishFleetText, type FleetText } from "@ntpo/client-runtime/state/fleet-text";
import type { ConnectionOnboarding } from "@ntpo/client-runtime/connection";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import type {
  DesktopSshEnvironmentTarget,
  DesktopSshPreparationProgress,
  EnvironmentId,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { sshRuntime } from "~/state/sshRuntime";
import {
  formatDesktopSshConnectionError,
  isSshConnectionSuperseded,
} from "./ConnectionsSettings.logic";
import type { PendingSshAddOutcome } from "./pendingSshAdds";

export async function runSshAdd(
  connect: (
    input: ConnectionOnboarding.SshConnectionInput,
  ) => Promise<AtomCommandResult<unknown, unknown>>,
  input: {
    readonly environmentId: EnvironmentId;
    readonly target: DesktopSshEnvironmentTarget;
    readonly expectedEnvironmentId: EnvironmentId | null;
    readonly report: (progress: DesktopSshPreparationProgress) => void;
    readonly gt?: FleetText;
  },
): Promise<PendingSshAddOutcome> {
  const { target, gt = englishFleetText } = input;
  const result = await connect({
    target,
    label: "",
    onPreparationProgress: (progress) => Effect.sync(() => input.report(progress)),
    ...(target.alias.startsWith("ntpo-") ? { keyOnly: true } : {}),
    ...(input.expectedEnvironmentId ? { expectedEnvironmentId: input.expectedEnvironmentId } : {}),
  });
  if (result._tag === "Success") return { _tag: "connected" };
  const error = squashAtomCommandFailure(result);
  if (isAtomCommandInterrupted(result) || isSshConnectionSuperseded(error)) {
    return { _tag: "dropped" };
  }
  const message = formatDesktopSshConnectionError(error);
  const current = await sshRuntime.refresh.run(appAtomRegistry, {
    environmentId: input.environmentId,
    target,
  });
  return {
    _tag: "failed",
    message:
      current._tag === "Success" && current.value?.status?.state === "ready"
        ? gt("ntpo is ready on {host}, but the connection couldn't be saved. {message}", {
            host: target.alias,
            message,
          })
        : message,
  };
}
