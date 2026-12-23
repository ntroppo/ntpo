import "~/index.css";
import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, type ResearchStudyEntry } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import {
  cardFixture,
  compassFixture,
  createFakeResearch,
  evidenceFixture,
  ok,
  PROJECT_ID,
  reportDocumentFixture,
  reviewFixture,
  THREAD_ID,
  threadContextFixture,
} from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { reviewedStudyFixture } from "../shell/researchBoard.testkit";
import { readPosition, writePosition } from "../shell/readingPosition";
import { studyKey } from "../study/studyNavigation";
import { ResearchLiveBoard } from "./ResearchLiveBoard";

function result(name: string, journal: ResearchStudyEntry[]) {
  const doc = reportDocumentFixture();
  const threadRef = scopeThreadRef(EnvironmentId.make(name), THREAD_ID);
  const state = { ...reviewedStudyFixture(), latestReportId: doc.version.reportId, journal };
  const card = cardFixture({
    options: cardFixture().options.map((option, i) =>
      i === 0 ? { ...option, evidenceRef: { type: "evidence", evidenceId: "rev_run" } } : option,
    ),
  });
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
    studyStateGet: () => ok(state),
    reportList: () => ok({ reports: [doc.version] }),
    reviewGet: () => ok(reviewFixture()),
    reportRead: () => ok(doc),
    reviewFeedbackHistory: () => ok([]),
    compassGet: () => ok(compassFixture()),
    inboxList: () => ok({ cards: [card] }),
    evidenceList: () => ok({ evidence: [evidenceFixture()] }),
  });
  return {
    fake,
    threadRef,
    board: (
      <div className="[&>div]:w-full">
        <ResearchHarness fake={fake}>
          <div className="flex h-dvh min-w-0 flex-col">
            <ResearchLiveBoard threadRef={threadRef} projectId={PROJECT_ID} />
          </div>
        </ResearchHarness>
      </div>
    ),
  };
}

it.each(["ko", "en"] as const)(
  "keeps saved %s history under results and technical run details in settings",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    const ko = locale === "ko";
    await page.viewport(ko ? 320 : 896, 720);
    const note = ko
      ? "첫 요청은 캐시가 비어 있어 따로 측정했다."
      : "The first request used an empty cache.";
    const { board, fake } = result("history-" + locale, [
      {
        entryId: "saved",
        kind: "observation",
        text: note,
        runId: "run_1",
        createdAt: 1765764000000,
      },
      { entryId: "pinned", kind: "pin", text: "pin", createdAt: 1765765000000 },
    ]);
    await using screen = await render(board);
    const body = screen.getByText("온도 4가 가장 높아요.");
    await expect.element(body).toBeVisible();
    const summary = screen.getByText(ko ? "연구 기록" : "Study history", { exact: true });
    await expect.element(summary).toBeVisible();
    expect(summary.element().getBoundingClientRect().top).toBeGreaterThan(
      body.element().getBoundingClientRect().bottom,
    );
    const entries = screen.getByRole("region", { name: ko ? "저장된 기록" : "Saved entries" });
    expect(entries.query()).toBeNull();
    summary.element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(entries.getByText(note)).toBeVisible();
    expect(entries.getByRole("listitem").all()).toHaveLength(1);
    expect(entries.element().scrollWidth).toBeLessThanOrEqual(entries.element().clientWidth);
    expect(screen.container.querySelector("[data-run-id]")).toBeNull();
    await screen
      .getByRole("button", { name: ko ? "연구 도구 더보기" : "More study tools" })
      .click();
    expect(
      page.getByRole("menuitem", { name: ko ? "기록 · 근거" : "Records & evidence" }).query(),
    ).toBeNull();
    await page.getByRole("menuitem", { name: ko ? "연구 설정" : "Study settings" }).click();
    const settings = page.getByRole("dialog");
    await settings.getByText(ko ? "실행 기록" : "Experiment runs", { exact: true }).click();
    await expect.element(settings.getByText(ko ? "기술 정보" : "Technical details")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(entries.getByText(note)).toBeVisible();
    await summary.click();
    expect(entries.query()).toBeNull();
    expect(fake.inputsOf("studyEntryAdd")).toHaveLength(0);
  },
);

it("omits empty history and takes the review shortcut directly to a saved evidence snapshot", async () => {
  using _locale = researchLocaleScope("ko");
  const { board, fake } = result("evidence-review", [
    { entryId: "saved", kind: "archive", text: "보관", createdAt: 100 },
  ]);
  await using screen = await render(board);
  await expect.element(screen.getByText("온도 4가 가장 높아요.")).toBeVisible();
  expect(screen.getByText("연구 기록", { exact: true }).query()).toBeNull();
  await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
  await page.getByRole("menuitem", { name: "검토 · 코멘트" }).click();
  const review = page.getByRole("dialog");
  const evidence = review.getByRole("region", { name: "관측 근거" });
  await expect.element(evidence.getByText("시드 3개 기준")).toBeVisible();
  await review.getByRole("button", { name: "근거 보기 · 관측 근거" }).click();
  await expect.element(evidence.getByRole("listitem")).toHaveFocus();
  expect(evidence.getByRole("textbox").query()).toBeNull();
  await expect
    .element(evidence.getByRole("button", { name: "이 대화의 최근 실행 연결" }))
    .toBeVisible();
  expect(fake.inputsOf("evidenceLinkRun")).toHaveLength(0);
  expect(fake.inputsOf("cardSelect")).toHaveLength(0);
});

it("opens the selected run and linked evidence inline when coming from Home", async () => {
  using _locale = researchLocaleScope("en");
  const { board, threadRef } = result("history-from-home", []);
  const key = studyKey(scopedThreadKey(threadRef), PROJECT_ID);
  const selection = "study:" + key;
  const pane = "pane:" + JSON.stringify([key, "study_1"]);
  const previous = [readPosition(selection), readPosition(pane)] as const;
  try {
    writePosition(selection, JSON.stringify({ id: "study_1", run: "run_1" }));
    writePosition(pane, "evidence");
    await using screen = await render(board);
    await expect
      .element(screen.getByRole("region", { name: "Observed evidence" }).getByText("시드 3개 기준"))
      .toBeVisible();
    expect(
      screen.container.querySelector("[data-run-id=run_1]")?.getAttribute("aria-current"),
    ).toBe("true");
    expect(page.getByRole("dialog").query()).toBeNull();
  } finally {
    writePosition(selection, previous[0]);
    writePosition(pane, previous[1]);
  }
});
