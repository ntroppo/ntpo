import type { ResearchReview } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { BoardResult } from "../board/BoardResult";
import {
  commentFixture,
  createFakeResearch,
  directionPreviewFixture,
  type FakeHandlers,
  feedbackDispatchFixture,
  feedbackPreviewFixture,
  ok,
  PROJECT_ID,
  REPORT_ID,
  REPORT_MARKDOWN,
  reportDocumentFixture,
  reviewFixture,
  SHA_A,
} from "../fixtures.testkit";
import { expectTextIn, ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { reviewedStudyFixture } from "../shell/researchBoard.testkit";
import { CritReportViewer, ReviewSidePanel } from "./CritReportViewer";

const drifted = commentFixture({
  id: "rcomment_drift",
  body: "겹침 수치 근거를 적어 주세요.",
  anchor: { version: 1, lineStart: 7, lineEnd: 7, text: "- 겹침 0.9%p", quote: "0.9%p" },
  placement: {
    status: "drifted",
    reason: "quote_missing",
    round: 2,
    version: 2,
    predicted: { lineStart: 6, lineEnd: 6 },
  },
});

function reportHandlers(review: () => ResearchReview, extra: FakeHandlers = {}): FakeHandlers {
  return {
    reportList: () => ok({ reports: [reportDocumentFixture().version] }),
    reviewGet: () => ok(review()),
    reportRead: (input) =>
      ok(
        reportDocumentFixture({
          version: { ...reportDocumentFixture().version, version: input.version ?? 2 },
          markdown: input.version === 1 ? "# 결과\n\n초안이에요.\n" : REPORT_MARKDOWN,
        }),
      ),
    reviewFeedbackHistory: () => ok([]),
    ...extra,
  };
}

const setup = () => researchLocaleScope("ko");

describe("crit report viewer", () => {
  it("shows the empty report state in review when there is nothing to choose", async () => {
    using _locale = setup();
    const fake = createFakeResearch({ reportList: () => ok({ reports: [] }) });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ReviewSidePanel projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await expect.element(screen.getByText("아직 발행된 보고서가 없어요.")).toBeVisible();
  });

  it("shows a drifted comment's original quote next to its predicted lines", async () => {
    using _locale = setup();
    const fake = createFakeResearch(
      reportHandlers(() => reviewFixture({ comments: [commentFixture(), drifted] })),
    );
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <CritReportViewer projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    const anchor = screen.getByTestId("drifted-anchor");
    await expectTextIn(anchor, "원래 인용 · 1판 7행");
    await expectTextIn(anchor, "0.9%p");
    await expectTextIn(anchor, "추정 위치 6행");
    await expectTextIn(anchor, "인용 문구가 사라짐");
    await expect.element(screen.getByText("위치 잃음")).toBeVisible();
    await expect.element(screen.getByText("제자리")).toBeVisible();
  });

  it("adds a paragraph comment on the open round with the block's lines", async () => {
    using _locale = setup();
    let review = reviewFixture({ comments: [] });
    const fake = createFakeResearch(
      reportHandlers(() => review, {
        reviewCommentAdd: (input) => {
          review = reviewFixture({
            comments: [
              commentFixture({
                id: "rcomment_new",
                body: input.body,
                roundOpened: 2,
                carriedForward: false,
                anchor: {
                  version: 2,
                  lineStart: input.lineStart,
                  lineEnd: input.lineEnd,
                  text: "x",
                  quote: null,
                },
              }),
            ],
          });
          return ok(review);
        },
      }),
    );
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <CritReportViewer projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    const heading = screen.getByRole("button", { name: "1행에 코멘트" });
    await expect.element(heading).toBeVisible();
    expect(heading.element().textContent?.trim()).toBe("결과");
    expect(screen.getByRole("group", { name: "선택한 문단" }).query()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "3행에 코멘트" }));
    await userEvent.click(screen.getByRole("button", { name: "코멘트 작성" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: "검토 의견" }),
      "시드 수를 적어 주세요",
    );
    await userEvent.click(screen.getByRole("button", { name: "코멘트 남기기" }));
    await vi.waitFor(() =>
      expect(fake.inputsOf("reviewCommentAdd")).toEqual([
        {
          reportId: REPORT_ID,
          expectedRound: 2,
          lineStart: 3,
          lineEnd: 3,
          body: "시드 수를 적어 주세요",
        },
      ]),
    );
    await expect.element(screen.getByText("시드 수를 적어 주세요")).toBeVisible();
  });

  it("switches rounds to that round's version and blocks comments on past rounds", async () => {
    using _locale = setup();
    const fake = createFakeResearch(reportHandlers(() => reviewFixture()));
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <CritReportViewer projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    const rounds = screen.getByRole("combobox", { name: "검토 회차" });
    await expect.element(rounds).toHaveTextContent("R2 2판 진행 중");
    await rounds.click();
    await page.getByRole("option", { name: /R1 1판 닫힘/ }).click();
    await expect.element(screen.getByText("초안이에요.")).toBeVisible();
    await expect.element(screen.getByRole("note")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "3행에 코멘트" })).toBeDisabled();
    expect(fake.inputsOf("reportRead")).toContainEqual({ reportId: REPORT_ID, version: 1 });
  });

  it("starts the next round against the current one and shows the new rounds", async () => {
    using _locale = setup();
    let review = reviewFixture();
    const fake = createFakeResearch(
      reportHandlers(() => review, {
        reviewRoundStart: () => {
          review = reviewFixture({
            currentRound: 3,
            rounds: [
              ...reviewFixture().rounds.map((round) => ({
                ...round,
                state: "closed",
                closedAt: round.openedAt,
              })),
              {
                round: 3,
                label: "R3",
                version: 2,
                state: "open",
                openedAt: "2026-12-05T05:00:00.000Z",
                closedAt: null,
              },
            ],
          });
          return ok(review);
        },
      }),
    );
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <CritReportViewer projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "다음 회차 시작" }));
    await vi.waitFor(() =>
      expect(fake.inputsOf("reviewRoundStart")).toEqual([
        { reportId: REPORT_ID, expectedRound: 2 },
      ]),
    );
    await expect
      .element(screen.getByRole("combobox", { name: "검토 회차" }))
      .toHaveTextContent("R3 2판 진행 중");
  });

  it("keeps unverified studies out of detailed review and scopes the new round label to the latest board summary", async () => {
    using _locale = researchLocaleScope("en");
    const doc = reportDocumentFixture({ studyAvailable: true });
    const fake = createFakeResearch(
      reportHandlers(() => reviewFixture(), {
        reportRead: ({ version }) =>
          ok({ ...doc, version: { ...doc.version, version: version ?? 2 } }),
      }),
    );
    vi.stubGlobal("reviewBridge", { call: vi.fn() });
    try {
      const target = document.createElement("div");
      const tools = (showTools: boolean) => (
        <ResearchHarness fake={fake}>
          <BoardResult
            value={{
              state: { ...reviewedStudyFixture(), latestReportId: doc.version.reportId },
              target,
              environmentId: "results",
              showTools,
            }}
          >
            <CritReportViewer projectId={PROJECT_ID} layout="body" />
          </BoardResult>
        </ResearchHarness>
      );
      await using screen = await render(tools(false));
      await expect.element(screen.getByText("This revision is unavailable.")).toBeVisible();
      const start = screen.getByRole("button", { name: "Start new review round" });
      expect(start.query()).toBeNull();
      await screen.rerender(tools(true));
      await expect.element(start).toBeVisible();
      expect(screen.getByRole("button", { name: /Detailed review/i }).query()).toBeNull();
      await screen.getByRole("combobox", { name: "Review round" }).click();
      await page.getByRole("option", { name: /R1 v1 Closed/ }).click();
      await expect.element(screen.getByRole("button", { name: "Start next round" })).toBeVisible();
      expect(fake.inputsOf("reviewRoundStart")).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("crit feedback dispatch", () => {
  it("shows direction and feedback verbatim before sending, then follows the dispatched run", async () => {
    using _locale = setup();
    const preview = feedbackPreviewFixture({ expectedDirectionSha256: SHA_A });
    const fake = createFakeResearch(
      reportHandlers(() => reviewFixture(), {
        reviewFeedbackPreview: () => ok(preview),
        directionContextPreview: () => ok(directionPreviewFixture()),
        reviewFeedbackDispatch: (input) =>
          ok(feedbackDispatchFixture({ requestId: input.requestId })),
      }),
    );
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <CritReportViewer projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "보낼 내용 확인" }));
    const verbatim = screen.getByTestId("feedback-verbatim");
    await vi.waitFor(() =>
      expect(verbatim.element().textContent).toBe(
        directionPreviewFixture().payload.text + preview.markdown,
      ),
    );
    expect(fake.inputsOf("reviewFeedbackDispatch")).toEqual([]);
    await userEvent.click(screen.getByTestId("feedback-send"));
    await expect.element(screen.getByText("보냈어요. 에이전트 실행이 시작됐어요.")).toBeVisible();
    const [sent] = fake.inputsOf("reviewFeedbackDispatch");
    expect(sent).toMatchObject({
      projectId: PROJECT_ID,
      reportId: REPORT_ID,
      round: 2,
      version: 2,
      sha256: preview.sha256,
      expectedDirectionSha256: SHA_A,
    });
    expect(sent?.requestId).toMatch(/\S/u);
  });

  it("keeps an unknown send pending, never resends it, and reconciles from history", async () => {
    using _locale = setup();
    let history: ReadonlyArray<
      ReturnType<typeof feedbackDispatchFixture> & {
        latestVersion: number;
        currentRound: number;
        answerVersion: number | null;
      }
    > = [];
    const fake = createFakeResearch(
      reportHandlers(() => reviewFixture(), {
        reviewFeedbackPreview: () => ok(feedbackPreviewFixture()),
        reviewFeedbackDispatch: (input) =>
          ok(feedbackDispatchFixture({ requestId: input.requestId, outcome: "unknown" })),
        reviewFeedbackHistory: () => ok(history),
      }),
    );
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <CritReportViewer projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "보낼 내용 확인" }));
    await userEvent.click(screen.getByTestId("feedback-send"));
    await expect.element(screen.getByText(/자동으로 다시 보내지 않아요/u)).toBeVisible();
    const requestId = fake.inputsOf("reviewFeedbackDispatch")[0]!.requestId;

    await userEvent.click(screen.getByRole("button", { name: "기록에서 확인" }));
    await expect.element(screen.getByText(/자동으로 다시 보내지 않아요/u)).toBeVisible();
    history = [
      {
        ...feedbackDispatchFixture({ requestId, outcome: "dispatched" }),
        latestVersion: 2,
        currentRound: 2,
        answerVersion: null,
      },
    ];
    await userEvent.click(screen.getByRole("button", { name: "기록에서 확인" }));
    await expect.element(screen.getByText("보냈어요. 에이전트 실행이 시작됐어요.")).toBeVisible();
    expect(fake.inputsOf("reviewFeedbackDispatch")).toHaveLength(1);
  });

  it("lets a person retry a not_submitted send only through a fresh preview and a new request id", async () => {
    using _locale = setup();
    const outcomes = ["not_submitted", "dispatched"] as const;
    const fake = createFakeResearch(
      reportHandlers(() => reviewFixture(), {
        reviewFeedbackPreview: () => ok(feedbackPreviewFixture()),
        reviewFeedbackDispatch: (input) =>
          ok(
            feedbackDispatchFixture({
              requestId: input.requestId,
              outcome: outcomes[fake.inputsOf("reviewFeedbackDispatch").length - 1],
            }),
          ),
      }),
    );
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <CritReportViewer projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "보낼 내용 확인" }));
    await userEvent.click(screen.getByTestId("feedback-send"));
    await expect.element(screen.getByText(/서버가 이 요청을 받지 않았어요/u)).toBeVisible();
    expect(fake.inputsOf("reviewFeedbackPreview")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "새 요청으로 다시 준비" }));
    await userEvent.click(screen.getByRole("button", { name: "보낼 내용 확인" }));
    await userEvent.click(screen.getByTestId("feedback-send"));
    await expect.element(screen.getByText("보냈어요. 에이전트 실행이 시작됐어요.")).toBeVisible();
    const [first, second] = fake.inputsOf("reviewFeedbackDispatch");
    expect(fake.inputsOf("reviewFeedbackPreview")).toHaveLength(2);
    expect(second?.requestId).not.toBe(first?.requestId);
  });
});

