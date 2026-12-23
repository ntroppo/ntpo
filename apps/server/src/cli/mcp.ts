import * as Console from "effect/Console";
import { Command } from "effect/cli";

import { MCP_CLIENT_SKILL } from "./mcpClientSkill.ts";

const mcpSkillCommand = Command.make("skill").pipe(
  Command.withDescription(
    "Print the guide for connecting an MCP client to ntpo, as an installable SKILL.md.",
  ),
  Command.withHandler(() => Console.log(MCP_CLIENT_SKILL.trimEnd())),
);

export const mcpCommand = Command.make("mcp").pipe(
  Command.withDescription("Connect MCP clients that ntpo did not start to this environment."),
  Command.withSubcommands([mcpSkillCommand]),
);
