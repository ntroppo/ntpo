import type { MemoryTaskGrantCeiling, OrchestrationV2ThreadLauncher } from "@ntpo/contracts";

import type { AcpMcpListedTool } from "../mcp/AcpMcpStdioBridge.ts";

export const declaredLaunchArguments = (tools: ReadonlyArray<AcpMcpListedTool>) => {
  const launch = tools.find((tool) => tool.name === "ntpo_thread_launch");
  return new Set([
    ...(launch?.argumentNames ?? []),
    ...Object.entries(launch?.nestedArgumentNames ?? {}).flatMap(([argument, fields]) =>
      fields.map((field) => argument + "." + field),
    ),
  ]);
};

export const privateLaunchArguments = (
  capabilities: {
    readonly declared: ReadonlySet<string>;
    readonly advertisesMemory: boolean;
  } | null,
  memoryGrantCeiling: MemoryTaskGrantCeiling,
  providerNotes: string | undefined,
) => {
  if (
    capabilities?.declared.has("memoryGrantCeiling") !== true ||
    (memoryGrantCeiling === "none" && !capabilities.advertisesMemory)
  )
    return {};
  return {
    memoryGrantCeiling,
    ...(providerNotes !== undefined &&
    memoryGrantCeiling !== "none" &&
    capabilities.declared.has("report") &&
    capabilities.declared.has("providerNotes")
      ? { providerNotes }
      : {}),
  };
};

/**
 * The launcher as the remote may record it. ntpo bot's work kind goes only to a remote whose
 * launcher declares it; an older one keeps the thread in its lists, which is the safe side.
 */
export const launcherForRemote = (
  launcher: OrchestrationV2ThreadLauncher | undefined,
  declared: ReadonlySet<string> | undefined,
): Partial<OrchestrationV2ThreadLauncher> => {
  if (launcher === undefined) return {};
  if (launcher.workKind === undefined || declared?.has("launchedBy.workKind") === true)
    return launcher;
  const { workKind: _workKind, ...withoutWorkKind } = launcher;
  return withoutWorkKind;
};
