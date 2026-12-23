import { assert, it } from "@effect/vitest";
import { RESEARCH_WS_METHODS, ResearchError } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { dbFile, host, project, projectId } from "./ResearchAllocation.testkit.ts";
import { awaitFile, pairDesktopSession, rpcClient } from "./ResearchStudyFlow.testkit.ts";
import * as Fixture from "./ResearchStudyDraft.testkit.ts";
import { agentStudyDraftSetup } from "./ResearchStudyAgentApi.ts";
import { ResearchService } from "./ResearchService.ts";

it.effect("only a live linked thread can supply the paired desktop with a study draft", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      yield* Fixture.seedThreads;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const plan = {
        hypothesis: "A faster option",
        metric: "median_ms",
        metricUnit: "ms",
        metricDirection: "lower_is_better" as const,
        baselineCommand: "echo median_ms=12",
        experimentCommand: "echo median_ms=9",
      };
      const before = yield* Fixture.counts;
      yield* agentStudyDraftSetup({ projectId, threadId: Fixture.savedThread }, plan);
      assert.deepStrictEqual(yield* Fixture.counts, before);
      const query = { projectId, kind: "setup_draft" as const, scopeKey: Fixture.savedThread };
      const read = client[RESEARCH_WS_METHODS.workspaceStateGet];
      const projectDraft = { projectId, kind: "setup_draft" as const };
      assert.deepStrictEqual(yield* read(projectDraft), yield* read(query));
      assert.include((yield* read(query)).payloadJson ?? "", plan.hypothesis);
      assert.isTrue(yield* Effect.isFailure(read({ ...query, scopeKey: Fixture.foreignThread })));
      assert.isTrue(
        yield* Effect.isFailure(
          client[RESEARCH_WS_METHODS.workspaceStateSet]({ ...query, payloadJson: "{}" }),
        ),
      );
      assert.include((yield* read(query)).payloadJson ?? "", plan.hypothesis);
      const sql = yield* SqlClient.SqlClient;
      yield* sql`UPDATE orchestration_v2_projection_threads SET deleted_at='2026-12-12T00:01:00.000Z',payload_json=json_set(payload_json,'$.deletedAt','2026-12-12T00:01:00.000Z') WHERE thread_id=${Fixture.savedThread}`;
      assert.isTrue(yield* Effect.isFailure(read(projectDraft)));
    }).pipe(Effect.provide(Fixture.app(file)));
  }).pipe(Effect.provide(host)),
);

it.effect.each([
  { name: "missing", threadId: Fixture.missingThread },
  { name: "another project's", threadId: Fixture.foreignThread },
])("rejects a $name thread before storing any study or accounting", ({ threadId }) =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      yield* Fixture.seedThreads;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const before = yield* Fixture.counts;
      const result = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
        ...Fixture.input,
        threadId,
      }).pipe(Effect.result);
      assert.equal(result._tag, "Failure");
      assert.deepStrictEqual(yield* Fixture.counts, before);
      if (result._tag === "Failure") assert.include(result.failure.message, "thread");
    }).pipe(Effect.provide(Fixture.app(file)));
  }).pipe(Effect.provide(host)),
);

it.effect("a thread deleted during setup leaves no partial study or question", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      yield* Fixture.seedThreads;
      const sql = yield* SqlClient.SqlClient;
      const delegate = yield* ResearchService;
      const research = ResearchService.of({
        ...delegate,
        compassUpdate: (input) =>
          delegate
            .compassUpdate(input)
            .pipe(
              Effect.tap(() =>
                sql`UPDATE orchestration_v2_projection_threads SET deleted_at='2026-12-12T00:01:00.000Z',payload_json=json_set(payload_json,'$.deletedAt','2026-12-12T00:01:00.000Z') WHERE thread_id=${Fixture.savedThread}`.pipe(
                  Effect.orDie,
                ),
              ),
            ),
      });
      const client = yield* rpcClient(yield* pairDesktopSession).pipe(
        Effect.provideService(ResearchService, research),
      );
      assert.isTrue(
        yield* Effect.isFailure(
          client[RESEARCH_WS_METHODS.studyConfigure]({
            ...Fixture.input,
            threadId: Fixture.savedThread,
          }),
        ),
      );
      const counts = yield* Fixture.counts;
      assert.equal(counts.studies, 0);
      assert.equal(counts.questions, 0);
      assert.equal(counts.grants, 0);
      assert.equal(counts.holds, 0);
      assert.equal(counts.turns, 0);
    }).pipe(Effect.provide(Fixture.app(file)));
  }).pipe(Effect.provide(host)),
);

