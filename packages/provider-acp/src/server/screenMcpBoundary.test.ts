import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import { buildRuntimeInstructions } from "@ntpo/provider-core/server/runtimeInstructions";

import { acpMcpActivation, acpMcpContext } from "./mcpContext.ts";

it.each(["grok", "antigravity", "acp"] as const)(
  "%s sends NTPO's authenticated bridge in stdio and ACP forms, with detached screen guidance off",
  (driver) => {
    const session = {
      environmentId: EnvironmentId.make(`environment-${driver}-screen`),
      threadId: ThreadId.make(`thread-${driver}-screen`),
      providerSessionId: `session-${driver}-screen`,
      providerInstanceId: ProviderInstanceId.make(driver),
      endpoint: "http://127.0.0.1:43123/mcp",
      authorizationHeader: `Bearer ${driver}-screen`,
      browserToolsAvailable: true,
      builtInSkills: ["screen-code"] as const,
      screenCodeSkillPath: "/state/skills/screen-code/SKILL.md",
    };
    const context = acpMcpContext(session, { command: "/ntpo/node", entrypoint: undefined });
    const activation = acpMcpActivation(context);
    expect(activation.mcpServers[0]).toMatchObject({
      name: "ntpo",
      env: [
        { name: "ELECTRON_RUN_AS_NODE", value: "1" },
        { name: "NTPO_ACP_MCP_ENDPOINT", value: session.endpoint },
        { name: "NTPO_ACP_MCP_AUTHORIZATION", value: session.authorizationHeader },
      ],
    });
    expect(activation.acpMcpServers[0]).toMatchObject({
      type: "acp",
      name: "ntpo",
      serverId: "ntpo",
    });
    // Provider-side approval is outside ntpo; this checks only the activation ntpo sends.
    expect(
      buildRuntimeInstructions({
        harness: "ACP",
        screenCode: context.screenCodeSkill,
        screenCodeSkillPath: context.screenCodeSkillPath,
        screenCodeCompact: true,
      }),
    ).toContain(session.screenCodeSkillPath);
    const { screenCodeSkillPath: _path, ...detached } = session;
    const refused = acpMcpContext(
      { ...detached, builtInSkills: [] },
      { command: "/ntpo/node", entrypoint: undefined },
    );
    expect(refused.screenCodeSkill).toBe(false);
  },
);
