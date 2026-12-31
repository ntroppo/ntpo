import { expect, it } from "@effect/vitest";
import { ChatAttachmentId, RunAttemptId } from "@ntpo/contracts";
import * as MemoryContext from "@ntpo/provider-core/server/memoryContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import { makeCodexTestTurnInput } from "./Adapters/CodexAdapterV2.testkit.ts";
import { wp4Memory } from "./Adapters/CodexQueuedMemory.testkit.ts";
import { providerSkillBytes, providerTurnContextReceipt } from "./ProviderTurnContextReceipt.ts";
import { withTurnContextReceipt } from "./ProviderTurnMetrics.ts";
import { makeLocalCommandHarness } from "./ProviderTurnStartService.localCommand.testkit.ts";

it.effect("counts UTF-8 sources once, including the inline handoff and generated skills", () =>
  Effect.gen(function* () {
    const handoff = "이전🙂";
    const skill = '<ntpo_skill name="a">\n읽기\n</ntpo_skill>\n\n';
    const prompt = "안녕!";
    const expanded = skill + prompt;
    const skillBytes = providerSkillBytes(expanded, prompt);
    const receipt = yield* providerTurnContextReceipt(
      {
        message: { text: handoff + expanded, attachments: [] },
        inlineContextLength: handoff.length,
        appContext: [
          { key: "first", text: "앱" },
          { key: "second", text: "!" },
        ],
      },
      "/attachments",
      { memoryBytes: 5, skillBytes },
    );
    const total = 7 + 10 + 4 + 5 + Buffer.byteLength(skill);
    expect(receipt).toEqual({
      promptBytes: 7,
      memoryBytes: 5,
      skillBytes: Buffer.byteLength(skill),
      handoffBytes: 10,
      appContextBytes: 4,
      attachmentTextBytes: 0,
      totalInjectedBytes: total,
      estimatedTokens: Math.ceil(total / 4),
    });
    expect(providerSkillBytes(expanded, expanded)).toBe(0);
  }),
);

it.effect("counts a resume without new context as zero bytes and zero tokens", () =>
  Effect.gen(function* () {
    const receipt = yield* providerTurnContextReceipt({}, "/attachments");
    expect(receipt.totalInjectedBytes).toBe(0);
    expect(receipt.estimatedTokens).toBe(0);
  }),
);

it.effect("charges attachment prompt text without charging file contents", () =>
  Effect.gen(function* () {
    const receipt = yield* providerTurnContextReceipt(
      {
        message: {
          text: "a",
          attachments: [
            {
              type: "file",
              name: "글.txt",
              id: ChatAttachmentId.make("fixture"),
              mimeType: "text/plain",
              sizeBytes: 8000,
            },
          ],
        },
      },
      "/attachments",
    );
    const bytes = Buffer.byteLength(
      '\n\n[Attached file "글.txt" is saved at: /attachments/fixture.txt]',
    );
    expect(receipt.attachmentTextBytes).toBe(bytes);
    expect(receipt.totalInjectedBytes).toBe(1 + bytes);
  }),
);

it.effect.each([true, false])(
  "logs only sizes after native history injection and memory admission (%s)",
  (allowed) =>
    Effect.gen(function* () {
      const harness = makeLocalCommandHarness({ text: "private", failReadsAfterRunning: true });
      yield* harness.start;
      const { session, providerThread, appThread } = harness.startRootRun.mock.calls[0]![0];
      const turn = makeCodexTestTurnInput({
        threadId: appThread.id,
        providerThread,
        now: yield* DateTime.now,
        attemptId: RunAttemptId.make("attempt"),
        text: "private",
      });
      const snapshot = wp4Memory();
      const measured = withTurnContextReceipt(
        {
          ...session,
          injectHistory: () => Effect.succeed(true),
          startTurn: (input) =>
            MemoryContext.admitSnapshot(input, providerThread.driver).pipe(Effect.asVoid),
        },
        "/attachments",
        "private",
        "private",
      );
      const logs: unknown[] = [];
      const logger = Logger.make(({ message }) => logs.push(message));
      yield* measured.injectHistory!({ context: "기록", messages: [], providerThread });
      yield* measured
        .startTurn({
          ...turn,
          refreshMemoryContext: () => Effect.succeed(snapshot),
          canDeliverMemory: () => Effect.succeed(allowed),
        })
        .pipe(Effect.provide(Logger.layer([logger])));
      const memoryBytes = allowed ? Buffer.byteLength(snapshot.renderedText) : 0;
      expect(logs).toEqual([
        [
          "orchestration-v2.turn-context-receipt",
          {
            promptBytes: 7,
            memoryBytes,
            skillBytes: 0,
            handoffBytes: 6,
            appContextBytes: 0,
            attachmentTextBytes: 0,
            totalInjectedBytes: 13 + memoryBytes,
            estimatedTokens: Math.ceil((13 + memoryBytes) / 4),
          },
        ],
      ]);
    }),
);
