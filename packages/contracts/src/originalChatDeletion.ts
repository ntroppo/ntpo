import { ProviderDriverKind } from "./providerInstance.ts";

/** Agents with an official way to delete one chat from their own storage. */
export const ORIGINAL_CHAT_DELETION_DRIVERS: ReadonlyArray<ProviderDriverKind> = [
  ProviderDriverKind.make("claudeAgent"),
  ProviderDriverKind.make("codex"),
];
