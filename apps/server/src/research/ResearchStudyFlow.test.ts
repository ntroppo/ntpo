import { SessionStore } from "../auth/SessionStore.ts";
import { MAIN_LISTENER } from "../auth/connectionContext.testkit.ts";
import { assert, it } from "@effect/vitest";
import { RESEARCH_WS_METHODS } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { app, dbFile, host, project, projectId } from "./ResearchAllocation.testkit.ts";
import {
  pairDesktopSession,
  pairForeignSession,
  rpcClient,
  setupInput,
} from "./ResearchStudyFlow.testkit.ts";

it.effect(
  "enrolls ordinary desktop person session, renders 2-4 choices, confirms idempotently, and shares studies across paired sessions on the same installation",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const desktop = yield* pairDesktopSession;
        const secondPaired = yield* pairForeignSession;
        const client = yield* rpcClient(desktop);
        const secondClient = yield* rpcClient(secondPaired);

        const configured = yield* client[RESEARCH_WS_METHODS.studyConfigure](setupInput(projectId));
        assert.isNotNull(configured.study);
        assert.isNotNull(configured.account);
        assert.include(
          configured.account!.enforcementNote,
          configured.study!.locale === "ko"
            ? "앱 예산 한도, 물리적 제한 아님"
            : "App budget limit, not physical enforcement",
        );
        assert.isTrue(configured.questionV2Supported);
        assert.equal(configured.questions.length, 1);
        const q = configured.questions[0]!;
        assert.isAtLeast(q.options.length, 2);
        assert.isAtMost(q.options.length, 4);
        assert.equal(q.status, "open");

        const sharedView = yield* secondClient[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
        assert.equal(sharedView.study?.studyId, configured.study!.studyId);

        const firstConfirm = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: q.id,
          action: "confirm",
          optionId: q.options[0]!.id,
          idempotencyKey: "click-1",
        });
        assert.isFalse(firstConfirm.alreadyApplied);
        assert.equal(firstConfirm.question.status, "confirmed");
        assert.isNotNull(firstConfirm.grantId);
        assert.equal(firstConfirm.reservedAmount, q.options[0]!.amount);

        const secondReplay = yield* secondClient[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: q.id,
          action: "confirm",
          optionId: q.options[0]!.id,
          idempotencyKey: "click-1",
        });
        assert.isTrue(secondReplay.alreadyApplied);
        assert.equal(secondReplay.grantId, firstConfirm.grantId);
        const replaySameKey = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: q.id,
          action: "confirm",
          optionId: q.options[0]!.id,
          idempotencyKey: "click-1",
        });
        assert.isTrue(replaySameKey.alreadyApplied);
        assert.equal(replaySameKey.grantId, firstConfirm.grantId);

        const doubleClickNewKey = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: q.id,
          action: "confirm",
          optionId: q.options[0]!.id,
          idempotencyKey: "click-2",
        });
        assert.isTrue(doubleClickNewKey.alreadyApplied);
        assert.equal(doubleClickNewKey.grantId, firstConfirm.grantId);

        assert.isTrue(
          yield* Effect.isFailure(
            client[RESEARCH_WS_METHODS.questionV2Answer]({
              projectId,
              questionId: q.id,
              action: "confirm",
              optionId: q.options[1]!.id,
              idempotencyKey: "click-3",
            }),
          ),
        );

        const sql = yield* SqlClient.SqlClient;
        const [counts] = yield* sql<{ intents: number; grants: number; holds: number }>`
          SELECT
            (SELECT COUNT(*) FROM research_job_intents) intents,
            (SELECT COUNT(*) FROM research_allocation_grants) grants,
            (SELECT COUNT(*) FROM research_job_holds) holds
        `;
        assert.deepStrictEqual(counts, { intents: 1, grants: 1, holds: 1 });

        const stateAfter = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
        assert.isNotNull(stateAfter.latestReportId);
        assert.equal(stateAfter.account!.available, 100 - (firstConfirm.reservedAmount ?? 0));
        const doc = yield* client[RESEARCH_WS_METHODS.reportRead]({
          reportId: stateAfter.latestReportId!,
        });
        assert.isTrue(doc.studyAvailable);
        const studyDoc = yield* client[RESEARCH_WS_METHODS.reportRead]({
          reportId: stateAfter.latestReportId!,
          version: doc.version.version,
          study: { schema: 1, projectId, shellDigest: doc.version.sha256 },
        });
        assert.isDefined(studyDoc.study);
        assert.equal(studyDoc.study?.material.execution, "not_started");
        const sharedStudyDoc = yield* secondClient[RESEARCH_WS_METHODS.reportRead]({
          reportId: stateAfter.latestReportId!,
          version: doc.version.version,
          study: { schema: 1, projectId, shellDigest: doc.version.sha256 },
        });
        assert.equal(sharedStudyDoc.study?.material.execution, "not_started");
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);

