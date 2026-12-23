import { expect, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as M from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { fromToolResult } from "@ntpo/contracts/agentSurface/envelope";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as Handlers from "./handlers.ts";
import { MemoryAdministrationToolkit } from "./tools.ts";
import { exitCodeOf } from "../../../cli/agentSurfaceCommand.ts";
import * as MemoryService from "../../../memory/MemoryService.ts";
import * as MemorySyncService from "../../../memory/MemorySyncService.ts";
import * as MemorySettingsService from "../../../memory/MemorySettingsService.ts";
import * as McpHttpServer from "../../McpHttpServer.ts";
import * as McpToolAccessTestkit from "../../McpToolAccess.testkit.ts";
import * as Fixture from "../memory/handlers.testkit.ts";

const project = { environmentId: "fixture-memory-mcp", projectId: "project" };
const binding = { memorySpaceId: Fixture.space, project };
const reads = [
  ["ntpo_memory_binding_read", binding],
  ["ntpo_memory_hub_diagnostics", {}],
  ["memory_settings_get", {}],
] as const;
const decodeRefusal = Schema.decodeUnknownSync(M.OrchestratorMcpFailure);
const decodeOutput = Schema.decodeUnknownEffect(Schema.Never);

it.effect.each([
  [
    "ntpo_memory_binding_read",
    [{}, { memorySpaceId: Fixture.space }, { ...binding, memorySpaceId: "not-a-uuid" }],
  ],
  ["ntpo_memory_hub_diagnostics", [{ includeGenerationHold: false }, { extra: true }]],
  ["memory_settings_get", [{ includeModelAvailability: "yes" }, { extra: true }]],
] as const)(
  "%s refuses invalid arguments as invalid_request with a nonretryable CLI exit",
  ([name, inputs]) =>
    Effect.gen(function* () {
      for (const input of inputs) {
        const { result, body } = yield* Fixture.call(name, input);
        expect(result.isError).toBe(true);
        expect(body).toMatchObject({ _tag: "OrchestratorMcpFailure", code: "invalid_request" });
        const refusal = decodeRefusal(body);
        expect(refusal.code).toBe("invalid_request");
        expect(refusal.message).not.toContain("not-a-uuid");
        const envelope = yield* Fixture.callThroughNtpoCall(name, input);
        expect(envelope).toMatchObject({
          status: "error",
          error: { code: "invalid_request", reason: "invalid_request", retryable: false },
        });
        expect(exitCodeOf(envelope)).toBe(1);
      }
    }).pipe(Effect.provide(Fixture.layer)),
);

it.effect(
  "omitted arguments keep diagnostics and settings defaults but cannot read a binding",
  () =>
    Effect.gen(function* () {
      for (const [name] of reads) {
        const { result, body } = yield* Fixture.call(name, undefined);
        if (name === "ntpo_memory_binding_read") {
          expect(result.isError).toBe(true);
          expect(decodeRefusal(body).code).toBe("invalid_request");
        } else {
          expect(result.isError).not.toBe(true);
        }
      }
      for (const [name, input] of [
        ["memory_settings_get", { includeModelAvailability: false }],
      ] as const) {
        const result = yield* Fixture.callThroughNtpoCall(name, input);
        expect(result.status).toBe("ok");
        expect(exitCodeOf(result)).toBe(0);
      }
    }).pipe(Effect.provide(Fixture.layer)),
);

const failingReads = (code: "invalid_output" | "storage_failed") => {
  const failure = Effect.fail(new MemoryService.MemoryAccessError({ code }));
  const output = Effect.gen(function* () {
    if (code === "invalid_output") return yield* decodeOutput(null);
    return yield* failure;
  });
  const bindingService = Layer.effect(
    MemoryService.MemoryService,
    Effect.gen(function* () {
      const delegate = yield* MemoryService.MemoryService;
      return MemoryService.MemoryService.of({
        ...delegate,
        peekProjectBinding: (_input, permit) => permit.pipe(Effect.andThen(failure)),
      });
    }),
  ).pipe(Layer.provide(Fixture.core));
  return McpHttpServer.layerMemoryAdministrationToolkit.pipe(
    Layer.provide(bindingService),
    Layer.provide(
      Layer.mock(MemorySyncService.MemorySyncService)({
        hubDiagnostics: (_input, permit) => permit.pipe(Effect.andThen(failure)),
      }),
    ),
    Layer.provide(
      Layer.mock(MemorySettingsService.MemorySettingsService)({
        get: (permit) => permit.pipe(Effect.andThen(output)),
      }),
    ),
    Layer.provide(McpToolAccessTestkit.layerPermissionProfilesOff),
    Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
    Layer.provideMerge(McpToolAccessTestkit.liveThreadsLayer),
    Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );
};

it.effect.each(["invalid_output", "storage_failed"] as const)(
  "valid memory reads preserve %s from their operation and the retryable exit",
  (code) =>
    Effect.gen(function* () {
      for (const [name, input] of reads) {
        expect((yield* Fixture.call(name, input)).body).toEqual({ _tag: "MemoryRpcError", code });
        const envelope = yield* Fixture.callThroughNtpoCall(name, input);
        expect(envelope).toMatchObject({
          status: "error",
          error: { code: "internal", reason: code, retryable: true },
        });
        expect(exitCodeOf(envelope)).toBe(4);
      }
    }).pipe(Effect.provide(failingReads(code))),
);

it.effect(
  "diagnostics handler distinguishes malformed opt-ins from schema-valid empty and opted-in input",
  () =>
    Effect.gen(function* () {
      const toolkit = yield* MemoryAdministrationToolkit.pipe(
        Effect.provide(McpToolAccess.HandlersLayer.layer(Handlers.layer)),
      );
      for (const input of [
        {},
        { includeGenerationHold: true },
        { includeRetainedLocalSpaceId: true },
        { includeGenerationHold: true, includeRetainedLocalSpaceId: true },
      ] as const) {
        const results = yield* toolkit
          .handle("ntpo_memory_hub_diagnostics", input)
          .pipe(Stream.unwrap, Stream.runCollect);
        expect(results.at(-1)?.isFailure).toBe(false);
      }
      const results = yield* toolkit
        .handle("ntpo_memory_hub_diagnostics", { includeGenerationHold: false })
        .pipe(Stream.unwrap, Stream.runCollect);
      const result = results.at(-1);
      expect(result?.isFailure).toBe(true);
      expect(result?.encodedResult).toMatchObject({
        _tag: "OrchestratorMcpFailure",
        code: "invalid_request",
      });
      const envelope = fromToolResult(
        {
          isError: true,
          content: [{ type: "text", text: JSON.stringify(result?.encodedResult) }],
        },
        { effect: "read" },
      );
      expect(envelope).toMatchObject({
        status: "error",
        error: { code: "invalid_request", reason: "invalid_request", retryable: false },
      });
      expect(exitCodeOf(envelope)).toBe(1);
    }).pipe(
      Effect.provideService(McpInvocationContext.McpInvocationContext, Fixture.scope()),
      Effect.provide(Fixture.layer),
    ),
);
