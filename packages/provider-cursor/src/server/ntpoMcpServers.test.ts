import { expect, it } from "vite-plus/test";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import { cursorMcpServers } from "./agentOptions.ts";

it("includes NTPO global stdio and HTTP servers in the Cursor send map", () => {
  const servers = cursorMcpServers({
    environmentId: EnvironmentId.make("fixture"),
    threadId: ThreadId.make("fixture"),
    providerSessionId: "fixture",
    providerInstanceId: ProviderInstanceId.make("cursor"),
    endpoint: "http://localhost/mcp",
    authorizationHeader: "fixture",
    browserToolsAvailable: false,
    ntpoMcpServers: [
      {
        providerName: "local_ntpo",
        transport: "stdio",
        command: "tool",
        args: ["run"],
        env: { KEY: "value" },
      },
      {
        providerName: "remote_ntpo",
        transport: "http",
        url: "https://example.test",
        headers: { Authorization: "fixture" },
      },
    ],
  });
  expect(servers?.local_ntpo).toEqual({
    type: "stdio",
    command: "tool",
    args: ["run"],
    env: { KEY: "value" },
  });
  expect(servers?.remote_ntpo).toEqual({
    type: "http",
    url: "https://example.test",
    headers: { Authorization: "fixture" },
  });
});
