import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import {
  AuthSessionId,
  AuthOrchestrationReadScope,
  AuthOrchestrationOperateScope,
  ProviderInstanceId,
  type ModelSelection,
} from "@ntpo/contracts";
import type { ProviderInstance } from "@ntpo/provider-core/server/driver";
import { ProviderInstanceRegistry } from "../provider/ProviderInstanceRegistry.ts";
import { TextGeneration } from "../textGeneration/TextGeneration.ts";
import { SocketSession } from "../auth/SessionSocketLifetime.ts";
import { assert, it } from "@effect/vitest";
import { StudyInterviewRequest, type SelectProviderOptionDescriptor } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { makeStudyInterview, interviewEffortOption } from "./ResearchInterview.ts";

const reasoning: SelectProviderOptionDescriptor = {
  type: "select",
  id: "reasoningEffort",
  label: "Effort",
  options: ["low", "high", "ultrathink"].map((id) => ({ id, label: id })),
  promptInjectedValues: ["ultrathink"],
};
it("accepts legacy interviews and bounds a requested effort", () => {
  const decode = Schema.decodeUnknownSync(StudyInterviewRequest);
  const request: StudyInterviewRequest = { locale: "ko", topic: "test", history: [] };
  assert.deepEqual(decode(request), request);
  assert.equal(decode({ ...request, effort: "high" }).effort, "high");
  for (const effort of ["", "x".repeat(257), { id: "agent", value: "plan" }])
    assert.throws(() => decode({ ...request, effort }));
});
it("uses the model's advertised effort key and rejects unrelated or prompt-injected options", () => {
  const agent = { ...reasoning, id: "agent" };
  assert.deepEqual(interviewEffortOption([agent, reasoning], "high"), {
    id: "reasoningEffort",
    value: "high",
  });
  assert.deepEqual(
    interviewEffortOption([{ ...reasoning, id: "depth", role: "reasoning" }], "low"),
    { id: "depth", value: "low" },
  );
  assert.isNull(interviewEffortOption([agent], "high"));
  assert.isNull(interviewEffortOption([reasoning], "ultrathink"));
  assert.isNull(interviewEffortOption([reasoning], "unknown"));
  assert.isNull(interviewEffortOption([], "high"));
});

it.effect("forwards validated effort to the chosen direct model only", () =>
  Effect.gen(function* () {
    const instanceId = ProviderInstanceId.make("codex");
    const route = { instanceId, model: "example", destination: "codex", label: "ChatGPT" };
    const request: StudyInterviewRequest = { locale: "ko", topic: "test", history: [] };
    const sent: ModelSelection[] = [];
    const instance = {
      enabled: true,
      instanceId,
      snapshot: {
        getSnapshot: Effect.succeed({
          models: [{ slug: route.model, capabilities: { optionDescriptors: [reasoning] } }],
        }),
      },
    } as unknown as ProviderInstance;
    const interview = yield* makeStudyInterview(() =>
      Effect.succeed([route, { ...route, destination: "https://example.test" }]),
    ).pipe(
      Effect.provideService(SocketSession, {
        sessionId: AuthSessionId.make("test"),
        scopes: [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
        principalKind: "person",
        subject: "desktop-bootstrap",
        method: "bearer-access-token",
      }),
      Effect.provide(
        Layer.mergeAll(
          NodeFileSystem.layer,
          Layer.mock(ProviderInstanceRegistry)({
            getInstance: (id) => Effect.succeed(id === instanceId ? instance : undefined),
          }),
          Layer.mock(TextGeneration)({
            generateStudyInterview: ({ modelSelection }) =>
              Effect.sync(() => {
                sent.push(modelSelection);
                return {
                  status: "ready" as const,
                  understood: "",
                  clarified: [],
                  refinedHypothesis: "",
                  question: { focus: "", prompt: "", reason: "", options: [] },
                  handoffPrompt: "",
                };
              }),
          }),
        ),
      ),
    );
    assert.isTrue(yield* Effect.isFailure(interview.step({ ...request, effort: "high" })));
    assert.isTrue(
      yield* Effect.isFailure(
        interview.step({
          ...request,
          route: { ...route, destination: "https://example.test" },
          effort: "high",
        }),
      ),
    );
    assert.isTrue(
      yield* Effect.isFailure(interview.step({ ...request, route, effort: "ultrathink" })),
    );
    assert.isEmpty(sent);
    yield* interview.step({ ...request, route, effort: "high" });
    yield* interview.step(request);
    assert.deepEqual(sent, [
      { instanceId, model: route.model, options: [{ id: "reasoningEffort", value: "high" }] },
      { instanceId, model: route.model },
    ]);
  }),
);