it.effect.each(["decisionLock", "reportPublish"] as const)(
  "a %s confirmation failure preserves records and permits another study in the project",
  (stage) =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const delegate = yield* ResearchService;
        const research = ResearchService.of({
          ...delegate,
          [stage]: () =>
            Effect.fail(
              new ResearchError({ reason: "storage", message: "Fixture confirmation error" }),
            ),
        });
        const client = yield* rpcClient(yield* pairDesktopSession).pipe(
          Effect.provideService(ResearchService, research),
        );
        const first = yield* client[RESEARCH_WS_METHODS.studyConfigure](Fixture.input);
        const question = first.questions[0];
        if (!question || !first.study) throw new Error("Missing first plan");
        assert.isTrue(
          yield* Effect.isFailure(
            client[RESEARCH_WS_METHODS.questionV2Answer]({
              projectId,
              questionId: question.id,
              optionId: "o1",
              action: "confirm",
              idempotencyKey: "ntpo-failed-confirm",
            }),
          ),
        );
        if (stage === "reportPublish") {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`UPDATE research_studies SET thread_id=${Fixture.missingThread} WHERE study_id=${first.study.studyId}`;
          const accounted = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
          assert.equal(accounted.study?.studyId, first.study.studyId);
          assert.isAbove(accounted.account?.held ?? 0, 0);
        }
        const before = yield* Fixture.counts;
        assert.equal(before.grants, stage === "reportPublish" ? 1 : 0);
        assert.equal(before.holds, before.grants);
        const next = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
          ...Fixture.input,
          hypothesis: "A second study after a failed confirmation",
        });
        assert.isNotNull(next.study);
        assert.notEqual(next.study?.studyId, first.study.studyId);
        assert.equal(next.questions[0]?.status, "open");
        const after = yield* Fixture.counts;
        assert.equal(after.studies, 2);
        assert.equal(after.questions, 2);
        assert.equal(after.grants, before.grants);
        assert.equal(after.holds, before.holds);
        assert.equal(after.runs, 0);
        assert.equal(after.turns, 0);
        assert.equal(after.messages, 0);
        yield* Effect.logInfo("ntpo-r2-confirmation-failure", { stage, before, after });
      }).pipe(Effect.provide(Fixture.app(file)));
    }).pipe(Effect.provide(host)),
);