it("finds text in an older version and focuses its paragraph without opening a comment", async () => {
  using _locale = setup();
  const fake = createFakeResearch(
    reportHandlers(() => reviewFixture(), {
      reportSearch: () =>
        ok({
          truncated: false,
          hits: [
            {
              version: 1,
              round: 1,
              line: 3,
              section: false,
              excerpt: "초안이에요.",
              digest: reportDocumentFixture().version.sha256,
            },
          ],
        }),
    }),
  );
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <CritReportViewer projectId={PROJECT_ID} />
    </ResearchHarness>,
  );
  await screen.getByText("버전별 본문 검색").click();
  await screen.getByRole("searchbox", { name: "보고서 본문 검색" }).fill("초안이에요");
  await screen.getByRole("button", { name: "본문 찾기" }).click();
  await screen.getByRole("button", { name: /1판 · 3행/ }).click();
  expect(fake.inputsOf("reportSearch")).toEqual([
    { projectId: PROJECT_ID, reportId: REPORT_ID, query: "초안이에요" },
  ]);
  await expect
    .element(screen.getByRole("combobox", { name: "검토 회차" }))
    .toHaveTextContent("R1 1판 닫힘");
  await vi.waitFor(() => expect(document.activeElement?.getAttribute("data-line-start")).toBe("3"));
  await expect.element(screen.getByRole("button", { name: "3행에 코멘트" })).toBeDisabled();
});
