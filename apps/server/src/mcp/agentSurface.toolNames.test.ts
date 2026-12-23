import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { McpServer } from "effect/ai";

import * as Sqlite from "../persistence/Sqlite.ts";
import { catalog, dependencies } from "./agentSurface.testkit.ts";
import * as McpHttpServer from "./McpHttpServer.ts";

const registered = catalog.pipe(
  Layer.provide(dependencies),
  Layer.provideMerge(Sqlite.layerMemory),
  Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
);

describe("NTPO's MCP tool names", () => {
  it.effect(
    "contract: every tool NTPO serves keeps a function name OpenAI-compatible endpoints accept under both of NTPO's Codex server names",
    () =>
      Effect.gen(function* () {
        const server = yield* McpServer.McpServer;
        const names = ["ntpo", "ntpo-direct"].flatMap((name) =>
          server.tools.map(({ tool }) => `mcp__${name}__${tool.name}`),
        );
        expect(names.length).toBeGreaterThan(0);
        expect(names.filter((name) => !/^[a-zA-Z0-9_-]{1,64}$/.test(name))).toEqual([]);
      }).pipe(Effect.provide(registered)),
  );
});
