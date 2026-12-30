import { assert, it } from "@effect/vitest";
import { ProviderInstanceId, ResearchError, type MasterModelOutput } from "@ntpo/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { ProviderInstanceRegistry } from "../provider/ProviderInstanceRegistry.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { TextGeneration } from "../textGeneration/TextGeneration.ts";
import { dbFile, host, project, projectId } from "./ResearchAllocation.testkit.ts";
import * as ReviewMonitor from "./ResearchRunReviewMonitor.ts";
import { setAutoReviewForSession, startRunReview } from "./ResearchRunReview.ts";
import { getStudyStateForSession } from "./ResearchStudyFlow.ts";
import { awaitFile } from "./ResearchStudyFlow.testkit.ts";
import * as Monitor from "./ResearchStudyMonitor.ts";
import * as Fixture from "./ResearchStudyMonitor.testkit.ts";

const route = {
  instanceId: ProviderInstanceId.make("text-api-fixture"),
  model: "reviewer-1",
  label: "Reviewer",
  destination: "http://127.0.0.1:9/v1",
};
const output: MasterModelOutput = {
  observations: [],
  interpretations: [],
  counterarguments: [
    { text: "Only one repeat was measured.", evidenceIds: [], checkExperiment: "Repeat it." },
  ],
  questions: [],
  verdict: {
    judgment: "inconsistent",
    reason: "The gain of 999 ms is not in the output.",
    proposal: "Measure five repeats.",
  },
};

const completedRun = Effect.gen(function* () {
  yield* project;
  const gate = yield* Fixture.gates;
  const started = yield* Fixture.launch(yield* Fixture.connections, gate.input);
  const workspace = started.run.workspace;
  if (!workspace) throw new Error("Missing local workspace");
  yield* awaitFile(gate.entered);
  yield* gate.release;
  yield* awaitFile(workspace + "/done");
  yield* Fixture.finished(workspace);
  yield* (yield* Monitor.ResearchStudyMonitor).sweep;
  const { person, studyId, run } = started;
  return {
    person,
    studyId,
    runId: run.runId,
    input: { projectId, studyId, runId: run.runId, route, blind: true },
    reviews: getStudyStateForSession(person, projectId, studyId).pipe(
      Effect.map((state) => state.reviews ?? []),
    ),
  };
});

const services = (file: string, prompts: string[]) =>
  Effect.map(Deferred.make<void>(), (published) =>
    Layer.mergeAll(Monitor.layer, ReviewMonitor.layer).pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          Fixture.server(file, published),
          ServerSettingsService.layerTest({
            textGenerators: {
              [route.instanceId]: {
                kind: "openaiCompatible",
                label: route.label,
                model: route.model,
                baseUrl: route.destination,
                enabled: true,
                apiKey: "",
              },
            },
          }),
          Layer.mock(ProviderInstanceRegistry)({ listInstances: Effect.succeed([]) }),
          Layer.mock(TextGeneration)({
            generateMasterReview: ({ prompt }) =>
              Effect.sync(() => {
                prompts.push(prompt);
                return output;
              }),
          }),
        ),
      ),
    ),
  );

it.live("keeps one review per run at a time and stores its verdict or its failure", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      const study = yield* completedRun;
      const asked = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();
      const slow = {
        request: () =>
          Deferred.succeed(asked, undefined).pipe(
            Effect.andThen(Deferred.await(release)),
            Effect.as(output),
          ),
      };
      const options = { trigger: "person" as const, awaitResult: true };
      const first = yield* Effect.forkScoped(
        startRunReview(study.person, slow, study.input, options),
      );
      yield* Deferred.await(asked);
      assert.equal((yield* study.reviews)[0]?.status, "running");
      const refused = yield* Effect.flip(startRunReview(study.person, slow, study.input, options));
      assert.equal(refused.reason, "state_conflict");
      yield* Deferred.succeed(release, undefined);
      yield* Fiber.join(first);

      const failing = {
        request: () =>
          Effect.fail(new ResearchError({ reason: "worker_failed", message: "offline" })),
      };
      yield* startRunReview(study.person, failing, study.input, options);
      const [reviewed, failed, ...rest] = yield* study.reviews;
      assert.lengthOf(rest, 0);
      assert.deepInclude(reviewed!, {
        status: "completed",
        reviewer: { instanceId: route.instanceId, model: route.model },
        concerns: [{ text: "Only one repeat was measured.", check: "Repeat it." }],
        verdict: { ...output.verdict!, unverifiedNumbers: ["999"] },
      });
      assert.deepInclude(failed!, { status: "failed", failure: "model_failed", verdict: null });
      const unknown = yield* Effect.flip(
        startRunReview(study.person, slow, { ...study.input, runId: "missing" }, options),
      );
      assert.equal(unknown.reason, "invalid");
      const anonymous = yield* Effect.flip(startRunReview(null, slow, study.input, options));
      assert.equal(anonymous.reason, "confirmation_required");
    }).pipe(Effect.scoped, Effect.provide(yield* services(file, [])));
  }).pipe(Effect.provide(host)),
);

it.live("reviews a finished run by itself only where a person turned that on, and only once", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    const prompts: string[] = [];
    yield* Effect.gen(function* () {
      const study = yield* completedRun;
      const settings = yield* ServerSettingsService;
      const { sweep } = yield* ReviewMonitor.ResearchRunReviewMonitor;
      yield* sweep;
      yield* settings.updateSettings({ researchReviewStart: "per_study" });
      yield* sweep;
      assert.lengthOf(yield* study.reviews, 0);

      const enable = { projectId, studyId: study.studyId, enabled: true };
      assert.isTrue((yield* setAutoReviewForSession(study.person, enable)).study?.autoReview);
      const sql = yield* SqlClient.SqlClient;
      const [run] = yield* sql<{
        at: number;
      }>`SELECT finished_at AS at FROM research_study_runs WHERE run_id=${study.runId}`;
      yield* sql`UPDATE research_study_runs SET finished_at=${run!.at - 3_600_000}`;
      yield* sweep;
      assert.lengthOf(yield* study.reviews, 0, "an old experiment stays unreviewed");
      yield* sql`UPDATE research_study_runs SET finished_at=${run!.at}`;

      yield* sweep;
      yield* sweep;
      const reviews = yield* study.reviews;
      assert.lengthOf(reviews, 1);
      assert.deepInclude(reviews[0]!, { trigger: "auto", status: "completed", blind: true });
      assert.lengthOf(prompts, 1);
      assert.include(prompts[0], "median_ms=9");
      assert.notInclude(prompts[0], "userHypothesis");
    }).pipe(Effect.scoped, Effect.provide(yield* services(file, prompts)));
  }).pipe(Effect.provide(host)),
);
