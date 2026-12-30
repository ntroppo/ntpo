import { useComposerDraftStore } from "~/composerDraftStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import { BoardResult, ResultSummary } from "../board/BoardResult";
import { parseInterview } from "../study/parseInterview";
import { EnvironmentId, type ResearchStudyState } from "@ntpo/contracts";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { ResearchLiveBoard } from "../board/ResearchLiveBoard";
import { captureBoard, runningStudyStateFixture } from "../shell/researchBoard.testkit";
import { GTProvider } from "gt-react";
import koCatalog from "~/i18n/translations/ko.json";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { StudyView } from "@ntpo/contracts";
import { render } from "../../../test/render";
import "~/index.css";
import {
  createFakeResearch,
  ok,
  reportDocumentFixture,
  PROJECT_ID,
  SHA_A,
  THREAD_ID,
  threadContextFixture,
  reviewFixture,
  researchFails,
} from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { StudyReader } from "./StudyReader";
import { studyViewFixture } from "./studyView.testkit";
import { refreshResources } from "../resource";

it.each(["ko", "en"] as const)(
  "leads with one %s reading of the findings and preserves all passage destinations",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    const ko = locale === "ko";
    const doc = reportDocumentFixture();
    const view = studyViewFixture();
    const fake = createFakeResearch({ reportRead: () => ok({ ...doc, study: view }) });
    const reader = (hitLine?: number) => (
      <ResearchHarness fake={fake}>
        <StudyReader locator={doc.version} hitLine={hitLine} />
      </ResearchHarness>
    );
    await using screen = await render(reader());
    const summary = screen.getByRole("region", { name: ko ? "연구 결과" : "Study findings" });
    await expect.element(summary).toBeVisible();
    const amount = ko
      ? "시간은 6 ms에서 3 ms로 50% 줄었어요."
      : "Time fell by 50%, from 6 ms to 3 ms.";
    expect(summary.element().textContent).toContain(
      `DEMO observation. ${amount} Uncertain sample. Review manifest.`,
    );
    const order = [
      summary,
      screen.getByRole("figure"),
      screen.getByRole("heading", { name: ko ? "평가 기준" : "Evaluation criteria" }),
      screen.getByRole("table"),
      screen.getByText(ko ? "실행 조건" : "Execution conditions", { exact: true }),
    ].map((item) => item.element().getBoundingClientRect().top);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    const { question, interpretation, changes, limitation, next } = view.material;
    for (const [index, text] of [question, interpretation, changes, limitation, next].entries()) {
      await screen.rerender(reader(index + 1));
      expect(document.activeElement?.textContent).toContain(text);
      const article = screen.getByRole("article").element();
      expect(article.textContent?.split(text)).toHaveLength(2);
      if (text === changes) await expect.element(screen.getByText(changes)).toBeVisible();
    }
  },
);

it.each([
  [0, 4, "ms", "Time rose from 0 ms to 4 ms."],
  [99, 96, "%", "Time fell by 3 pp, from 99% to 96%."],
  [-3, -3, "ms", "Time stayed at -3 ms."],
] as const)(
  "reports %s to %s %s without assuming improvement",
  async (from, to, unit, expected) => {
    using _locale = researchLocaleScope("en");
    const doc = reportDocumentFixture();
    const view = studyViewFixture();
    const { comparison } = view.material;
    const fake = createFakeResearch({
      reportRead: () =>
        ok({
          ...doc,
          study: {
            ...view,
            material: {
              ...view.material,
              comparison: {
                ...comparison,
                baseline: { ...comparison.baseline!, value: from, unit },
                condition: { ...comparison.condition!, value: to, unit },
              },
            },
          },
        }),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <StudyReader locator={doc.version} />
      </ResearchHarness>,
    );
    await expect.element(screen.getByRole("region", { name: "Study findings" })).toBeVisible();
    expect(screen.getByRole("article").element().textContent).toContain(expected);
    expect(screen.getByRole("article").element().textContent).not.toMatch(
      /NaN|Infinity|improved|worsened/u,
    );
  },
);

it("keeps a generated measurement in the interpretation without a second reading", async () => {
  using _locale = researchLocaleScope("en");
  const doc = reportDocumentFixture();
  const base = studyViewFixture();
  const interpretation =
    "Baseline 6 → Indexed 3 ms (difference -3). Treat this run's result as provisional until replicated.";
  const study = { ...base, material: { ...base.material, interpretation } };
  const fake = createFakeResearch({ reportRead: () => ok({ ...doc, study }) });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <StudyReader locator={doc.version} />
    </ResearchHarness>,
  );
  const summary = screen.getByRole("region", { name: "Study findings" });
  await expect.element(summary).toBeVisible();
  expect(summary.element().textContent).toBe(
    `${interpretation} Uncertain sample. Review manifest.`,
  );
});

