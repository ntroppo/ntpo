import { assert, expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  OrchestratorMcpFailure,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";

import * as CheckpointDiffQuery from "../checkpointing/CheckpointDiffQuery.ts";
import { SkipMcpResponseCap } from "./mcpResponseCap.ts";
import { HandlersLayer } from "./McpToolAccess.ts";
import { layer as handlers } from "./toolkits/threadDiff/handlers.ts";
import { ThreadDiffToolkit } from "./toolkits/threadDiff/tools.ts";
import { McpInvocationContext, type McpInvocationScope } from "./McpInvocationContext.ts";
import * as OrchestratorMcpService from "./OrchestratorMcpService.ts";
import * as ThreadDiffMcpService from "./ThreadDiffMcpService.ts";

const scope: McpInvocationScope = {
  environmentId: EnvironmentId.make("environment"),
  requestNamespace: "client:session",
  thread: undefined,
  client: { sessionId: "session", label: "Agent", access: "full-access" },
  capabilities: new Set(["orchestration"]),
  issuedAt: 0,
};
const hidden = ThreadId.make("thread:hidden");
const shown = ThreadId.make("thread:shown");

const setup = Effect.fn("ThreadDiffTest.setup")(function* (text: string) {
  const queried = yield* Ref.make(0);
  const content = yield* Ref.make(text);
  const diff = (threadId: ThreadId, toTurnCount: number) =>
    Ref.update(queried, (count) => count + 1).pipe(
      Effect.andThen(Ref.get(content)),
      Effect.map((text) => ({ threadId, fromTurnCount: 0, toTurnCount, diff: text })),
    );
  const service = yield* ThreadDiffMcpService.ThreadDiffMcpService.pipe(
    Effect.provide(
      ThreadDiffMcpService.layer.pipe(
        Layer.provide(
          Layer.mock(OrchestratorMcpService.OrchestratorMcpService)({
            assertReadableThread: (_scope, threadId) =>
              threadId === hidden
                ? Effect.fail(
                    new OrchestratorMcpFailure({ code: "thread_not_found", message: "hidden" }),
                  )
                : Effect.void,
          }),
        ),
        Layer.provide(
          Layer.mock(CheckpointDiffQuery.CheckpointDiffQuery)({
            getTurnDiff: (input) => diff(input.threadId, input.toTurnCount),
            getFullThreadDiff: (input) => diff(input.threadId, input.toTurnCount),
          }),
        ),
      ),
    ),
  );

  return { queried, content, service };
});

it.effect(
  "checks the caller may read the thread before any diff, and cuts a long diff so its JSON fits the budget",
  () =>
    Effect.gen(function* () {
      const { queried, content, service } = yield* setup("\t".repeat(300 * 1024));
      // An empty range still checks the thread first.
      for (const read of [
        service.turnDiff(scope, { threadId: hidden, fromTurnCount: 0, toTurnCount: 0 }),
        service.fullDiff(scope, { threadId: hidden, toTurnCount: 0 }),
      ])
        expect(yield* read.pipe(Effect.flip)).toMatchObject({ code: "thread_not_found" });
      expect(
        yield* service
          .turnDiff(scope, { threadId: shown, fromTurnCount: 3, toTurnCount: 2 })
          .pipe(Effect.flip),
      ).toMatchObject({ code: "invalid_request" });
      expect(yield* Ref.get(queried)).toBe(0);

      const read = yield* service.fullDiff(scope, { threadId: shown, toTurnCount: 4 });
      expect(read.truncated).toBe(true);
      expect(Buffer.byteLength(JSON.stringify(read), "utf8")).toBeLessThanOrEqual(256 * 1024);
      expect(read.diff.length).toBeGreaterThan(100 * 1024);
      // A diff that exactly fills the budget is returned whole, still within it.
      const rest = Buffer.byteLength(JSON.stringify({ ...read, diff: "", truncated: true }));
      yield* Ref.set(content, "+".repeat(256 * 1024 - rest));
      const whole = yield* service.turnDiff(scope, {
        threadId: shown,
        fromTurnCount: 0,
        toTurnCount: 4,
      });
      expect(Buffer.byteLength(JSON.stringify(whole), "utf8")).toBeLessThanOrEqual(256 * 1024);
    }).pipe(Effect.provideService(SkipMcpResponseCap, true)),
);

const range = { threadId: shown, fromTurnCount: 0, toTurnCount: 3 };
const methods = ["turnDiff", "fullDiff"] as const;
it.effect.each(methods)(`%s summarizes files, then reads one patch in UTF-8 pages`, (method) =>
  Effect.gen(function* () {
    const first =
      "diff --git a/one file b/one file\n--- a/one file\t\n+++ b/one file\t\n@@ -1 +1,2 @@\n--- removed\n+++ added\n+more\n";
    const second =
      'diff --git "a/\\303\\251" "b/\\303\\251"\n--- "a/\\303\\251"\n+++ "b/\\303\\251"\n@@ -1 +1 @@\n-a\n+🙂z\n';
    const rename =
      "diff --git a/old b/name b/new name\nsimilarity index 100%\nrename from old b/name\nrename to new name\n";
    const { service } = yield* setup(first + second + rename);
    const toolkit = yield* ThreadDiffToolkit.pipe(Effect.provide(HandlersLayer.layer(handlers)));
    const name = method === "turnDiff" ? "ntpo_thread_turn_diff" : "ntpo_thread_diff";
    const read = (args: Parameters<typeof service.fullDiff>[1]) =>
      toolkit
        .handle(name, { ...args, ...(method === "turnDiff" ? { fromTurnCount: 0 } : {}) })
        .pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.provideService(ThreadDiffMcpService.ThreadDiffMcpService, service),
          Effect.provideService(McpInvocationContext, scope),
          Effect.map((items) => {
            const { result, encodedResult } = items.at(-1)!;
            expect(encodedResult).toEqual(result);
            assert("diff" in result);
            return result;
          }),
        );
    const base = { threadId: shown, toTurnCount: 3 };
    const summary = yield* read({ ...base, summaryOnly: true });
    expect(summary).toMatchObject({
      diff: "",
      truncated: false,
      files: [
        { path: "one file", additions: 2, deletions: 1, bytes: Buffer.byteLength(first) },
        { path: "é", additions: 1, deletions: 1, bytes: Buffer.byteLength(second) },
        { path: "new name", additions: 0, deletions: 0, bytes: Buffer.byteLength(rename) },
      ],
    });
    const moved = yield* read({ ...base, path: "old b/name" });
    expect(moved.diff).toBe(rename);
    const page = yield* read({
      ...base,
      path: "é",
      maxBytes: Buffer.byteLength(second) - 3,
    });
    expect(page.diff).toBe(second.slice(0, -4));
    expect(page.totalBytes).toBe(Buffer.byteLength(second));
    expect(page.nextOffset).toBe(Buffer.byteLength(page.diff));
    const rest = yield* read({ ...base, path: "é", offset: page.nextOffset! });
    expect(rest.diff).toBe("🙂z\n");
    expect(rest.truncated).toBe(false);
    expect(rest.nextOffset).toBeUndefined();
    const absent = yield* read({ ...base, path: "gone" });
    expect(absent).toMatchObject({ diff: "", totalBytes: 0, truncated: false });
    const small = yield* service[method](scope, {
      ...range,
      path: "é",
      offset: page.nextOffset!,
      maxBytes: 1,
    }).pipe(Effect.flip);
    expect(small.code).toBe("invalid_request");
  }),
);
it.effect.each(methods)(
  `%s fits escaped text and large summaries inside both driver envelopes`,
  (method) =>
    Effect.gen(function* () {
      const text = '\n"'.repeat(50000);
      const { service, content } = yield* setup(text);
      for (const [driver, cap] of [
        ["antigravity", 8192],
        ["codex", 32768],
      ] as const) {
        const caller = {
          ...scope,
          client: undefined,
          thread: {
            threadId: shown,
            providerSessionId: "session",
            providerInstanceId: ProviderInstanceId.make(driver),
            providerDriver: ProviderDriverKind.make(driver),
          },
        };
        yield* Ref.set(content, text);
        const page = yield* service[method](caller, { ...range, maxBytes: 500000 });
        expect(
          Buffer.byteLength(JSON.stringify({ status: "ok", value: page })),
        ).toBeLessThanOrEqual(cap);
        expect(page.diff.length).toBeGreaterThan(cap / 3);
        expect(page.nextOffset).toBe(page.diff.length);
        yield* Ref.set(
          content,
          Array.from({ length: 800 }, (_, i) => `diff --git a/${i} b/${i}\n`).join(""),
        );
        const summary = yield* service[method](caller, { ...range, summaryOnly: true });
        expect(
          Buffer.byteLength(JSON.stringify({ status: "ok", value: summary })),
        ).toBeLessThanOrEqual(cap);
        expect(summary.truncated).toBe(true);
        expect(summary.files?.[0]?.path).toBe("0");
        const next = yield* service[method](caller, {
          ...range,
          summaryOnly: true,
          offset: summary.nextOffset!,
        });
        expect(next.files?.[0]?.path).toBe(String(summary.files?.length));
      }
    }),
);
