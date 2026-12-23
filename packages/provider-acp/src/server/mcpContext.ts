import type * as EffectAcpSchema from "effect-acp/compat";
import * as McpProviderSession from "@ntpo/provider-core/server/mcpSession";
import { type SelfInvocation, selfInvocationArgs } from "@ntpo/shared/nodeRuntime";

export interface AcpMcpContext {
  readonly servers: ReadonlyArray<EffectAcpSchema.McpServer>;
  readonly acpServers: ReadonlyArray<EffectAcpSchema.McpServer>;
  readonly httpServers?: ReadonlyArray<EffectAcpSchema.McpServer>;
  readonly processEnvironment?: NodeJS.ProcessEnv;
  readonly endpoint?: string;
  readonly authorization?: string;
  /** The session's activation lists the managed `cua-driver` server. */
  readonly computerUse?: boolean;
  /** Identity of that driver (`cuaDriverKey`), empty when the session has none. */
  readonly computerUseKey?: string;
  /** The thread's turns carry the computer use skill (`carriesComputerUseSkill`). */
  readonly computerUseSkill?: boolean;
  readonly browser?: boolean;
  readonly screenCodeSkill?: boolean;
  readonly screenCodeSkillPath?: string;
}

export function acpMcpContext(
  session: McpProviderSession.McpProviderSessionConfig | undefined,
  self: SelfInvocation,
  preferHttp = false,
  callLauncher?: string,
): AcpMcpContext {
  if (session === undefined) {
    return {
      servers: [],
      acpServers: [],
      processEnvironment: McpProviderSession.withThreadMcpEnvironment(
        { NTPO_THREAD_ID: undefined },
        undefined,
      ),
    };
  }
  const cua = McpProviderSession.cuaAcpMcpServers(session);
  const managedServers = [...cua, ...McpProviderSession.ntpoAcpServers(session.ntpoMcpServers)];
  return {
    servers: [
      {
        name: "ntpo",
        command: self.command,
        args: [...selfInvocationArgs(self, ["acp-mcp-bridge"])],
        env: [
          { name: "ELECTRON_RUN_AS_NODE", value: "1" },
          { name: "NTPO_ACP_MCP_ENDPOINT", value: session.endpoint },
          { name: "NTPO_ACP_MCP_AUTHORIZATION", value: session.authorizationHeader },
        ],
      },
      ...managedServers,
    ],
    acpServers: [{ type: "acp", name: "ntpo", serverId: "ntpo" }, ...managedServers],
    ...(preferHttp
      ? {
          httpServers: [
            {
              type: "http",
              name: "ntpo",
              url: session.endpoint,
              headers: [{ name: "Authorization", value: session.authorizationHeader }],
            },
            ...managedServers,
          ],
        }
      : {}),
    endpoint: session.endpoint,
    authorization: session.authorizationHeader,
    computerUse: cua.length > 0,
    computerUseKey: McpProviderSession.cuaDriverKey(session.cuaDriver),
    computerUseSkill: McpProviderSession.carriesComputerUseSkill(session),
    browser: session.browserToolsAvailable,
    screenCodeSkill: McpProviderSession.carriesScreenCodeSkill(session),
    ...(session.screenCodeSkillPath === undefined
      ? {}
      : { screenCodeSkillPath: session.screenCodeSkillPath }),
    processEnvironment: McpProviderSession.withThreadOverlayEnvironment(
      {
        NTPO_THREAD_ID: session.threadId,
        NTPO_ACP_MCP_NODE: self.command,
        NTPO_ACP_MCP_CALL: callLauncher,
        ...(self.entrypoint === undefined ? {} : { NTPO_ACP_MCP_ENTRYPOINT: self.entrypoint }),
      },
      session,
    ),
  };
}

export function acpMcpActivation(context: AcpMcpContext) {
  return {
    mcpServers: context.servers,
    acpMcpServers: context.acpServers,
    ...(context.httpServers === undefined ? {} : { httpMcpServers: context.httpServers }),
  };
}

export const acpMcpCredentialsMatch = (
  left: AcpMcpContext | undefined,
  right: AcpMcpContext,
): boolean => left?.authorization === right.authorization && left?.endpoint === right.endpoint;