it("keeps a failed check, withheld evidence, replication and held funds visible before expanding conditions", async () => {
  using _locale = researchLocaleScope("ko");
  const doc = reportDocumentFixture();
  const base = studyViewFixture();
  const study: StudyView = {
    ...base,
    comparable: false,
    material: {
      ...base.material,
      replication: "requested",
      checks: [{ name: "단위 확인", status: "failed", evaluator: "v2", source: "a" }],
      sources: [{ ...base.material.sources[0]!, availability: "redacted" }],
      comparison: {
        ...base.material.comparison,
        condition: { ...base.material.comparison.condition!, unit: "s", source: "private-test-id" },
      },
    },
    proposal: {
      ...base.proposal,
      purpose: "replication",
      accounting: "unknown",
      unit: "usd_micros",
      ceiling: 123456,
    },
  };
  const fake = createFakeResearch({ reportRead: () => ok({ ...doc, study }) });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <StudyReader locator={doc.version} />
    </ResearchHarness>,
  );
  for (const text of [
    "실패한 검사: 단위 확인",
    "비공개",
    "출처 누락",
    "재현 실험을 요청했어요",
    "실행 미확인 · 예약 유지",
  ]) {
    await expect.element(screen.getByText(text, { exact: false })).toBeVisible();
  }
  expect(screen.getByRole("article").element().textContent).not.toMatch(/50%|private-test-id/u);
  expect(screen.getByRole("figure").query()).toBeNull();
  await screen.getByText("실행 조건", { exact: true }).click();
  await expect.element(screen.getByText("0.123456 USD")).toBeVisible();
});

it("reads exact evidence in a keyboard-accessible dialog, returns focus and clears previously visible evidence on denial", async () => {
  using _locale = researchLocaleScope("en");
  const doc = reportDocumentFixture();
  const view = studyViewFixture();
  let revoked = false;
  const fake = createFakeResearch({
    reportRead: (q) =>
      revoked
        ? researchFails("not_found")
        : ok({
            ...doc,
            study: { ...view, evidenceText: q.study?.evidence ? "Exact synthetic source" : null },
          }),
  });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <StudyReader locator={doc.version} />
    </ResearchHarness>,
  );
  await expect
    .element(screen.getByRole("table", { name: "Measurements and sources" }))
    .toBeVisible();
  const conditions = screen.getByText("Execution conditions", { exact: true });
  const ceiling = screen.getByText("5 ms of CPU time");
  await expect.element(screen.getByText("Source missing")).toBeVisible();
  await expect.element(ceiling).not.toBeVisible();
  expect(screen.getByRole("article").element().textContent).not.toContain(SHA_A);
  await conditions.click();
  await expect.element(ceiling).toBeVisible();
  for (const value of ["v1", "code", "inputs"]) {
    await expect.element(screen.getByText(value, { exact: true })).toBeVisible();
  }
  await conditions.click();
  await expect.element(ceiling).not.toBeVisible();
  expect(fake.inputsOf("reportRead").some((q) => q.study?.evidence)).toBe(false);
  const toggle = screen.getByRole("button", { name: "Open baseline source" });
  (toggle.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Exact synthetic source")).toBeVisible();
  expect(page.getByRole("dialog").element().textContent).toContain(SHA_A);
  expect(fake.inputsOf("reportRead").at(-1)?.study?.evidence).toEqual({
    id: "a",
    attempt: "test-attempt",
    digest: SHA_A,
    reportDigest: SHA_A,
  });
  await userEvent.keyboard("{Escape}");
  await expect.element(toggle).toHaveFocus();
  revoked = true;
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByText("This revision is unavailable.")).toBeVisible();
  await expect.element(screen.getByRole("table")).not.toBeInTheDocument();
  await expect.element(page.getByText("Exact synthetic source")).not.toBeInTheDocument();
});

