import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import * as Effect from "effect/Effect";

import { serveCatalogOverHttp } from "../../agentSurface.testkit.ts";
import type { McpInvocationScope } from "../../McpInvocationContext.ts";
import { layerTestLoopback } from "@ntpo/shared/testing/loopbackHttpServer";

const thread: McpInvocationScope = {
  environmentId: EnvironmentId.make("environment"),
  capabilities: new Set(["orchestration", "worktree", "pull-requests", "preview"] as const),
  issuedAt: 0,
  requestNamespace: "provider:thread",
  thread: {
    threadId: ThreadId.make("thread"),
    providerSessionId: "provider:thread",
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
};
const serve = serveCatalogOverHttp({ thread });
const textOf = (result: { readonly content: ReadonlyArray<unknown> }) =>
  JSON.stringify(result.content);

it.effect("ntpo_describe takes name, tool, and resource with verb as its path", () =>
  Effect.gen(function* () {
    const http = yield* serve;
    const described = (args: object) =>
      http
        .callTool("thread", "ntpo_describe", args)
        .pipe(Effect.map((result) => result.structuredContent));
    const byPath = yield* described({ path: "thread.read" });
    expect(byPath).toMatchObject({ depth: "path", entry: { path: "thread.read" } });
    for (const args of [
      { name: "thread.read" },
      { name: "ntpo_thread_read" },
      { tool: "thread.read" },
      { resource: "thread", verb: "read" },
      // Two fields naming the same target, by different spellings, agree.
      { path: "thread.read", name: "ntpo_thread_read" },
    ])
      expect(yield* described(args), JSON.stringify(args)).toEqual(byPath);
    expect(yield* described({ resource: "thread" })).toEqual(yield* described({ path: "thread" }));
  }).pipe(Effect.scoped, Effect.provide(layerTestLoopback)),
);

it.effect("ntpo_call takes MCP's {name, arguments}, tool, input, and resource with verb", () =>
  Effect.gen(function* () {
    const http = yield* serve;
    const call = (args: object) =>
      http.callTool("thread", "ntpo_call", args).pipe(Effect.map(textOf));
    // A refusal, a missing path and a recursive call: each alias must meet the same answer.
    for (const [path, args] of [
      ["thread.read", { ntpo_probe: 1 }],
      ["nope.missing", {}],
      ["surface.call", {}],
    ] as const) {
      const canonical = yield* call({ path, args });
      const [resource, verb] = path.split(".");
      for (const aliased of [
        { name: path, arguments: args },
        { tool: path, input: args },
        { path, input: args },
        { resource, verb, args },
      ])
        expect(yield* call(aliased), JSON.stringify(aliased)).toEqual(canonical);
    }
  }).pipe(Effect.scoped, Effect.provide(layerTestLoopback)),
);

it.effect("ntpo_call through an alias meets the direct call's refusal", () =>
  Effect.gen(function* () {
    const http = yield* serve;
    const direct = textOf(yield* http.callTool("thread", "ntpo_thread_read", { ntpo_probe: 1 }));
    expect(direct).toContain("does not take ntpo_probe");
    const aliased = textOf(
      yield* http.callTool("thread", "ntpo_call", {
        name: "ntpo_thread_read",
        arguments: { ntpo_probe: 1 },
      }),
    );
    expect(aliased).toContain("does not take ntpo_probe");
  }).pipe(Effect.scoped, Effect.provide(layerTestLoopback)),
);

it.effect("refuses two fields that name different targets, naming both, and unknown fields", () =>
  Effect.gen(function* () {
    const http = yield* serve;
    const refusal = (tool: string, args: object) =>
      http.callTool("thread", tool, args).pipe(Effect.map(textOf));
    for (const [tool, args, a, b] of [
      ["ntpo_call", { path: "thread.read", name: "thread.send" }, "path", "name"],
      ["ntpo_call", { name: "thread.read", resource: "thread", verb: "send" }, "name", "resource"],
      [
        "ntpo_call",
        { path: "thread.read", args: { threadId: "a" }, input: { threadId: "b" } },
        "args",
        "input",
      ],
      ["ntpo_describe", { name: "thread.read", tool: "thread.send" }, "name", "tool"],
      // A string and a non-string never name the same target, whatever they print as.
      ["ntpo_call", { path: "null", name: null }, "path", "name"],
      ["ntpo_call", { path: "42", name: 42 }, "path", "name"],
      ["ntpo_call", { path: "{}", tool: {} }, "path", "tool"],
    ] as const) {
      const text = yield* refusal(tool, args);
      expect(text, JSON.stringify(args)).toContain("invalid_request");
      expect(text).toContain(`got both ${a} and ${b}`);
    }
    expect(yield* refusal("ntpo_call", { name: "thread.read", bogus: 1 })).toContain(
      "does not take bogus",
    );
    expect(yield* refusal("ntpo_describe", { verb: "read" })).toContain("does not take verb");
    expect(yield* refusal("ntpo_describe", { resource: "thread", verb: 42 })).toContain(
      "does not take resource, verb",
    );
    // The same args object written in another key order is one value, not a conflict.
    expect(
      yield* refusal("ntpo_call", {
        path: "thread.read",
        args: { ntpo_probe: 1, threadId: "a" },
        arguments: { threadId: "a", ntpo_probe: 1 },
      }),
    ).toContain("does not take ntpo_probe");
  }).pipe(Effect.scoped, Effect.provide(layerTestLoopback)),
);
