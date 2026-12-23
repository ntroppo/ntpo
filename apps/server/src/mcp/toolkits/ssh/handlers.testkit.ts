import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import * as Layer from "effect/Layer";

import * as Profiles from "../../../ntpoclaw/PermissionProfiles.ts";
import * as Sqlite from "../../../persistence/Sqlite.ts";
import * as PermissionSettings from "../../../serverSettings.ts";
import type * as McpInvocationContext from "../../McpInvocationContext.ts";

/** Permission profiles with ntpo bot off, or on with the named default profile. */
export const profileLayer = (id?: string) => {
  const base = Profiles.layer.pipe(
    Layer.provide(
      PermissionSettings.layerTest({
        ntpoclaw: { enabled: id !== undefined, defaultProfile: id ?? "worker" },
      }),
    ),
  );
  return id === undefined ? base : base.pipe(Layer.provide(Sqlite.layerMemory));
};

export const threadId = ThreadId.make("ssh-caller");
export const scope: McpInvocationContext.McpInvocationScope = {
  environmentId: EnvironmentId.make("environment:ssh-attachments"),
  requestNamespace: "provider:ssh-attachments",
  thread: {
    threadId,
    providerSessionId: "provider:ssh-attachments",
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  capabilities: new Set(["orchestration"]),
  issuedAt: 0,
};