it.effect("states measurements per command separately from replication on the standard plan", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const client = yield* rpcClient(yield* pairDesktopSession);
      for (const [locale, samples, count, caveat] of [
        ["ko", 3, "명령별로 3회 측정", "재현 확인 전까지는 잠정 결과"],
        ["en", 3, "each command 3 times", "provisional until replicated"],
        ["ko", undefined, "명령별로 1회 측정", "재현 확인 전까지는 잠정 결과"],
        ["en", 1, "each command once", "provisional until replicated"],
      ] as const) {
        const state = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
          ...setupInput(projectId),
          locale,
          ...(samples === undefined ? {} : { samples }),
        });
        const [plan, quick, other] = state.questions[0]!.options;
        assert.equal(plan!.id, "o1");
        assert.isUndefined(plan!.samplesOverride);
        assert.deepStrictEqual([quick!.samplesOverride, quick!.skipFollowUp], [1, true]);
        assert.isBelow(quick!.amount, plan!.amount);
        // Two allowed targets: the third plan moves to the other machine instead of adding samples.
        assert.equal(other!.targetId, "ssh-loopback");
        assert.isUndefined(other!.samplesOverride);
        assert.include(plan!.uncertainty, count);
        assert.include(plan!.uncertainty, caveat);
        assert.equal(plan!.purpose, "exploration");
        assert.isEmpty(state.runs);
      }
      const single = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
        ...setupInput(projectId),
        samples: 4,
        targets: [setupInput(projectId).targets[0]!],
      });
      const confident = single.questions[0]!.options[2]!;
      assert.equal(confident.samplesOverride, 8);
      assert.equal(confident.targetId, "local-machine");
      assert.isAbove(confident.amount, single.questions[0]!.options[0]!.amount);
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.effect("supports hold, free-text revision and idempotent decline with zero reservations", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const desktop = yield* pairDesktopSession;
      const client = yield* rpcClient(desktop);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
        ...setupInput(projectId),
        locale: "ko",
      });
      const q = state.questions[0]!;

      const held = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: q.id,
        action: "hold",
        idempotencyKey: "hold-1",
      });
      assert.equal(held.question.status, "hold");
      assert.isNull(held.grantId);

      const freeRes = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: q.id,
        action: "free_text",
        freeText: "샘플 크기를 200으로 늘리고 예산 500으로 비교해 주세요",
        idempotencyKey: "free-1",
      });
      assert.equal(freeRes.question.status, "superseded");
      assert.isNotNull(freeRes.followUpQuestion);
      const q2 = freeRes.followUpQuestion!;
      assert.equal(q2.kind, "direction_change");
      assert.equal(q2.status, "open");
      assert.equal(q2.options[0]?.samplesOverride, 20);
      assert.equal(q2.options[0]?.amount, 100);
      assert.include(q2.summary, "측정 횟수 20회 (허용 범위 1~20회로 조정), 예약 100 cpu_ms");

      const unparsed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: q2.id,
        action: "free_text",
        freeText: "이진 탐색 대신 해시 맵으로 바꿔 주세요",
        idempotencyKey: "free-2",
      });
      const q3 = unparsed.followUpQuestion!;
      assert.deepStrictEqual(q3.options, q2.options);
      assert.include(q3.summary, "계획을 바꾸지 않았습니다");
      assert.include(q3.summary, "대화에서 설계를 고쳐 주세요");
      const journal = (yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId })).journal;
      assert.deepStrictEqual(
        journal?.filter((e) => e.kind === "revise").map((e) => e.text),
        [
          '계획 수정 요청 "샘플 크기를 200으로 늘리고 예산 500으로 비교해 주세요" → 측정 횟수 20회 (허용 범위 1~20회로 조정), 예약 100 cpu_ms (예산 한도로 조정)',
          '계획 수정 요청 "이진 탐색 대신 해시 맵으로 바꿔 주세요" → 자동으로 바꾼 조건 없음. 대화에서 설계를 고쳐야 합니다.',
        ],
      );

      const declined = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: q3.id,
        action: "decline",
        idempotencyKey: "dec-1",
      });
      assert.isFalse(declined.alreadyApplied);
      assert.equal(declined.question.status, "declined");
      assert.isNull(declined.grantId);

      const declinedReplay = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: q3.id,
        action: "decline",
        idempotencyKey: "dec-2",
      });
      assert.isTrue(declinedReplay.alreadyApplied);

      const sql = yield* SqlClient.SqlClient;
      const [counts] = yield* sql<{ intents: number; grants: number }>`
        SELECT
          (SELECT COUNT(*) FROM research_job_intents) intents,
          (SELECT COUNT(*) FROM research_allocation_grants) grants
      `;
      assert.deepStrictEqual(counts, { intents: 0, grants: 0 });
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.effect(
  "preserves environment-scoped study continuity across desktop re-auth while rejecting revoked sessions and generic bearers",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const store = yield* SessionStore;
        const signedIn = Effect.fn("Test.desktop")(function* (subject: string) {
          const issued = yield* store.issue({
            method: "bearer-access-token",
            subject,
            replaceActiveForSubjectAndMethod: true,
            scopes: ["orchestration:read", "orchestration:operate"],
          });
          const verified = yield* store.verify(issued.token, MAIN_LISTENER);
          const client = yield* rpcClient({
            ...verified,
            principalKind: verified.principalKind ?? "outside_client",
          });
          return { client, id: issued.sessionId };
        });
        const ordinary = yield* signedIn("desktop-local");
        assert.isTrue(
          yield* Effect.isFailure(
            ordinary.client[RESEARCH_WS_METHODS.studyConfigure](setupInput(projectId)),
          ),
        );
        const first = yield* signedIn("desktop-bootstrap");
        const initial = yield* first.client[RESEARCH_WS_METHODS.studyConfigure](
          setupInput(projectId),
        );
        const next = yield* signedIn("desktop-bootstrap");
        assert.isTrue(
          yield* Effect.isFailure(first.client[RESEARCH_WS_METHODS.studyStateGet]({ projectId })),
        );
        assert.equal(
          (yield* next.client[RESEARCH_WS_METHODS.studyStateGet]({ projectId })).study?.studyId,
          initial.study?.studyId,
        );
        const answer = yield* next.client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: initial.questions[0]!.id,
          action: "hold",
          idempotencyKey: "pause",
        });
        assert.equal(answer.question.status, "hold");
        const confirm = (idempotencyKey: string) =>
          next.client[RESEARCH_WS_METHODS.questionV2Answer]({
            projectId,
            questionId: initial.questions[0]!.id,
            action: "confirm",
            optionId: initial.questions[0]!.options[0]!.id,
            idempotencyKey,
          });
        const both = yield* Effect.all([confirm("run"), confirm("another-click")], {
          concurrency: "unbounded",
        });
        assert.isNotNull(both[0].grantId);
        assert.equal(both[0].grantId, both[1].grantId);
        assert.equal(both.filter((entry) => !entry.alreadyApplied).length, 1);
        const resumed = yield* next.client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
        assert.equal(resumed.runs.length, 1);
        yield* store.revoke(next.id);
        assert.isTrue(
          yield* Effect.isFailure(next.client[RESEARCH_WS_METHODS.studyStateGet]({ projectId })),
        );
        const later = yield* signedIn("desktop-bootstrap");
        assert.equal(
          (yield* later.client[RESEARCH_WS_METHODS.studyStateGet]({ projectId })).study?.studyId,
          initial.study?.studyId,
        );
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);

