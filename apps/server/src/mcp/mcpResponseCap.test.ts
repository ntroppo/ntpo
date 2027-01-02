import { describe, expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderDriverKind, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { McpSchema } from "effect/ai";

import { fixture, terminalFixture } from "./agentWorkspaceTerminal.testkit.ts";
import { McpInvocationContext, type McpInvocationScope } from "./McpInvocationContext.ts";
import {
  cappedResponseRegistration,
  capToolResult,
  MCP_COMPACT_RESPONSE_MAX_BYTES,
  MCP_RESPONSE_MAX_BYTES,
  responseCapForDriver,
  responseTruncation,
} from "./mcpResponseCap.ts";
import { responseHandles } from "./mcpResponseHandleStore.ts";
import { dispatchEnvelope } from "./toolkits/agentSurface/dispatchEnvelope.ts";

const bytes = (text: string) => Buffer.byteLength(text, "utf8");
const jsonResult = (value: Record<string, unknown>) =>
  new McpSchema.CallToolResult({
    content: [{ type: "text", text: JSON.stringify(value) }],
    structuredContent: value,
  });

describe("capToolResult", () => {
  it("returns a result that fits unchanged", () => {
    const result = jsonResult({ threads: [{ id: "a" }], nextCursor: "c1" });
    expect(capToolResult(result, MCP_RESPONSE_MAX_BYTES)).toBe(result);
  });

  it("cuts an oversized listing to a compact envelope with a short preview", () => {
    const value = {
      decisions: Array.from({ length: 2_000 }, (_, index) => ({ id: `decision-${index}` })),
      nextCursor: "page-2",
      total: 2_000,
    };
    const original = JSON.stringify(value);
    const capped = capToolResult(jsonResult(value), MCP_RESPONSE_MAX_BYTES);

    const text = capped.content[0]?.type === "text" ? capped.content[0].text : "";
    expect(bytes(text)).toBeLessThanOrEqual(5_120);
    expect(capped.isError).toBe(true);
    const envelope = JSON.parse(text);
    expect(envelope).toEqual({
      truncated: true,
      sizeBytes: bytes(original),
      maxBytes: MCP_RESPONSE_MAX_BYTES,
      hint: expect.any(String),
      preview: expect.any(String),
    });
    expect(envelope.hint).toContain("The call completed");
    expect(original.startsWith(envelope.preview)).toBe(true);
    expect(bytes(envelope.preview)).toBeGreaterThan(2_048);
    expect(bytes(envelope.preview)).toBeLessThanOrEqual(4_096);
    expect(capped.structuredContent).toEqual(envelope);
  });

  it("never splits a character or overflows when the preview needs escaping", () => {
    const text = 'line "quoted"\n\u{1f30d}\u0001'.repeat(4_000);
    const capped = capToolResult(
      new McpSchema.CallToolResult({ content: [{ type: "text", text }] }),
      8_192,
    );
    const encoded = capped.content[0]?.type === "text" ? capped.content[0].text : "";
    expect(bytes(encoded)).toBeLessThanOrEqual(8_192);
    const preview: string = JSON.parse(encoded).preview;
    expect(text.startsWith(preview)).toBe(true);
    expect(preview).not.toMatch(/[\uD800-\uDBFF]$/);
    expect(capped.structuredContent).toMatchObject({ truncated: true });
  });

  it.each([MCP_RESPONSE_MAX_BYTES, MCP_COMPACT_RESPONSE_MAX_BYTES])(
    "keeps the complete payload behind a bounded preview at %i bytes",
    (cap) => {
      const scope: McpInvocationScope = {
        environmentId: EnvironmentId.make("environment-cap"),
        requestNamespace: "provider-session",
        capabilities: new Set(["orchestration"]),
        issuedAt: 1,
        client: undefined,
        thread: {
          threadId: ThreadId.make("thread-cap"),
          providerSessionId: "provider-session",
          providerInstanceId: ProviderInstanceId.make("provider"),
        },
      };
      const text = '🌍"\n'.repeat(10_000) + "end";
      const tool = capToolResult(
        new McpSchema.CallToolResult({
          content: [{ type: "text", text }],
          structuredContent: { short: true },
        }),
        cap,
        scope,
      );
      const cut = tool.structuredContent as { resultHandle: string };
      expect(bytes(JSON.stringify(tool))).toBeLessThanOrEqual(cap);
      expect(cut).toMatchObject({
        summary: { type: "text", lines: 10_001, sizeBytes: bytes(text) },
        hint: expect.stringMatching(/ntpo_call.*result.read.*result.grep/),
      });
      expect(responseHandles.get(scope, cut.resultHandle)?.toString()).toBe(text);
      const original = [{ text, nextCursor: "hidden" }];
      const error = responseTruncation(original, cap, scope);
      expect(error?.details.summary).toMatchObject({ type: "array", count: 1 });
      expect(bytes(JSON.stringify({ status: "error", error }))).toBeLessThanOrEqual(cap);
      expect(responseHandles.get(scope, String(error?.details.resultHandle))?.toString()).toBe(
        JSON.stringify(original),
      );
    },
  );

  it("keeps image blocks whole and counts only text against the cap", () => {
    const image = { type: "image" as const, data: new Uint8Array(200_000), mimeType: "image/png" };
    const small = new McpSchema.CallToolResult({
      content: [{ type: "text", text: "screenshot taken" }, image],
    });
    expect(capToolResult(small, MCP_RESPONSE_MAX_BYTES)).toBe(small);

    const large = new McpSchema.CallToolResult({
      content: [{ type: "text", text: "x".repeat(100_000) }, image],
    });
    const capped = capToolResult(large, MCP_RESPONSE_MAX_BYTES);
    expect(capped.content).toHaveLength(2);
    expect(capped.content[1]).toEqual(image);
  });

  it.each([MCP_RESPONSE_MAX_BYTES, MCP_COMPACT_RESPONSE_MAX_BYTES])(
    "gives no forward paging position from a result cut at %i bytes",
    (maxBytes) => {
      const capped = capToolResult(
        jsonResult({
          nextCursor: "page-2",
          nextOffset: 50,
          nextPosition: 42,
          items: Array.from({ length: 4_000 }, (_, id) => ({ id, nextTextOffset: 4_000 })),
        }),
        maxBytes,
      );
      const text = capped.content[0]?.type === "text" ? capped.content[0].text : "";
      expect(text).not.toMatch(/nextCursor|nextOffset|nextPosition|nextTextOffset/);
      expect(JSON.parse(text).preview).toContain('{"items":[{"id":0}');
    },
  );

  it.effect.each([
    [undefined, MCP_RESPONSE_MAX_BYTES],
    [ProviderDriverKind.make("antigravity"), MCP_COMPACT_RESPONSE_MAX_BYTES],
  ] as const)(
    "ntpo_call reports a cut read as a final error within the cap (%s)",
    ([driver, cap]) =>
      Effect.gen(function* () {
        const value = {
          nextCursor: "page-2",
          rows: Array.from({ length: 4_000 }, (_, id) => ({ id, text: '"quoted"\n' })),
        };
        const registration = cappedResponseRegistration({
          tool: new McpSchema.Tool({
            name: "ntpo_thread_list",
            inputSchema: { type: "object" },
            annotations: { readOnlyHint: true },
          }),
          handle: (_payload: unknown) => Effect.succeed(jsonResult(value)),
        });
        const answer = yield* dispatchEnvelope(
          {
            served: () => ({ inputSchema: { type: "object" } }),
            call: (_name, args) =>
              registration.handle(args).pipe(
                Effect.provideService(McpInvocationContext, {
                  environmentId: EnvironmentId.make("environment-cap"),
                  requestNamespace: "provider-session",
                  capabilities: new Set(["orchestration"] as const),
                  issuedAt: 1,
                  client: undefined,
                  thread: {
                    threadId: ThreadId.make("thread-cap"),
                    providerSessionId: "provider-session",
                    providerInstanceId: ProviderInstanceId.make("provider"),
                    providerDriver: driver,
                  },
                }),
              ),
          },
          "ntpo_thread_list",
          {},
          "read",
        ).pipe(
          Effect.provideService(
            McpSchema.McpServerClient,
            {} as McpSchema.McpServerClient["Service"],
          ),
        );
        expect(answer).toMatchObject({
          status: "error",
          error: {
            code: "resource_exhausted",
            reason: "response_truncated",
            retryable: false,
            details: { truncated: true, sizeBytes: bytes(JSON.stringify(value)), maxBytes: cap },
          },
        });
        const encoded = JSON.stringify(answer);
        expect(bytes(encoded)).toBeLessThanOrEqual(6_144);
        expect(encoded).not.toMatch(/nextCursor|nextOffset/);
      }),
  );

  it.effect(
    "leaves self-budgeted ntpo_thread_read unwrapped so pagination and acknowledgement stay intact",
    () =>
      Effect.gen(function* () {
        const oversized = jsonResult({
          items: [{ text: "x".repeat(12_000), nextTextOffset: 12_000 }],
          result: { summary: "s".repeat(4_000) },
          nextPosition: 7,
          earlierPosition: 1,
          hasMore: true,
        });
        const registration = {
          tool: new McpSchema.Tool({
            name: "ntpo_thread_read",
            inputSchema: { type: "object" },
            annotations: { readOnlyHint: true },
          }),
          handle: (_payload: unknown) => Effect.succeed(oversized),
        };
        const wrapped = cappedResponseRegistration(registration);
        expect(wrapped).toBe(registration);
        const actual = yield* wrapped.handle({});
        expect(actual).toBe(oversized);
      }),
  );
});

it.effect.each([
  ["plain", undefined, "x"],
  ["plain", ProviderDriverKind.make("antigravity"), "x"],
  ["colored", undefined, "\u001b[1m\u001b[0m\r\n"],
  ["colored", ProviderDriverKind.make("antigravity"), "\u001b[1m\u001b[0m\r\n"],
] as const)("pages %s terminal output under the response cap of driver %s", ([, driver, unit]) =>
  Effect.gen(function* () {
    const f = yield* terminalFixture({ historyLineLimit: 100_000, historyByteLimit: 200_000 });
    yield* f.terminal.open(f.scope);
    const process = f.pty.processes[0]!;
    process.onKill = () => process.emitExit({ exitCode: 0, signal: null });
    const output = unit.repeat(Math.ceil(70_000 / unit.length));
    const received = yield* Deferred.make<void>();
    const stop = yield* f.manager.subscribe((event) =>
      event.type === "output" ? Deferred.succeed(received, undefined) : Effect.void,
    );
    process.emitData(output);
    yield* Deferred.await(received);
    stop();
    // Lets the debounced history write finish; teardown waits for it.
    yield* TestClock.adjust("1 second");
    const scope: McpInvocationScope = {
      ...f.scope,
      client: undefined,
      thread: {
        threadId: f.threadId,
        providerSessionId: "fixture-session",
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerDriver: driver,
      },
    };
    const listed = (yield* f.terminal.list(scope)).terminals[0]!;
    const readAll = Effect.fn("mcpResponseCap.readAll")(function* (maxBytes?: number) {
      let data = "";
      let cursor: string | undefined;
      for (;;) {
        const page = yield* f.terminal.read(scope, {
          handle: listed.handle,
          ...(cursor === undefined ? {} : { cursor }),
          ...(maxBytes === undefined ? {} : { maxBytes }),
        });
        expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(
          responseCapForDriver(driver),
        );
        data += page.data;
        if (page.eof) return data;
        cursor = page.nextCursor;
      }
    });
    expect((yield* readAll()) === output).toBe(true);
    expect((yield* readAll(32_768)) === output).toBe(true);
  }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

it.effect.each([
  [undefined, 8192, 30_720],
  [ProviderDriverKind.make("antigravity"), 6144, 6144],
] as const)(
  "pages workspace text under the response cap of driver %s",
  ([driver, defaultSize, maxSize]) =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const scope: McpInvocationScope = {
        ...f.scope,
        client: undefined,
        thread: {
          threadId: ThreadId.make("fixture-thread"),
          providerSessionId: "fixture-session",
          providerInstanceId: ProviderInstanceId.make("codex"),
          providerDriver: driver,
        },
      };
      const path = "page.txt";
      yield* f.fs.writeFileString(`${f.root}/${path}`, "x".repeat(40_000));
      expect((yield* f.service.read(scope, { path })).nextOffset).toBe(defaultSize);
      expect((yield* f.service.read(scope, { path, maxBytes: 32_768 })).nextOffset).toBe(maxSize);
      expect((yield* f.service.read(scope, { path, maxBytes: 16 })).nextOffset).toBe(16);
      const contents = '"\n🌍'.repeat(4800);
      yield* f.fs.writeFileString(`${f.root}/${path}`, contents);
      let read = "";
      for (let offset = 0; offset < bytes(contents);) {
        const page = yield* f.service.read(scope, { path, offset, maxBytes: 32_768 });
        expect(bytes(JSON.stringify({ status: "ok", value: page }))).toBeLessThanOrEqual(
          responseCapForDriver(driver),
        );
        read += page.contents;
        expect(page.nextOffset).toBeGreaterThan(offset);
        offset = page.nextOffset;
      }
      expect(read === contents).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);