it.each([
  [
    "cpu_ms",
    "CPU 시간은 측정값이에요. 사용 예산은 CPU 시간과 예약액 중 작은 값만 차감해요. CPU 예약을 초과해도 남은 예산이 있을 수 있어요.",
  ],
  [
    "usd_micros",
    "CPU 시간(ms)은 측정값이며 예약·사용·남은 예산(usd_micros)은 통화 회계 값이에요. CPU 시간을 통화로 환산하지 않아요. 실행 종료 시 예약액을 전액 사용 처리하며, 통화 예산에는 예약 초과가 아닌 잔액 소진만 있어요.",
  ],
] as const)(
  "explains %s evidence accounting without converting the recorded values",
  async (unit, notice) => {
    using _locale = researchLocaleScope("ko");
    const doc = reportDocumentFixture();
    const base = studyViewFixture();
    const evidence = `선언한 명령의 CPU 시간 200 ms · 예약 90 ${unit} · 앱 예산 한도, 물리적 제한 아님`;
    const view = {
      ...base,
      proposal: { ...base.proposal, unit },
      material: {
        ...base.material,
        sources: [{ ...base.material.sources[0]!, id: "ev-budget", name: "예산 사용" }],
      },
    };
    const fake = createFakeResearch({
      reportRead: (q) =>
        ok({ ...doc, study: { ...view, evidenceText: q.study?.evidence ? evidence : null } }),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <StudyReader locator={doc.version} />
      </ResearchHarness>,
    );
    await screen.getByText("예산 사용", { exact: true }).click();
    await expect.element(screen.getByText(evidence, { exact: true })).toBeVisible();
    await expect.element(screen.getByText(notice, { exact: true })).toBeVisible();
  },
);

it.each([
  ["재현 확인: 같은 조건을 한 번 더 측정", "여기서 마무리하고 보고서 확정", null],
  ["여기서 마무리하고 보고서 확정", "예산을 다시 정해 새 연구로 시작", null],
  [
    "재현 확인: 같은 조건을 한 번 더 측정",
    "새 조건: 허용 장비에서 같은 비교",
    "여기서 마무리하고 보고서 확정",
  ],
])("lists the actual next decision choices: %s / %s", async (first, second, third) => {
  using _locale = researchLocaleScope("ko");
  const doc = reportDocumentFixture();
  const base = studyViewFixture();
  const view = {
    ...base,
    material: { ...base.material, next: "다음 결정 대기: 재현 확인, 새 조건, 마무리 중 선택" },
  };
  let closed = false;
  const labels = third === null ? [first, second] : [first, second, third];
  const option = (id: string, label: string) => ({
    id,
    label,
    rationale: "",
    resourceImpact: "예산 사용 없음",
    uncertainty: "",
    recommended: false,
    evidenceRef: null,
    purpose: "exploration" as const,
    amount: 0,
    targetId: "local",
    commandOverride: null,
    conditionLabel: "wrap-up",
  });
  const fake = createFakeResearch({
    reportRead: () => ok({ ...doc, study: view }),
    studyStateGet: () =>
      ok({
        study: null,
        account: null,
        coordinator: { mode: "local", status: "active", epoch: 1, message: "" },
        targets: [],
        runs: [],
        latestReportId: doc.version.reportId,
        questionV2Supported: true,
        questions: [
          {
            id: "next",
            studyId: "study",
            projectId: PROJECT_ID,
            authorityId: "authority",
            kind: "next_step",
            question: "다음 선택",
            summary: "",
            options: labels.map((label, index) => option(`o${index + 1}`, label)),
            status: closed ? "confirmed" : "open",
            chosenOptionId: null,
            freeTextAnswer: null,
            challengeId: null,
            proposalDigest: null,
            grantId: null,
            reservedAmount: null,
            createdAt: 1000,
            updatedAt: 1000,
          },
        ],
      }),
  });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <StudyReader locator={doc.version} />
    </ResearchHarness>,
  );
  const choices = screen.getByRole("list", { name: "현재 다음 단계 선택지" });
  await expect.element(choices).toBeVisible();
  expect(
    choices
      .getByRole("listitem")
      .all()
      .map((item) => item.element().textContent),
  ).toEqual(labels);
  await expect.element(screen.getByText(view.material.next)).not.toBeInTheDocument();
  closed = true;
  await refreshResources(fake.calls, `study:${PROJECT_ID}`);
  await expect.element(choices).not.toBeInTheDocument();
  await expect
    .element(screen.getByText("이 보고서에 연결된 열린 결정 카드가 없어요."))
    .toBeVisible();
});

it("keeps Korean report words and measured quantities on one line without changing raw provenance", async () => {
  using _locale = researchLocaleScope("ko");
  const doc = reportDocumentFixture();
  const base = studyViewFixture();
  const view = {
    ...base,
    material: {
      ...base.material,
      question: "반복 횟수를 줄이면 실행 시간이 짧아진다",
      changes: "후속 탐색 자동 실행: 34 ms",
    },
  };
  const fake = createFakeResearch({ reportRead: () => ok({ ...doc, study: view }) });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <div style={{ width: 300 }}>
        <StudyReader locator={doc.version} />
      </div>
    </ResearchHarness>,
  );
  await expect.element(screen.getByRole("article")).toBeVisible();
  const heading = screen.getByRole("heading", { name: view.material.question }).element();
  expect(getComputedStyle(heading).wordBreak).toBe("keep-all");
  await screen.getByText("실행 조건", { exact: true }).click();
  const quantity = screen.getByText("34 ms", { exact: true }).element();
  expect(getComputedStyle(quantity).whiteSpace).toBe("nowrap");
});

