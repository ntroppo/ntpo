import * as Schema from "effect/Schema";

import { ProviderDriverKind } from "./providerInstance.ts";

/** What a new chat opens as: ntpo's own chat screen, or the agent's own terminal app. */
export const ChatScreen = Schema.Literals(["chat", "terminal"]);
export type ChatScreen = typeof ChatScreen.Type;

/** Agents whose terminal app ntpo can start with a first message and continue later. */
export const TERMINAL_CHAT_DRIVERS: ReadonlyArray<ProviderDriverKind> = [
  ProviderDriverKind.make("claudeAgent"),
  ProviderDriverKind.make("codex"),
];

/** The terminal inside a terminal chat that runs the agent. */
export const TERMINAL_CHAT_TERMINAL_ID = "agent-chat";

/** Windows allows 32,767 characters for a whole command line. */
export const TERMINAL_CHAT_PROMPT_MAX_CHARS = 24_000;

export const TerminalChatPrompt = Schema.String.check(
  Schema.isMaxLength(TERMINAL_CHAT_PROMPT_MAX_CHARS),
);

/** Present on a thread that runs in the agent's terminal app instead of through turns. */
export const TerminalChat = Schema.Struct({
  prompt: TerminalChatPrompt,
  /** The agent waits for the thread's new worktree before it starts. */
  needsWorktree: Schema.Boolean,
});
export type TerminalChat = typeof TerminalChat.Type;

/** What a thread's shell carries of it; the first message stays with the thread itself. */
export const TerminalScreen = Schema.Struct({ needsWorktree: Schema.Boolean });