it.effect(
  "excludes only the unconfirmed orphan while preserving its records and scratch project",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE projection_projects SET title='No project',workspace_root='/fixture/scratch' WHERE project_id=${projectId}`;
        const client = yield* rpcClient(yield* pairDesktopSession);
        const first = yield* client[RESEARCH_WS_METHODS.studyConfigure](Fixture.input);
        if (!first.study) throw new Error("Missing initial study");
        yield* sql`UPDATE research_studies SET thread_id=${Fixture.missingThread} WHERE study_id=${first.study.studyId}`;
        const stored =
          yield* sql`SELECT * FROM research_studies WHERE study_id=${first.study.studyId}`;
        const before = yield* Fixture.counts;
        const read = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
        assert.isNull(read.study);
        assert.deepStrictEqual(read.questions, []);
        assert.deepStrictEqual(read.runs, []);
        assert.isTrue(
          yield* Effect.isFailure(
            client[RESEARCH_WS_METHODS.studyPolicySet]({
              projectId,
              studyId: first.study.studyId,
              policy: "resource-saving",
            }),
          ),
        );
        assert.isTrue(
          yield* Effect.isFailure(
            client[RESEARCH_WS_METHODS.studyCoordinatorSet]({
              projectId,
              studyId: first.study.studyId,
              coordinatorMode: "absent",
            }),
          ),
        );
        assert.deepStrictEqual(
          yield* sql`SELECT * FROM research_studies WHERE study_id=${first.study.studyId}`,
          stored,
        );
        const [scratch] = yield* sql<{
          title: string;
          workspace_root: string;
        }>`SELECT title,workspace_root FROM projection_projects WHERE project_id=${projectId}`;
        assert.deepStrictEqual(scratch, {
          title: "No project",
          workspace_root: "/fixture/scratch",
        });
        assert.deepStrictEqual(yield* Fixture.counts, before);
        const next = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
          ...Fixture.input,
          hypothesis: "Replacement plan",
        });
        assert.notEqual(next.study?.studyId, first.study.studyId);
        assert.equal((yield* Fixture.counts).studies, 2);
      }).pipe(Effect.provide(Fixture.app(file)));
    }).pipe(Effect.provide(host)),
);

it.effect("an old dangling plan is refused with recovery guidance and no accounting effects", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const first = yield* client[RESEARCH_WS_METHODS.studyConfigure](Fixture.input);
      const question = first.questions[0];
      if (!first.study || !question) throw new Error("Missing stored plan");
      const sql = yield* SqlClient.SqlClient;
      yield* sql`UPDATE research_studies SET thread_id=${Fixture.missingThread} WHERE study_id=${first.study.studyId}`;
      const before = yield* Fixture.counts;
      const result = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: question.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "ntpo-old-draft-confirm",
      }).pipe(Effect.result);
      assert.equal(result._tag, "Failure");
      if (result._tag === "Failure") assert.include(result.failure.message, "New study setup");
      assert.deepStrictEqual(yield* Fixture.counts, before);
      const [stored] = yield* sql<{
        thread_id: string;
      }>`SELECT thread_id FROM research_studies WHERE study_id=${first.study.studyId}`;
      assert.equal(stored?.thread_id, Fixture.missingThread);
    }).pipe(Effect.provide(Fixture.app(file)));
  }).pipe(Effect.provide(host)),
);

it.live("a messaged chat retains its thread and permits a second study after finishing", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      yield* Fixture.seedThreads;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const first = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
        ...Fixture.input,
        threadId: Fixture.savedThread,
      });
      const question = first.questions[0];
      if (!first.study || !question) throw new Error("Missing existing-thread study");
      assert.equal(first.study.threadId, Fixture.savedThread);
      const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: question.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "ntpo-existing-confirm",
      });
      const workspace = confirmed.run?.workspace;
      if (!workspace) throw new Error("Missing existing-thread local run");
      yield* awaitFile(workspace + "/done");
      const done = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      assert.equal(done.runs[0]?.status, "completed");
      const next = done.questions.find((q) => q.status === "open");
      const wrap = next?.options.find((o) => o.amount === 0);
      if (!next || !wrap) throw new Error("Missing wrap-up choice");
      yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: next.id,
        action: "confirm",
        optionId: wrap.id,
        idempotencyKey: "ntpo-finish-study",
      });
      assert.equal(
        (yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId })).study?.status,
        "completed",
      );
      const second = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
        ...Fixture.input,
        threadId: Fixture.savedThread,
        hypothesis: "A second completed-project study",
      });
      assert.notEqual(second.study?.studyId, first.study.studyId);
      assert.equal(second.study?.threadId, Fixture.savedThread);
      assert.equal(second.questions[0]?.status, "open");
      const counts = yield* Fixture.counts;
      assert.equal(counts.studies, 2);
      assert.equal(counts.messages, 1);
      assert.equal(counts.turns, 0);
      yield* Effect.logInfo("ntpo-r2-second-study", counts);
    }).pipe(Effect.provide(Fixture.app(file)));
  }).pipe(Effect.provide(host)),
);

it.effect(
  "closing every client after requesting a plan keeps it resumable without starting work",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const person = yield* pairDesktopSession;
        const first = yield* Effect.scoped(
          Effect.gen(function* () {
            const client = yield* rpcClient(person);
            return yield* client[RESEARCH_WS_METHODS.studyConfigure](Fixture.input);
          }),
        );
        const reopened = yield* Effect.scoped(
          Effect.gen(function* () {
            const client = yield* rpcClient(person);
            return yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
          }),
        );
        assert.equal(reopened.study?.studyId, first.study?.studyId);
        assert.equal(reopened.study?.status, "awaiting_plan");
        assert.equal(reopened.questions[0]?.status, "open");
        assert.equal(reopened.account?.held, 0);
        const counts = yield* Fixture.counts;
        assert.equal(counts.runs, 0);
        assert.equal(counts.turns, 0);
        assert.equal(counts.messages, 0);
        yield* Effect.logInfo("ntpo-r2-close-after-setup", counts);
      }).pipe(Effect.provide(Fixture.app(file)));
    }).pipe(Effect.provide(host)),
);
