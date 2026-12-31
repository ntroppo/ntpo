import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { interruptedResumeOptions } from "./ClaudeInterruptedResume.ts";

it.effect.each([true, false])(
  "does not request a second native resume after failed history=%s",
  (failed) =>
    Effect.gen(function* () {
      const messages = [
        { type: "user", uuid: "u", message: { content: "hello" } },
        {
          type: "assistant",
          uuid: "a",
          message: { content: "error", model: failed ? "<synthetic>" : "claude" },
        },
      ];
      const options = yield* interruptedResumeOptions(
        { resume: "session", model: "claude", tools: [], permissionMode: "default", env: {} },
        () => Effect.succeed(JSON.stringify(messages)),
      );
      assert.equal(options.env?.CLAUDE_CODE_RESUME_INTERRUPTED_TURN, failed ? undefined : "1");
    }),
);

it.effect(
  "rewinds trailing synthetic abort and tool refusal rows on restart continuation without setting native resume env",
  () =>
    Effect.gen(function* () {
      const messages = [
        { type: "user", uuid: "u1", message: { content: "run the benchmark" } },
        { type: "assistant", uuid: "a1", message: { content: "running...", model: "claude" } },
        {
          type: "user",
          uuid: "u-refusal",
          message: {
            content: [
              {
                type: "tool_result",
                is_error: true,
                content: "The user doesn't want to proceed with this tool use.",
              },
            ],
          },
        },
        {
          type: "user",
          uuid: "u-abort",
          message: { content: "[Request interrupted by user for tool use]" },
        },
      ];
      const options = yield* interruptedResumeOptions(
        { resume: "session", model: "claude", tools: [], permissionMode: "default", env: {} },
        () => Effect.succeed(JSON.stringify(messages)),
        "restart_continuation",
      );
      assert.equal(options.resumeSessionAt, "a1");
      assert.equal(options.env?.CLAUDE_CODE_RESUME_INTERRUPTED_TURN, undefined);
      assert.equal(options.env?.CLAUDE_CODE_RESUME_REASON, undefined);
    }),
);