it.effect(
  "restricts new study placement to selected targets and preserves earlier SSH endpoints",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const client = yield* rpcClient(yield* pairDesktopSession);
        const setup = setupInput(projectId);
        const ssh = { ...setup.targets[1]!, sshHost: "lab-a" };
        yield* client[RESEARCH_WS_METHODS.studyConfigure]({ ...setup, targets: [ssh] });
        const second = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
          ...setup,
          targets: [setup.targets[0]!],
        });
        assert.deepStrictEqual(
          second.targets.map((t) => t.targetId),
          ["local-machine"],
        );
        assert.isTrue(second.questions[0]!.options.every((o) => o.targetId === "local-machine"));
        const third = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
          ...setup,
          targets: [{ ...ssh, sshHost: "lab-b" }],
        });
        assert.notEqual(third.targets[0]!.targetId, ssh.targetId);
        const sql = yield* SqlClient.SqlClient;
        const [prior] = yield* sql<{
          host: string;
        }>`SELECT json_extract(config_json,'$.sshHost') AS host FROM research_study_targets WHERE project_id=${projectId} AND target_id=${ssh.targetId}`;
        assert.equal(prior?.host, "lab-a");
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);
it.effect(
  "keeps branches and human judgments accessible across paired sessions on the same environment",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const client = yield* rpcClient(yield* pairDesktopSession);
        const other = yield* rpcClient(yield* pairForeignSession);
        const first = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
          ...setupInput(projectId),
          initialQuestion: "왜 달라질까?",
        });
        const studyId = first.study!.studyId;
        const note = {
          projectId,
          studyId,
          entryId: "write-1",
          kind: "revise" as const,
          text: "입력 길이를 고정한다",
          source: "data.csv:2",
        };
        yield* client[RESEARCH_WS_METHODS.studyEntryAdd](note);
        assert.equal((yield* client[RESEARCH_WS_METHODS.studyEntryAdd](note)).journal?.length, 2);
        const secondNote = {
          projectId,
          studyId,
          entryId: "write-2",
          kind: "keep" as const,
          text: "다른 브라우저에서 확인",
        };
        assert.equal(
          (yield* other[RESEARCH_WS_METHODS.studyEntryAdd](secondNote)).journal?.length,
          3,
        );
        const branch = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
          ...setupInput(projectId),
          parentStudyId: studyId,
          branchReason: "결과 변동",
          hypothesis: "입력 길이의 영향",
        });
        assert.equal(branch.journal?.[0]?.source, studyId);
        const third = yield* other[RESEARCH_WS_METHODS.studyConfigure](setupInput(projectId));
        const stages = { projectId, kind: "study_stages" as const };
        yield* client[RESEARCH_WS_METHODS.workspaceStateSet]({
          ...stages,
          payloadJson: '{"presetId":"analysis"}',
        });
        yield* client[RESEARCH_WS_METHODS.workspaceStateSet]({
          ...stages,
          scopeKey: studyId,
          payloadJson: '{"presetId":"auto"}',
        });
        const newest = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
        assert.deepStrictEqual(newest.stageSettings, {
          project: '{"presetId":"analysis"}',
          own: null,
        });
        assert.equal(newest.study?.studyId, third.study?.studyId);
        assert.deepStrictEqual(newest.relatedStudyIds, [branch.study!.studyId, studyId]);
        assert.deepStrictEqual(newest.relatedActivity, {
          studyId: branch.study!.studyId,
          status: "open",
        });
        const prior = yield* other[RESEARCH_WS_METHODS.studyStateGet]({ projectId, studyId });
        assert.deepStrictEqual(prior.stageSettings, {
          project: '{"presetId":"analysis"}',
          own: '{"presetId":"auto"}',
        });
        assert.equal(prior.relatedActivity, undefined);
        assert.equal(prior.journal?.[0]?.text, "왜 달라질까?");
        assert.equal(prior.journal?.[1]?.text, note.text);
        assert.equal(prior.journal?.[2]?.text, secondNote.text);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);

