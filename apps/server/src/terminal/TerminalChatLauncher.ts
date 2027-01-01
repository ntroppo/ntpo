import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { ShellCandidate } from "./Manager.ts";

export class TerminalChatLaunchError extends Schema.TaggedError<TerminalChatLaunchError>()(
  "TerminalChatLaunchError",
  { message: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {}

export interface TerminalChatLaunchInput {
  readonly threadId: string;
  readonly terminalId: string;
  readonly cwd: string;
}

/** What a terminal chat's own terminal runs in place of a shell, or null for every other one. */
export class TerminalChatLauncher extends Context.Reference<{
  readonly resolve: (
    input: TerminalChatLaunchInput,
    env: NodeJS.ProcessEnv,
  ) => Effect.Effect<ShellCandidate | null, TerminalChatLaunchError>;
}>("ntpo/terminal/TerminalChatLauncher", {
  defaultValue: () => ({ resolve: () => Effect.succeed(null) }),
}) {}
