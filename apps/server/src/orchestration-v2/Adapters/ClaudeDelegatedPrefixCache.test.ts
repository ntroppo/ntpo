import { expect, it } from "@effect/vitest";
import { EnvironmentId, RunAttemptId, ThreadId } from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { layerClaudeAdapterTest } from "./ClaudeAdapterTestLayer.testkit.ts";
import { CLAUDE_DEFAULT_INSTANCE_ID } from "./ClaudeAdapterV2.ts";
import { liveClaudeQueryFixture } from "./ClaudeMemoryDelivery.testkit.ts";
import { makeClaudeTestTurnInput } from "./ClaudeTestInput.testkit.ts";

it.effect.each(["subagent", null, "fork"] as const)(
  "excludes dynamic Claude preset sections only for delegated children (relationship %s)",
  (relationshipToParent) =>
    Effect.gen(function* () {
      const threadId = ThreadId.make("prefix-cache");
      const fixture = yield* liveClaudeQueryFixture(
        {
          environmentId: EnvironmentId.make("fixture"),
          threadId,
          providerSessionId: "fixture",
          providerInstanceId: CLAUDE_DEFAULT_INSTANCE_ID,
          endpoint: "http://127.0.0.1:43123/mcp",
          authorizationHeader: "Bearer fixture",
          browserToolsAvailable: false,
          grantedScopes: [],
        },
        "native",
      );
      const turn = makeClaudeTestTurnInput({
        threadId,
        providerThread: fixture.providerThread,
        now: yield* DateTime.now,
        attemptId: RunAttemptId.make("attempt"),
        text: "work",
        attachments: [],
      });
      const parentThreadId = relationshipToParent === null ? null : ThreadId.make("parent");
      yield* fixture.runtime.startTurn({
        ...turn,
        appThread: {
          ...turn.appThread,
          lineage: {
            parentThreadId,
            relationshipToParent,
            rootThreadId: parentThreadId ?? threadId,
          },
        },
      });
      const preset = fixture.opened[0]?.systemPrompt;
      expect(preset).toMatchObject({ type: "preset", preset: "claude_code" });
      if (relationshipToParent === "subagent") {
        expect(preset).toHaveProperty("excludeDynamicSections", true);
      } else {
        expect(preset).not.toHaveProperty("excludeDynamicSections");
      }
    }).pipe(Effect.provide(layerClaudeAdapterTest), Effect.scoped),
);