it.effect(
  "preserves an existing project compass when starting a new study and keeps study open on reconfigure",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const client = yield* rpcClient(yield* pairDesktopSession);
        yield* client[RESEARCH_WS_METHODS.compassUpdate]({
          projectId,
          expectedRevision: 0,
          goal: "Keep project-level research goal",
          constraints: ["Do not modify dataset"],
        });
        const configured = yield* client[RESEARCH_WS_METHODS.studyConfigure](setupInput(projectId));
        const compass = yield* client[RESEARCH_WS_METHODS.compassGet]({ projectId });
        assert.equal(compass.goal, "Keep project-level research goal");
        assert.deepStrictEqual(compass.constraints, ["Do not modify dataset"]);

        const sql = yield* SqlClient.SqlClient;
        const reconfigQuestionId = "q2_reconfig_test";
        const optionsJson = JSON.stringify([
          {
            id: "o1",
            label: "Wrap up",
            rationale: "Stop study",
            resourceImpact: "No budget reserved",
            uncertainty: "None",
            recommended: true,
            purpose: "exploration",
            amount: 0,
            targetId: "local-machine",
            conditionLabel: "wrap-up",
            commandOverride: null,
            evidenceRef: null,
          },
          {
            id: "o2",
            label: "Reconfigure budget",
            rationale: "Extend study setup",
            resourceImpact: "No budget reserved",
            uncertainty: "Needs new setup",
            recommended: false,
            purpose: "budget_overrun",
            amount: 0,
            targetId: "local-machine",
            conditionLabel: "reconfigure",
            commandOverride: null,
            evidenceRef: null,
          },
        ]);
        yield* sql`
        INSERT INTO research_questions_v2(
          question_id, study_id, project_id, authority_id,
          decision_id, challenge_id, proposal_digest, proposal_json,
          kind, question, summary, options_json,
          status, chosen_option_id, free_text_answer, grant_id, reserved_amount,
          created_at, updated_at
        ) VALUES (
          ${reconfigQuestionId}, ${configured.study!.studyId}, ${projectId}, ${configured.account!.authorityId},
          NULL, NULL, NULL, NULL,
          'budget_overrun', 'Budget exhausted', 'Summary', ${optionsJson},
          'open', NULL, NULL, NULL, NULL,
          1000, 1000
        )
      `;
        const answered = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: reconfigQuestionId,
          action: "confirm",
          optionId: "o2",
          idempotencyKey: "reconfig-1",
        });
        assert.equal(answered.question.status, "confirmed");
        const after = yield* client[RESEARCH_WS_METHODS.studyStateGet]({
          projectId,
          studyId: configured.study!.studyId,
        });
        assert.equal(after.study?.status, "awaiting_plan");
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);

it.effect("rejects a plan when workspace mode and allowed targets disagree", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const client = yield* rpcClient(yield* pairDesktopSession);
      for (const workspaceMode of ["project_cwd", "worktree", "ssh_remote"] as const) {
        const result = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
          ...setupInput(projectId),
          workspaceMode,
        }).pipe(Effect.result);
        assert.equal(result._tag, "Failure");
      }
      const state = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
      assert.isNull(state.study);
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);
