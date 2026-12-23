import { assert, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";

import {
  NTPO_MCP_BEARER_ENV,
  NTPO_MCP_URL_ENV,
  NTPO_SCREEN_CODE_SKILL_ENV,
} from "./mcpExtensionSource.ts";
import { buildPiRpcLaunch } from "./mcpInjection.ts";

it("Pi's extension gets NTPO MCP credentials while a detached screen guide stays off", () => {
  const session = {
    environmentId: EnvironmentId.make("pi-screen-mcp"),
    threadId: ThreadId.make("pi-screen-mcp"),
    providerSessionId: "pi-screen-mcp",
    providerInstanceId: ProviderInstanceId.make("pi"),
    endpoint: "http://127.0.0.1:43123/mcp",
    authorizationHeader: "Bearer pi-screen",
    browserToolsAvailable: true,
  };
  const launch = buildPiRpcLaunch({
    launchArgs: [],
    environment: {},
    mcpSession: session,
    extensionPath: "/tmp/pi-ntpo-mcp-extension.ts",
  });
  assert.equal(launch.env[NTPO_MCP_URL_ENV], session.endpoint);
  assert.equal(launch.env[NTPO_MCP_BEARER_ENV], "pi-screen");
  assert.equal(launch.env[NTPO_SCREEN_CODE_SKILL_ENV], "off");
});
