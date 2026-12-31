import { assert, describe, it } from "@effect/vitest";
import {
  MessageId,
  ProjectId,
  ResearchCommentId,
  ResearchReportId,
  RunId,
  ThreadId,
  type OrchestrationV2AppThread,
  type OrchestrationV2Run,
  type ResearchError,
  type ResearchReview,
} from "@ntpo/contracts";
import { lineAnchor, reanchor } from "@ntpo/shared/researchAnchor";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ThreadResultService from "../threadResults/ThreadResultService.ts";
import * as ResearchAnchorWorker from "./ResearchAnchorWorker.ts";
import * as ResearchService from "./ResearchService.ts";

const projectId = ProjectId.make("project-review");
const threadId = ThreadId.make("thread-review");
const runId = RunId.make("run-review");

const testLayer = ResearchService.layer.pipe(
  Layer.provide(ThreadResultService.layer),
  Layer.provideMerge(
    Layer.mock(ThreadManagementService.ThreadManagementService)({
      getThreadRecords: (id) =>
        Effect.succeed({
          thread: { id, projectId, branch: null, linkedPullRequest: null, pullRequests: [] },
          runs: [
            { id: runId, ordinal: 1, status: "completed", userMessageId: MessageId.make("m") },
          ],
          messages: [],
          subagents: [],
        } as unknown as {
          thread: OrchestrationV2AppThread;
          runs: ReadonlyArray<OrchestrationV2Run>;
        } as never),
    }),
  ),
  Layer.provideMerge(SqlitePersistence.layerMemory),
);

const reason = <A, R>(effect: Effect.Effect<A, ResearchError, R>) =>
  Effect.map(Effect.flip(effect), (error) => error.reason);

const doc = (...lines: Array<string>) => lines.join("\n");
const v1 = doc(
  "# 실험 보고서",
  "",
  "첫 실험에서 학습률 0.01 조건의 정확도는 82.5%였다.",
  "",
  "두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다.",
  "",
  "결론적으로 후보 모델이 기준 모델보다 안정적이다. 🧪",
  "",
);
const v2 = doc(
  "# 실험 보고서",
  "",
  "## 요약",
  "",
  "새 요약 문단.",
  "",
  "첫 실험에서 학습률 0.01 조건의 정확도는 82.7%였다.",
  "",
  "두 번째 실험은 배치 수를 키워 수렴이 빨라졌다.",
  "",
  "결론적으로 후보 모델이 기준 모델보다 안정적이다. 🧪",
  "",
);

const byBody = (review: ResearchReview, body: string) => {
  const comment = review.comments.find((item) => item.body === body);
  if (comment === undefined) throw new Error(`missing comment ${body}`);
  return comment;
};

