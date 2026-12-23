import type { ClientSettings } from "@ntpo/contracts";

/**
 * Carries the answer of the computer-use prompt from before firstRunPrompts existed, so a
 * profile that already answered is not asked again.
 */
export function foldLegacyFirstRunPrompt(settings: ClientSettings): ClientSettings {
  const { computerUsePrompt, ...rest } = settings;
  if (computerUsePrompt === undefined) return settings;
  if (computerUsePrompt === "pending" || rest.firstRunPrompts.computerUse !== "pending")
    return rest;
  return {
    ...rest,
    firstRunPrompts: {
      ...rest.firstRunPrompts,
      computerUse: computerUsePrompt === "enabled" ? "answered" : "later",
    },
  };
}

/** "merge-manager" reads "Merge manager". */
export function profileLabel(id: string): string {
  const words = id.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