it("localizes generated provenance descriptions while preserving parser versions, hashes and evidence IDs", async () => {
  using _locale = researchLocaleScope("ko");
  const doc = reportDocumentFixture();
  const base = studyViewFixture();
  const baseline = {
    ...base.material.comparison.baseline!,
    evaluator: "ntpo stdout metric parser v1",
    inputVersion: "isolated empty workspace",
    codeVersion: "recipe 918541ad66d6671e",
    source: "ev-baseline",
  };
  const view = {
    ...base,
    material: {
      ...base.material,
      comparison: {
        ...base.material.comparison,
        baseline,
        condition: {
          ...baseline,
          condition: "Indexed",
          evaluator: "parser-custom:v3",
          source: "ev-condition",
        },
      },
      sources: ["ev-baseline", "ev-condition", "ev-execution"].map((id, index) => ({
        ...base.material.sources[0]!,
        id,
        name: "출처 " + index,
      })),
      checks: [
        {
          name: "실행 근거",
          status: "passed" as const,
          evaluator: "ntpo automatic study check v1",
          source: "ev-execution",
        },
      ],
    },
  };
  const fake = createFakeResearch({ reportRead: () => ok({ ...doc, study: view }) });
  await using screen = await render(
    <GTProvider locale="ko" translations={{ ko: koCatalog }}>
      <ResearchHarness fake={fake}>
        <StudyReader locator={doc.version} />
      </ResearchHarness>
    </GTProvider>,
  );
  await screen.getByText("실행 조건", { exact: true }).click();
  await expect
    .element(screen.getByText("ntpo 표준 출력 지표 파서 v1", { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByText("격리된 빈 작업 공간", { exact: true }).first())
    .toBeVisible();
  await expect.element(screen.getByText("ntpo 자동 연구 검사 v1", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByText("ntpo 표준 출력 지표 파서 v1", { exact: true }))
    .toHaveAttribute("data-study-provenance", "ntpo stdout metric parser v1");
  await expect.element(screen.getByText("parser-custom:v3", { exact: true })).toBeVisible();
  await expect.element(screen.getByText(/recipe 918541ad66d6671e/).first()).toBeVisible();
  for (const source of view.material.sources) {
    await screen.getByRole("button", { name: source.name }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("출처 정보").click();
    await expect.element(dialog.getByText(new RegExp(source.id, "u"))).toBeVisible();
    await userEvent.keyboard("{Escape}");
  }
  await userEvent.hover(screen.getByText("ntpo 표준 출력 지표 파서 v1", { exact: true }));
  await expect
    .element(page.getByText("ntpo stdout metric parser v1", { exact: true }))
    .toBeVisible();
});

it("shows a report verdict above one comparison and a trend when returning from study settings", async () => {
  using _locale = researchLocaleScope("ko");
  const base = studyViewFixture();
  const doc = reportDocumentFixture({ studyAvailable: true });
  const data = runningStudyStateFixture();
  const study: ResearchStudyState = {
    ...data,
    study: {
      ...data.study!,
      metric: "Time",
      hypothesis: "인덱스로 검색 시간이 짧아진다",
      status: "completed",
    },
    latestReportId: doc.version.reportId,
    questions: [],
    runs: [3, 4].map((n, i) => ({
      ...data.runs[0]!,
      status: "completed",
      execution: "completed",
      runId: "sample" + i,
      unit: "ms",
      startedAt: 5000 - i * 1000,
      baselineValue: 6,
      conditionValue: n,
    })),
  };
  const view: StudyView = {
    ...base,
    assessment: "supported",
    material: {
      ...base.material,
      question: "인덱스가 검색 시간을 줄였을까?",
      checks: [{ name: "실행 근거", status: "passed", evaluator: "v1", source: "a" }],
    },
  };
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
    studyStateGet: () => ok(study),
    reportList: () => ok({ reports: [doc.version] }),
    reviewGet: () => ok(reviewFixture()),
    reportRead: () => ok({ ...doc, study: view }),
  });
  const root = document.documentElement;
  const dark = root.classList.contains("dark");
  root.classList.add("dark");
  const thread = scopeThreadRef(EnvironmentId.make("results"), THREAD_ID);
  const panels = useRightPanelStore.getState();
  const drafts = useComposerDraftStore.getState();
  panels.open(thread, "research");
  panels.setMaximized(thread, true);
  drafts.setPrompt(thread, "작성 중인 생각");
  const transfer = vi.fn(async ({ method }: { method: string; input: Record<string, unknown> }) => {
    if (method === "projects.home") return { ok: true, data: [], revision: 0 };
    if (method === "imports.preview") return { ok: true, data: { id: "local-1" }, revision: 0 };
    return { ok: false, code: "REVISION_CONFLICT" };
  });
  vi.stubGlobal("reviewBridge", { call: transfer });
  await page.viewport(1100, 1160);
  try {
    await using screen = await render(
      <div className="[&>div]:w-full" style={{ width: "calc(100vw - 32px)" }}>
        <ResearchHarness fake={fake}>
          <div className="flex h-[94vh] min-w-0 flex-col">
            <ResearchLiveBoard threadRef={thread} projectId={PROJECT_ID} />
          </div>
        </ResearchHarness>
      </div>,
    );
    const summary = screen.getByRole("region", { name: "결과 요약" });
    await expect.element(summary.getByText("가설 지지")).toBeVisible();
    await expect.element(summary.getByText("-50%")).toBeVisible();
    await expect.element(summary.getByText("검사 1/1 통과")).toBeVisible();
    await expect.element(screen.getByRole("figure", { name: "라운드별 측정 추이" })).toBeVisible();
    await captureBoard("result");
    await expect.element(summary.getByText("인덱스로 검색 시간이 짧아진다")).toBeVisible();
    await expect.element(summary.getByText("데모 · 합성 연구 데이터")).toBeVisible();
    await expect.element(summary.getByText("동일한 입력 조건 · 시간")).toBeVisible();
    await expect.element(screen.getByText("Uncertain sample")).toBeVisible();
    await expect.element(screen.getByText("Review manifest")).toBeVisible();
    const comparison = screen.getByRole("figure", { name: "측정값 비교 차트" });
    expect(comparison.query()).toBeNull();
    const suggestion = summary.getByRole("region", { name: "다음 실험" });
    const next = suggestion.getByRole("button", { name: "대화에서 초안 보기" });
    await expect.element(suggestion.getByText("Review manifest")).toBeVisible();
    await expect.element(screen.getByText("AI 해석")).toBeVisible();
    await expect.element(screen.getByText("New condition")).not.toBeVisible();
    const order = [
      summary.getByText("가설 지지"),
      summary.getByText("DEMO observation"),
      summary.getByText("Uncertain sample"),
      summary.getByRole("figure", { name: "라운드별 측정 추이" }),
      summary.getByText("현재 비교", { exact: true }),
      summary.getByText("Review manifest"),
      next,
    ].map((node) => node.element().getBoundingClientRect().top);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    await summary.getByText("현재 비교", { exact: true }).click();
    await expect.element(comparison.getByText("인덱스 적용")).toBeVisible();
    expect(screen.getByRole("button", { name: "비교 차트 선택" }).query()).toBeNull();
    await comparison.getByText("인덱스 적용").click();
    expect(screen.getByRole("group", { name: "선택한 차트" }).query()).toBeNull();
    expect(drafts.getComposerDraft(thread)?.prompt).toBe("작성 중인 생각");
    await screen.getByText("측정 원본과 출처").click();
    const table = screen.getByRole("table", { name: "측정값과 출처" });
    await expect.element(table.getByText("Indexed")).toBeVisible();
    await screen.getByText("측정 원본과 출처").click();
    const review = screen.getByRole("button", { name: "정밀 검토" });
    expect(review.query()).toBeNull();
    await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
    await page.getByRole("menuitemcheckbox", { name: "보고서 도구" }).click();
    await expect.element(screen.getByRole("button", { name: "새 검토 회차 시작" })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "버전별 본문 검색" })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "원문·인라인 코멘트" })).toBeVisible();
    await review.click();
    await expect.poll(() => transfer.mock.calls.length).toBe(3);
    const files = transfer.mock.calls[1]?.[0].input;
    expect(files?.text).toBe(doc.markdown);
    expect(String(files?.csv)).toContain("baseline,6,");
    expect(JSON.parse(String(files?.manifest))).toMatchObject({
      executionAuthorized: false,
      report: { sha256: doc.version.sha256 },
      metrics: [
        { source: { record: 2, column: 2 }, value: 6 },
        { source: { record: 3, column: 2 }, value: 3 },
      ],
    });
    expect(transfer.mock.calls[2]?.[0]).toMatchObject({
      method: "imports.commit",
      input: {
        handle: "local-1",
        linkedProjectId: doc.version.projectId,
        linkedEnvironmentId: "results",
        linkedStudyId: study.study?.studyId,
      },
    });
    await expect.element(screen.getByRole("alert").last()).toBeVisible();
    await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
    await page.getByRole("menuitemcheckbox", { name: "보고서 도구" }).click();
    await next.click();
    expect(
      useRightPanelStore.getState().byThreadKey[scopedThreadKey(thread)]?.maximized,
    ).toBeFalsy();
    const prompt = drafts.getComposerDraft(thread)?.prompt;
    for (const text of [
      "작성 중인 생각",
      study.study!.hypothesis,
      "가설 지지",
      "6 → 3 ms",
      "-50%",
      "1/1",
      "다음 실험 후보를 제안해 주세요.",
      view.material.limitation,
      "서로 다른 실험 후보 3개",
      "타당한 후보가 적으면 2개",
      "하나를 고르기 전에는 설계, 저장, 승인, 실행을 하지 마세요.",
      "선택 후에도 실행에는 제 별도 승인이 필요해요.",
      "1. 2. 3.",
      "짧은 제목 - 바꿀 조건과 가설 판단 기준",
    ])
      expect(prompt).toContain(text);
    expect(prompt).toContain("연구 기록 · " + study.study?.studyId + " / " + doc.version.reportId);
    expect(prompt?.split("\n").at(-1)).toBe("어떤 실험을 다음으로 진행할까요?");
    expect(parseInterview(prompt ?? "")).toBeNull();
    await next.click();
    expect(drafts.getComposerDraft(thread)?.prompt).toBe(prompt);
    expect(fake.inputsOf("studyConfigure")).toHaveLength(0);
    await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
    expect(page.getByRole("menuitem", { name: "기록 · 근거" }).query()).toBeNull();
    await page.getByRole("menuitem", { name: "연구 설정" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "연구 관리" }).click();
    await expect
      .element(page.getByRole("dialog").getByRole("button", { name: "가설 분기" }))
      .toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("figure", { name: "측정값 비교 차트" }).all()).toHaveLength(1);
    expect(screen.getByRole("figure", { name: "라운드별 측정 추이" }).all()).toHaveLength(1);
  } finally {
    vi.unstubAllGlobals();
    drafts.clearComposerContent(thread);
    useRightPanelStore.setState(panels, true);
    root.classList.toggle("dark", dark);
  }
});