describe("ResearchReview", () => {
  it.effect(
    "carries open comments into R2, resolving moved lines and drifting rewritten ones with their original quote",
    () =>
      Effect.gen(function* () {
        const research = yield* ResearchService.ResearchService;
        const first = yield* research.reportPublish({
          projectId,
          title: "실험 보고서",
          markdown: v1.replace(/\n/g, "\r\n"),
          threadId,
          runId,
        });
        assert.strictEqual(first.version, 1);
        assert.strictEqual(first.runId, runId);
        const reportId = first.reportId;
        yield* research.reviewCommentAdd({
          reportId,
          expectedRound: 1,
          lineStart: 7,
          lineEnd: 7,
          body: "결론 근거 보강",
        });
        yield* research.reviewCommentAdd({
          reportId,
          expectedRound: 1,
          lineStart: 3,
          lineEnd: 3,
          quote: "정확도는 82.5%",
          body: "정확도 표기",
        });
        yield* research.reviewCommentAdd({
          reportId,
          expectedRound: 1,
          lineStart: 5,
          lineEnd: 5,
          quote: "배치 크기",
          body: "배치 크기 값",
        });
        const r1 = yield* research.reviewCommentAdd({
          reportId,
          expectedRound: 1,
          lineStart: 1,
          lineEnd: 1,
          body: "제목 확인",
        });
        assert.deepStrictEqual(
          r1.rounds.map((round) => [round.label, round.version, round.state]),
          [["R1", 1, "open"]],
        );
        const conclusion = byBody(r1, "결론 근거 보강");
        assert.strictEqual(
          conclusion.anchor.text,
          "결론적으로 후보 모델이 기준 모델보다 안정적이다. 🧪",
        );
        assert.deepStrictEqual(conclusion.placement, {
          status: "resolved",
          reason: "created",
          round: 1,
          version: 1,
          lineStart: 7,
          lineEnd: 7,
          start: v1.replace(/\n/g, "\r\n").indexOf("결론"),
          end: v1.replace(/\n/g, "\r\n").indexOf("결론") + conclusion.anchor.text.length,
        });
        assert.strictEqual(
          yield* reason(
            research.reviewCommentAdd({
              reportId,
              expectedRound: 1,
              lineStart: 3,
              lineEnd: 3,
              quote: "없는 구절",
              body: "x",
            }),
          ),
          "invalid",
        );
        assert.strictEqual(
          yield* reason(
            research.reviewCommentAdd({
              reportId,
              expectedRound: 1,
              lineStart: 1,
              lineEnd: 99,
              body: "x",
            }),
          ),
          "invalid",
        );
        yield* research.reviewCommentSetState({
          commentId: byBody(r1, "제목 확인").id,
          state: "resolved",
        });

        const second = yield* research.reportPublish({
          projectId,
          reportId,
          title: "실험 보고서",
          markdown: v2,
        });
        assert.strictEqual(second.version, 2);
        assert.strictEqual(
          yield* reason(research.reviewRoundStart({ reportId, expectedRound: 2 })),
          "revision_conflict",
        );
        const r2 = yield* research.reviewRoundStart({ reportId, expectedRound: 1 });
        assert.deepStrictEqual(
          r2.rounds.map((round) => [round.label, round.version, round.state]),
          [
            ["R1", 1, "closed"],
            ["R2", 2, "open"],
          ],
        );
        const moved = byBody(r2, "결론 근거 보강");
        assert.isTrue(moved.carriedForward);
        assert.deepStrictEqual(
          [moved.placement.status, moved.placement.round, moved.placement.version],
          ["resolved", 2, 2],
        );
        if (moved.placement.status === "drifted") return;
        assert.strictEqual(moved.placement.lineStart, 11);
        assert.strictEqual(v2.slice(moved.placement.start, moved.placement.end), moved.anchor.text);
        const edited = byBody(r2, "정확도 표기");
        assert.deepStrictEqual(edited.placement, {
          status: "drifted",
          reason: "not_found",
          round: 2,
          version: 2,
          predicted: { lineStart: 3, lineEnd: 3 },
        });
        assert.isTrue(edited.carriedForward);
        assert.strictEqual(edited.anchor.quote, "정확도는 82.5%");
        const quoteLost = byBody(r2, "배치 크기 값");
        assert.deepStrictEqual(quoteLost.placement, {
          status: "drifted",
          reason: "not_found",
          round: 2,
          version: 2,
          predicted: { lineStart: 5, lineEnd: 5 },
        });
        assert.strictEqual(quoteLost.anchor.quote, "배치 크기");
        assert.strictEqual(
          quoteLost.anchor.text,
          "두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다.",
        );
        const resolved = byBody(r2, "제목 확인");
        assert.deepStrictEqual(
          [resolved.state, resolved.placement.round, resolved.carriedForward],
          ["resolved", 1, false],
        );
        yield* research.reviewCommentSetState({ commentId: resolved.id, state: "open" });
        const r3 = yield* research.reviewRoundStart({ reportId, expectedRound: 2 });
        const reopened = byBody(r3, "제목 확인");
        assert.deepStrictEqual(
          [reopened.placement.status, reopened.placement.round, reopened.carriedForward],
          ["resolved", 3, true],
        );
        assert.deepStrictEqual(
          r3.rounds.map((round) => round.label),
          ["R1", "R2", "R3"],
        );
        const read = yield* research.reportRead({ reportId, version: 1 });
        assert.strictEqual(read.markdown, v1.replace(/\n/g, "\r\n"));
        assert.deepStrictEqual(
          (yield* research.reportList({ projectId })).reports.map((item) => [
            item.reportId,
            item.version,
          ]),
          [[reportId, 2]],
        );
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "patches original line ranges in any order, retaining CRLF boundaries and deduplicating identical results",
    () =>
      Effect.gen(function* () {
        const service = yield* ResearchService.ResearchService;
        const first = yield* service.reportPublish({
          projectId,
          title: "t",
          markdown: "one\r\ntwo\r\nthree\r\nfour\r\n",
        });
        const { reportId, sha256: baseSha256 } = first;
        const patch = {
          projectId,
          reportId,
          baseSha256,
          title: "t",
          edits: [
            { startLine: 4, endLine: 4, replacement: "last" },
            { startLine: 1, endLine: 2, replacement: "new" },
          ],
        };
        const next = yield* service.reportPublish(patch);
        assert.strictEqual(next.version, 2);
        const read = yield* service.reportRead({ reportId });
        assert.strictEqual(read.markdown, "new\r\nthree\r\nlast\r\n");
        assert.strictEqual(read.totalLines, 4);
        assert.strictEqual(read.truncated, false);
        assert.deepStrictEqual(
          yield* service.reportPublish({
            ...patch,
            baseSha256: next.sha256,
            edits: [{ startLine: 1, endLine: 1, replacement: "new" }],
          }),
          next,
        );
        assert.strictEqual(yield* reason(service.reportPublish(patch)), "revision_conflict");
        const old = yield* service.reportRead({ reportId, version: 1, lineEnd: 2 });
        assert.strictEqual(old.markdown, "one\r\ntwo");
        assert.strictEqual(old.totalLines, 5);
        assert.strictEqual(old.truncated, true);
        assert.strictEqual(
          (yield* service.reportRead({ reportId, lineStart: 3 })).markdown,
          "last\r\n",
        );
        assert.strictEqual(
          yield* reason(service.reportRead({ reportId, lineStart: 3, lineEnd: 2 })),
          "invalid",
        );
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "refuses overlapping, empty and out-of-bounds patches without appending a version",
    () =>
      Effect.gen(function* () {
        const service = yield* ResearchService.ResearchService;
        const first = yield* service.reportPublish({ projectId, title: "t", markdown: "a\nb\nc" });
        const { reportId, sha256: baseSha256 } = first;
        const edit = (startLine: number, endLine: number) => ({
          startLine,
          endLine,
          replacement: "x",
        });
        for (const edits of [
          [],
          [edit(2, 3), edit(1, 2)],
          [edit(0, 1)],
          [edit(2, 1)],
          [edit(1, 4)],
          [edit(1.5, 2)],
        ]) {
          assert.strictEqual(
            yield* reason(
              service.reportPublish({ projectId, title: "t", reportId, baseSha256, edits }),
            ),
            "invalid",
          );
        }
        assert.strictEqual(
          yield* reason(
            service.reportPublish({
              projectId,
              reportId,
              baseSha256,
              edits: [{ startLine: 1, endLine: 1, replacement: "가".repeat(700_000) }],
            }),
          ),
          "too_large",
        );
        assert.deepStrictEqual((yield* service.reportRead({ reportId })).version, first);
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect("keeps one version when the latest report is published again unchanged", () =>
    Effect.gen(function* () {
      const research = yield* ResearchService.ResearchService;
      const first = yield* research.reportPublish({ projectId, title: "t", markdown: v1 });
      const { reportId } = first;
      const publish = (title: string, markdown: string) =>
        research.reportPublish({ projectId, reportId, title, markdown });
      assert.deepStrictEqual(yield* publish("t", v1), first);
      assert.strictEqual((yield* publish("t", v2)).version, 2);
      assert.strictEqual((yield* publish("t", v1)).version, 3, "a revert is a new version");
      assert.strictEqual((yield* publish("renamed", v1)).version, 4, "a new title is kept");
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("edits a similar line instead of drifting it", () =>
    Effect.gen(function* () {
      const research = yield* ResearchService.ResearchService;
      const report = yield* research.reportPublish({ projectId, title: "t", markdown: v1 });
      yield* research.reviewCommentAdd({
        reportId: report.reportId,
        expectedRound: 1,
        lineStart: 3,
        lineEnd: 3,
        body: "수치",
      });
      yield* research.reportPublish({
        projectId,
        reportId: report.reportId,
        title: "t",
        markdown: v1.replace("82.5%", "82.7%"),
      });
      const r2 = yield* research.reviewRoundStart({ reportId: report.reportId, expectedRound: 1 });
      assert.deepStrictEqual(
        [r2.comments[0]?.placement.status, r2.comments[0]?.anchor.text],
        ["edited", "첫 실험에서 학습률 0.01 조건의 정확도는 82.5%였다."],
      );
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "lets the owning thread read its study report while publishing over it stays refused",
    () =>
      Effect.gen(function* () {
        const research = yield* ResearchService.ResearchService;
        const sql = yield* SqlClient.SqlClient;
        const { reportId } = yield* research.reportPublish({
          projectId,
          title: "Study",
          markdown: v1,
          threadId,
          runId,
        });
        // A study revision needs the full allocation chain; only its existence matters here.
        yield* sql`PRAGMA foreign_keys = OFF`;
        yield* sql`INSERT INTO research_study_revisions
        VALUES (${reportId}, 1, 'authority', 'challenge', '{}', ${"a".repeat(64)}, '{}')`;
        yield* sql`PRAGMA foreign_keys = ON`;
        const owner = { projectId, threadId };
        const read = research.reportRead({ reportId });
        assert.strictEqual(
          (yield* research.withOwnedReport(owner, reportId, read, "read")).markdown,
          v1,
        );
        const review = yield* research.withOwnedReport(
          owner,
          reportId,
          research.reviewGet({ reportId }),
          "read",
        );
        assert.strictEqual(review.latestVersion, 1);
        assert.strictEqual(
          yield* reason(research.withOwnedReport(owner, reportId, read)),
          "not_found",
        );
        const stranger = { projectId, threadId: ThreadId.make("thread-other") };
        assert.strictEqual(
          yield* reason(research.withOwnedReport(stranger, reportId, read, "read")),
          "not_found",
        );
        assert.strictEqual(
          yield* reason(
            research.reportPublish({ projectId, title: "x", markdown: "# x", threadId, reportId }),
          ),
          "invalid",
        );
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect("refuses oversized reports, foreign runs and unknown comments", () =>
    Effect.gen(function* () {
      const research = yield* ResearchService.ResearchService;
      assert.strictEqual(
        yield* reason(
          research.reportPublish({ projectId, title: "big", markdown: "가".repeat(700_000) }),
        ),
        "too_large",
      );
      assert.strictEqual(
        yield* reason(research.reportPublish({ projectId, title: "t", markdown: "x", runId })),
        "invalid",
      );
      assert.strictEqual(
        yield* reason(
          research.reportPublish({
            projectId,
            title: "t",
            markdown: "x",
            threadId,
            runId: RunId.make("run-other"),
          }),
        ),
        "not_found",
      );
      assert.strictEqual(
        yield* reason(
          research.reportPublish({
            projectId: ProjectId.make("project-else"),
            title: "t",
            markdown: "x",
            threadId,
          }),
        ),
        "invalid",
      );
      assert.strictEqual(
        yield* reason(
          research.reviewCommentSetState({
            commentId: ResearchCommentId.make("rcomment_missing"),
            state: "open",
          }),
        ),
        "not_found",
      );
      assert.strictEqual(
        yield* reason(research.reviewGet({ reportId: ResearchReportId.make("rreport_missing") })),
        "not_found",
      );
    }).pipe(Effect.provide(testLayer)),
  );
});

describe("ResearchAnchorWorker", () => {
  it.effect("re-anchors a 2 MiB report in a worker thread with the same result as inline", () =>
    Effect.gen(function* () {
      const sections = Array.from(
        { length: 7800 },
        (_, index) =>
          `## 섹션 ${index}\n\n문단 ${index}: 학습률 ${index % 7} 조건에서 정확도 ${(index * 37) % 100}% 🧪 ${"가나다".repeat(index % 20)}\n\n`,
      );
      const previous = sections.join("") + sections.join("").replace(/섹션 /g, "부록 ");
      const next = `# 새 제목\n\n${previous.replace("문단 10: ", "문단 10 (수정): ")}`;
      assert.isAbove(previous.length, ResearchAnchorWorker.RESEARCH_INLINE_ANCHOR_CHARS);
      const lines = previous.split("\n");
      const at = (text: string) => lines.indexOf(text) + 1;
      const anchors = [
        lineAnchor(previous, at("## 섹션 0"), at("## 섹션 0")),
        lineAnchor(previous, at("## 부록 5000"), at("## 부록 5000")),
      ];
      const worker = yield* ResearchAnchorWorker.ResearchAnchorWorker;
      const placements = yield* worker.reanchor({ previous, next, anchors });
      assert.deepStrictEqual(placements, reanchor(previous, next, anchors));
      assert.deepStrictEqual(
        placements.map((placement) => placement.status),
        ["resolved", "resolved"],
      );
      const tooMany = yield* Effect.flip(
        worker.reanchor({
          previous,
          next,
          anchors: Array.from({ length: 513 }, () => anchors[0] ?? lineAnchor(previous, 1, 1)),
        }),
      );
      assert.strictEqual(tooMany.reason, "too_large");
    }).pipe(Effect.provide(ResearchAnchorWorker.layer)),
  );
});
