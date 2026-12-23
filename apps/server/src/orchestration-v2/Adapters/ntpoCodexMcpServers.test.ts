import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import {
  makeCodexMcpConfigReader,
  codexStdioThreadEnvironment,
  codexNtpoServerConfig,
} from "./ntpoCodexMcpServers.ts";

const session = {
  environmentId: EnvironmentId.make("fixture"),
  threadId: ThreadId.make("fixture"),
  providerSessionId: "fixture",
  providerInstanceId: ProviderInstanceId.make("fixture"),
  endpoint: "http://localhost/mcp",
  authorizationHeader: "fixture",
  browserToolsAvailable: false,
  ntpoMcpServers: [
    { providerName: "one_ntpo", transport: "stdio", command: "one", args: [], env: {} },
    { providerName: "two_ntpo", transport: "http", url: "https://example.test", headers: {} },
  ],
} as const;

it("sets the thread id for stdio servers without changing HTTP or dotted server names", () => {
  expect(
    codexStdioThreadEnvironment(
      {
        local: { command: "node" },
        remote: { url: "https://example.test" },
        "dotted.name": { command: "node" },
      },
      ThreadId.make("thread-1"),
    ),
  ).toEqual({
    "mcp_servers.local.env.NTPO_THREAD_ID": "thread-1",
  });
});

it("passes the thread id to NTPO configured stdio servers without changing HTTP servers", () => {
  const configured = codexNtpoServerConfig(session.ntpoMcpServers, session.threadId);
  expect(configured["mcp_servers.one_ntpo"]).toEqual({
    command: "one",
    args: [],
    env: { NTPO_THREAD_ID: "fixture" },
  });
  expect(configured["mcp_servers.two_ntpo"]).toEqual({
    url: "https://example.test",
    http_headers: {},
  });
});

it.effect("keeps the user's Codex server and injects nonconflicting NTPO servers", () =>
  Effect.gen(function* () {
    const reader = makeCodexMcpConfigReader(() =>
      Effect.succeed({ config: { mcp_servers: { one_ntpo: {} } } }),
    );
    const filtered = yield* reader.filterNtpoServers(session, "/workspace");
    expect(filtered?.ntpoMcpServers?.map((server) => server.providerName)).toEqual(["two_ntpo"]);
  }),
);

it.effect("skips every NTPO server when Codex config cannot be read", () =>
  Effect.gen(function* () {
    const reader = makeCodexMcpConfigReader(() => Effect.fail("unavailable"));
    const filtered = yield* reader.filterNtpoServers(session, "/workspace");
    expect(filtered?.ntpoMcpServers).toEqual([]);
  }),
);