it("keeps an inconclusive verdict with a zero baseline and omits incompatible changes", async () => {
  const base = studyViewFixture();
  const comparison = base.material.comparison;
  const state = runningStudyStateFixture();
  const summary = (compatible: boolean) => (
    <ResultSummary
      ko
      state={state}
      view={{
        ...base,
        material: {
          ...base.material,
          comparison: {
            ...comparison,
            compatible,
            baseline: { ...comparison.baseline!, value: 0 },
          },
        },
      }}
    />
  );
  await using screen = await render(summary(true));
  await expect.element(screen.getByText("보류")).toBeVisible();
  await expect.element(screen.getByText("변화율 계산 불가")).toBeVisible();
  await screen.rerender(summary(false));
  await expect.element(screen.getByText("비교 가능한 측정값이 없어요.")).toBeVisible();
  expect(screen.getByText(/%/).all()).toHaveLength(0);
});

it.each([
  ["ko", 88, 91, "+3 %p"],
  ["ko", 88.9, 88.7, "-0.2 %p"],
  ["en", 0, 3.5, "+3.5 pp"],
] as const)(
  "uses percentage points for %s results from %s to %s in both the board and draft",
  async (locale, from, to, change) => {
    const ko = locale === "ko";
    const base = studyViewFixture();
    const { comparison } = base.material;
    const view = {
      ...base,
      material: {
        ...base.material,
        comparison: {
          ...comparison,
          baseline: { ...comparison.baseline!, metric: "Accuracy", unit: "%", value: from },
          condition: { ...comparison.condition!, metric: "Accuracy", unit: "%", value: to },
        },
      },
    };
    let draft = "";
    await using screen = await render(
      <ResultSummary
        ko={ko}
        view={view}
        state={runningStudyStateFixture()}
        onNextRound={(prompt) => {
          draft = prompt;
        }}
      />,
    );
    await screen
      .getByRole("button", { name: ko ? "대화에서 초안 보기" : "View draft in chat" })
      .click();
    const values = from + "% → " + to + "%";
    expect(draft).toContain(values + " (" + change + ")");
    await expect.element(screen.getByText(values)).toBeVisible();
    await expect.element(screen.getByText(change)).toBeVisible();
  },
);

