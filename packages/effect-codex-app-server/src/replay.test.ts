import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import { CodexAppServerClient } from "./client.ts";
import { layerReplayWithDriver, makeReplayDriver } from "./replay.ts";

it.effect.each(["ntpo_code_"])(
  "replays %s development context against recordings without the discipline",
  (prefix) =>
    Effect.gen(function* () {
      const driver = yield* makeReplayDriver({
        provider: "codex",
        protocol: "codex.app-server",
        version: "test",
        scenario: "context-compatibility",
        entries: [
          {
            type: "expect_outbound",
            frame: {
              id: 1,
              method: "turn/start",
              params: {
                threadId: "thread-1",
                additionalContext: {
                  project: { kind: "application", value: "Keep this context" },
                  ntpo_code_runtime: { kind: "application", value: "runtime" },
                },
              },
            },
          },
          { type: "emit_inbound", frame: { id: 1, result: {} } },
        ],
      });
      const result = yield* Effect.gen(function* () {
        const client = yield* CodexAppServerClient;
        return yield* client.raw.request("turn/start", {
          threadId: "thread-1",
          additionalContext: {
            [`${prefix}development`]: { kind: "application", value: "Current discipline" },
            ntpo_code_runtime: { kind: "application", value: "runtime" },
            project: { kind: "application", value: "Keep this context" },
          },
        });
      }).pipe(Effect.provide(layerReplayWithDriver(driver)), Effect.scoped);
      assert.deepEqual(result, {});
      assert.deepEqual(yield* Ref.get(driver.state), { cursor: 2, failure: null });
    }),
);

it.effect("strips the development key when it is the only context entry", () =>
  Effect.gen(function* () {
    const driver = yield* makeReplayDriver({
      provider: "codex",
      protocol: "codex.app-server",
      version: "test",
      scenario: "context-only-discipline",
      entries: [
        { type: "expect_outbound", frame: { id: 1, method: "turn/start", params: {} } },
        { type: "emit_inbound", frame: { id: 1, result: {} } },
      ],
    });
    yield* Effect.gen(function* () {
      const client = yield* CodexAppServerClient;
      yield* client.raw.request("turn/start", {
        additionalContext: {
          ntpo_code_development: { kind: "application", value: "New" },
        },
      });
    }).pipe(Effect.provide(layerReplayWithDriver(driver)), Effect.scoped);
    assert.equal((yield* Ref.get(driver.state)).failure, null);
  }),
);

it.effect("still rejects a changed non-discipline context value", () =>
  Effect.gen(function* () {
    const driver = yield* makeReplayDriver({
      provider: "codex",
      protocol: "codex.app-server",
      version: "test",
      scenario: "context-negative",
      entries: [
        {
          type: "expect_outbound",
          frame: {
            id: 1,
            method: "turn/start",
            params: {
              additionalContext: { ntpo_code_runtime: { kind: "application", value: "Expected" } },
            },
          },
        },
      ],
    });
    yield* Effect.gen(function* () {
      const client = yield* CodexAppServerClient;
      yield* client.raw
        .request("turn/start", {
          additionalContext: { ntpo_code_runtime: { kind: "application", value: "Changed" } },
        })
        .pipe(Effect.match({ onFailure: () => true, onSuccess: () => false }));
    }).pipe(Effect.provide(layerReplayWithDriver(driver)), Effect.scoped);
    assert.equal(
      (yield* Ref.get(driver.state)).failure?._tag,
      "CodexAppServerReplayFrameMismatchError",
    );
  }),
);

const threadStartRecording = (scenario: string) =>
  makeReplayDriver({
    provider: "codex",
    protocol: "codex.app-server",
    version: "test",
    scenario,
    entries: [
      {
        type: "expect_outbound",
        frame: {
          id: 1,
          method: "thread/start",
          params: { config: { "tools.update_plan.enabled": true } },
        },
      },
      { type: "emit_inbound", frame: { id: 1, result: {} } },
    ],
  });

const startThread = (config: Record<string, unknown>) =>
  Effect.gen(function* () {
    const client = yield* CodexAppServerClient;
    return yield* client.raw.request("thread/start", { config });
  });

it.effect(
  "matches recordings made before thread MCP credential markers joined thread/start (#1004)",
  () =>
    Effect.gen(function* () {
      const driver = yield* threadStartRecording("thread-credential-markers");
      const result = yield* startThread({
        "shell_environment_policy.set.NTPO_ACP_MCP_ENDPOINT": "http://127.0.0.1:41000/mcp",
        "shell_environment_policy.set.NTPO_ACP_MCP_AUTHORIZATION": "Bearer short-lived",
        "tools.update_plan.enabled": true,
      }).pipe(Effect.provide(layerReplayWithDriver(driver)), Effect.scoped);
      assert.deepEqual(result, {});
      assert.deepEqual(yield* Ref.get(driver.state), { cursor: 2, failure: null });
    }),
);

it.effect("still refuses a thread/start whose other shell environment differs", () =>
  Effect.gen(function* () {
    const driver = yield* threadStartRecording("thread-other-environment");
    yield* startThread({
      "shell_environment_policy.set.PATH": "/changed",
      "tools.update_plan.enabled": true,
    }).pipe(Effect.provide(layerReplayWithDriver(driver)), Effect.scoped, Effect.exit);
    assert.isNotNull((yield* Ref.get(driver.state)).failure);
  }),
);
