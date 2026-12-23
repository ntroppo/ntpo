import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ServerSettingsError, type NtpoMcpServerLaunch } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import { ntpoMcpServersFor } from "./ntpoSessionConfig.ts";

const settingsLayer = ServerSettings.layerTest({
  mcpServers: {
    local: { enabled: true, transport: "stdio", command: "example", args: ["serve"], env: {} },
    remote: { enabled: true, transport: "http", url: "https://mcp.example.test/mcp", headers: {} },
    off: { enabled: false, transport: "stdio", command: "never", args: [], env: {} },
  },
}).pipe(
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "ntpo-mcp-session-" })),
  Layer.provideMerge(NodeServices.layer),
);

const started: NtpoMcpServerLaunch = {
  providerName: "started_ntpo",
  transport: "stdio",
  command: "started",
  args: [],
  env: {},
};

it.effect("a new credential reads enabled servers the driver supports", () =>
  Effect.gen(function* () {
    const settings = Option.some(yield* ServerSettings.ServerSettingsService);
    const codex = yield* ntpoMcpServersFor(undefined, undefined, settings, "codex");
    assert.deepEqual(
      codex.map((server) => server.providerName),
      ["local_ntpo", "remote_ntpo"],
    );
    const grok = yield* ntpoMcpServersFor(undefined, undefined, settings, "grok");
    assert.deepEqual(
      grok.map((server) => server.providerName),
      ["local_ntpo"],
    );
    assert.deepEqual(yield* ntpoMcpServersFor(undefined, undefined, settings, "opencode"), []);
  }).pipe(Effect.provide(settingsLayer)),
);

it.effect("a renewed credential keeps the list its provider process started with", () =>
  Effect.gen(function* () {
    const settings = Option.some(yield* ServerSettings.ServerSettingsService);
    const kept = yield* ntpoMcpServersFor(
      { ntpoMcpServers: [started] },
      { providerSessionId: "renewed" },
      settings,
      "codex",
    );
    assert.deepEqual(kept, [started]);
  }).pipe(Effect.provide(settingsLayer)),
);

it.effect("unreadable settings start the session without NTPO servers", () =>
  Effect.gen(function* () {
    const failing = Option.some({
      getSettings: Effect.fail(
        new ServerSettingsError({ settingsPath: "/missing/settings.json", operation: "read-file" }),
      ),
    });
    assert.deepEqual(yield* ntpoMcpServersFor(undefined, undefined, failing, "codex"), []);
  }),
);

it.effect("no settings service or unknown driver means no NTPO servers", () =>
  Effect.gen(function* () {
    assert.deepEqual(yield* ntpoMcpServersFor(undefined, undefined, Option.none(), "codex"), []);
    const settings = Option.some(yield* ServerSettings.ServerSettingsService);
    assert.deepEqual(yield* ntpoMcpServersFor(undefined, undefined, settings, undefined), []);
  }).pipe(Effect.provide(settingsLayer)),
);