it.each([
  ["Awaiting more data.", "Changed prompt.", "Awaiting more data."],
  ["Only one trial.", "Only one trial.", "Only one trial."],
  ["", "Only the prompt changed.", "Only the prompt changed."],
  ["No difference.", "", "No difference."],
])(
  "keeps a held finding neutral and unique: %s / %s",
  async (interpretation, changes, expected) => {
    using _locale = researchLocaleScope("en");
    const doc = reportDocumentFixture({ studyAvailable: true });
    const base = studyViewFixture();
    const study = { ...base, material: { ...base.material, interpretation, changes } };
    const state = { ...runningStudyStateFixture(), latestReportId: doc.version.reportId };
    const fake = createFakeResearch({ reportRead: () => ok({ ...doc, study }) });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <BoardResult value={{ target: null, state }}>
          <StudyReader locator={doc.version} current hitLine={interpretation ? 2 : 3} />
        </BoardResult>
      </ResearchHarness>,
    );
    await expect.element(screen.getByText(expected)).toBeVisible();
    expect(document.activeElement?.textContent).toContain(expected);
    expect(document.activeElement?.textContent).not.toContain("→");
    expect(screen.getByRole("article").element().textContent?.split(expected)).toHaveLength(2);
  },
);

it("leads with the current comparison when older runs cannot be compared and keeps passage links", async () => {
  using _locale = researchLocaleScope("en");
  const doc = reportDocumentFixture({ studyAvailable: true });
  const data = runningStudyStateFixture();
  const run = {
    ...data.runs[0]!,
    status: "completed" as const,
    execution: "completed" as const,
    baselineValue: 6,
    conditionValue: 3,
    unit: "ms",
  };
  const state: ResearchStudyState = {
    ...data,
    study: { ...data.study!, metric: "Time", status: "completed" },
    latestReportId: doc.version.reportId,
    runs: [
      run,
      { ...run, runId: "different-unit", unit: "%" },
      { ...run, runId: "missing", baselineValue: null },
    ],
  };
  const fake = createFakeResearch({ reportRead: () => ok({ ...doc, study: studyViewFixture() }) });
  const target = document.createElement("div");
  document.body.append(target);
  try {
    const reader = (hitLine: number, current = true) => (
      <ResearchHarness fake={fake}>
        <BoardResult value={{ target, state, onNextRound: vi.fn() }}>
          <StudyReader locator={doc.version} current={current} hitLine={hitLine} />
        </BoardResult>
      </ResearchHarness>
    );
    await using screen = await render(reader(4));
    const summary = page.getByRole("region", { name: "Result summary" });
    const chart = summary.getByRole("figure", { name: "Measured comparison chart" });
    await expect.element(chart).toBeVisible();
    expect(
      summary.getByRole("figure", { name: "Multi-run metric progression" }).query(),
    ).toBeNull();
    const limitation = summary.getByText("Uncertain sample");
    expect(limitation.element().getBoundingClientRect().top).toBeLessThan(
      chart.element().getBoundingClientRect().top,
    );
    expect(document.activeElement?.textContent).toContain("Uncertain sample");
    await screen.rerender(reader(5));
    expect(document.activeElement?.textContent).toContain("Review manifest");
    await screen.rerender(reader(3));
    expect(document.activeElement?.textContent).toContain("New condition");
    await expect.element(page.getByRole("article").getByText("New condition")).toBeVisible();
    await screen.rerender(reader(2, false));
    expect(summary.query()).toBeNull();
    await expect
      .element(
        screen.getByRole("article").getByRole("figure", { name: "Measured comparison chart" }),
      )
      .toBeVisible();
    expect(document.activeElement?.textContent).toContain("DEMO observation");
  } finally {
    target.remove();
  }
});

it.each(["ko", "en"] as const)(
  "explains an unavailable %s comparison once while retaining failed checks and source rows",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    const ko = locale === "ko";
    const base = studyViewFixture();
    const doc = reportDocumentFixture({ studyAvailable: true });
    const state = { ...runningStudyStateFixture(), latestReportId: doc.version.reportId };
    const target = document.createElement("div");
    document.body.append(target);
    let view: StudyView = { ...base, comparable: false };
    const fake = createFakeResearch({ reportRead: () => ok({ ...doc, study: view }) });
    const reader = (current: boolean, key: string) => (
      <ResearchHarness fake={fake}>
        <BoardResult value={{ state, target }}>
          <StudyReader key={key} current={current} locator={doc.version} />
        </BoardResult>
      </ResearchHarness>
    );
    try {
      await using screen = await render(reader(true, "board"));
      const summary = page.getByRole("region", { name: ko ? "결과 요약" : "Result summary" });
      const unavailable = ko ? "측정값을 비교할 수 없음" : "Measurements are not comparable";
      await expect
        .element(
          summary.getByText(ko ? "비교 가능한 측정값이 없어요." : "No comparable measurements."),
        )
        .toBeVisible();
      expect(summary.getByText(unavailable).query()).toBeNull();
      await expect.element(summary.getByRole("table").getByText("Indexed")).toBeVisible();
      await screen.rerender(reader(false, "report"));
      await expect
        .element(screen.getByRole("note"))
        .toHaveTextContent((ko ? "평가하지 않은 이유: " : "Not assessed because: ") + unavailable);
      expect(screen.getByRole("figure").query()).toBeNull();
      expect(screen.getByRole("article").element().textContent).not.toContain("50%");
      await expect.element(screen.getByRole("table").getByText("Indexed")).toBeVisible();
      view = {
        ...view,
        material: {
          ...view.material,
          checks: [{ name: "units", status: "failed", evaluator: "v1", source: "a" }],
        },
      };
      await screen.rerender(reader(true, "failed"));
      await expect
        .element(summary.getByRole("note"))
        .toHaveTextContent(ko ? "실패한 검사: units" : "Failed checks: units");
    } finally {
      target.remove();
    }
  },
);

it("opens the evidence behind a contradicted mean from the report and flags it on the board", async () => {
  using _locale = researchLocaleScope("en");
  const doc = reportDocumentFixture({ studyAvailable: true });
  const base = studyViewFixture();
  const { comparison } = base.material;
  const view: StudyView = {
    ...base,
    material: {
      ...base.material,
      comparison: {
        ...comparison,
        baseline: { ...comparison.baseline!, samples: [8, 10], sampleCount: 2 },
      },
    },
  };
  const fake = createFakeResearch({
    reportRead: (q) =>
      ok({ ...doc, study: { ...view, evidenceText: q.study?.evidence ? "elapsed 8, 10" : null } }),
  });
  const state = { ...runningStudyStateFixture(), latestReportId: doc.version.reportId };
  const target = document.createElement("div");
  document.body.append(target);
  try {
    const reader = (current: boolean) => (
      <ResearchHarness fake={fake}>
        <BoardResult value={{ target, state }}>
          <StudyReader locator={doc.version} current={current} />
        </BoardResult>
      </ResearchHarness>
    );
    await using screen = await render(reader(false));
    await screen.getByRole("button", { name: "Inspect: Open baseline source" }).click();
    const dialog = page.getByRole("dialog", { name: "Open baseline source" });
    await expect.element(dialog.getByText("elapsed 8, 10")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    await screen.rerender(reader(true));
    const badge = page.getByRole("group", { name: "Verification summary" });
    await expect.element(badge.getByText("Contradicted 1")).toBeVisible();
    const reliability = page.getByRole("region", { name: "Reliability and interpretation" });
    await expect
      .element(reliability.getByText("Baseline mean: reported 6 ms", { exact: false }))
      .toBeVisible();
  } finally {
    target.remove();
  }
});

it("opens a conflicting run from the board's verification details and closes it with Escape", async () => {
  using _locale = researchLocaleScope("en");
  const doc = reportDocumentFixture({ studyAvailable: true });
  const base = studyViewFixture();
  const view: StudyView = {
    ...base,
    assessment: "supported",
    material: { ...base.material, synthetic: false },
  };
  const fake = createFakeResearch({ reportRead: () => ok({ ...doc, study: view }) });
  const running = runningStudyStateFixture();
  const run = {
    ...running.runs[0]!,
    status: "completed" as const,
    execution: "completed" as const,
    baselineValue: 6,
    conditionValue: 3,
    unit: "ms",
  };
  const state: ResearchStudyState = {
    ...running,
    study: { ...running.study!, metric: "Time" },
    latestReportId: doc.version.reportId,
    runs: [
      run,
      // Recorded in seconds, so it also shows that a convertible unit is compared and not dropped.
      {
        ...run,
        runId: "run_2",
        conditionLabel: "Cold cache",
        baselineValue: 0.0625,
        conditionValue: 0.125,
        unit: "s",
        startedAt: 2000,
      },
    ],
  };
  const target = document.createElement("div");
  document.body.append(target);
  try {
    await using _screen = await render(
      <ResearchHarness fake={fake}>
        <BoardResult value={{ target, state }}>
          <StudyReader locator={doc.version} current />
        </BoardResult>
      </ResearchHarness>,
    );
    const badge = page.getByRole("group", { name: "Verification summary" });
    await expect.element(badge.getByText("1 run disagrees with the verdict")).toBeVisible();
    const toggle = badge.getByRole("button", { name: "Verification details" });
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    const callout = badge.getByRole("group", { name: "Check these first" });
    await callout.getByRole("button", { name: "Cold cache 62.5 → 125 ms" }).click();
    const dialog = page.getByRole("dialog", { name: "Cold cache" });
    await expect.element(dialog.getByText("0.125 s")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    await toggle.click();
    await expect.element(callout).not.toBeInTheDocument();
  } finally {
    target.remove();
  }
});
