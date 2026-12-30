import type { ResearchStudyRun, StudyView } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { render, type Screen } from "../../../test/render";
import { ResultSummary } from "../board/BoardResult";
import { runningStudyStateFixture } from "../shell/researchBoard.testkit";
import { VerificationProtocolBadge, VerificationProtocolPanel } from "./VerificationProtocolPanel";

const measure = {
  condition: "baseline",
  metric: "p95_ms",
  unit: "ms",
  value: 100,
  sampleCount: 5,
  samples: [95, 98, 100, 102, 105],
  evaluator: "ntpo",
  inputVersion: "worktree",
  codeVersion: "v1",
  source: "ev-b",
};
const source = { attempt: "a1", digest: "d".repeat(64), availability: "available" };

function viewWith(material: object = {}, condition: object = {}) {
  return {
    material: {
      question: "배치 처리로 p95 지연이 줄어들까요?",
      comparison: {
        compatible: true,
        explanation: "same",
        baseline: measure,
        condition: {
          ...measure,
          condition: "batched",
          value: 72,
          samples: [69, 71, 72, 73, 75],
          source: "ev-c",
          ...condition,
        },
      },
      checks: [{ name: "지표 기록", evaluator: "ntpo", status: "passed", source: "ev-c" }],
      sources: [
        { ...source, id: "ev-b", name: "Baseline log" },
        { ...source, id: "ev-c", name: "Condition log" },
      ],
      ...material,
    },
  } as unknown as StudyView;
}

const countsOf = (screen: Screen) =>
  Object.fromEntries(
    [...screen.container.querySelectorAll<HTMLElement>("[data-bucket]")].map((cell) => [
      cell.dataset["bucket"],
      Number(cell.querySelector("dd")?.textContent),
    ]),
  );

it("counts unchecked items beside matches instead of claiming a full pass", async () => {
  const view = viewWith(
    {
      checks: [
        { name: "지표 기록", evaluator: "ntpo", status: "passed", source: "ev-c" },
        { name: "후속 지표", evaluator: "ntpo", status: "missing", source: null },
      ],
    },
    { samples: undefined, sampleCount: undefined },
  );
  await using screen = await render(<VerificationProtocolPanel view={view} ko />);
  await expect.element(screen.getByText("3/5 확인됨")).toBeVisible();
  expect(countsOf(screen)).toEqual({
    matched: 3,
    contradicted: 0,
    needs_review: 0,
    not_checked: 2,
  });
  await expect.element(screen.getByText("검사하지 못한 항목은 통과로 세지 않아요.")).toBeVisible();
  await screen.getByText("검사 항목 보기").click();
  await expect.element(screen.getByText("실험 평균: 재계산할 원본 표본 없음")).toBeVisible();
});

it("puts a reported mean that its samples do not reproduce under Contradicted", async () => {
  await using screen = await render(
    <VerificationProtocolPanel view={viewWith({}, { value: 60 })} ko={false} />,
  );
  await expect.element(screen.getByText("4/4 checked")).toBeVisible();
  expect(countsOf(screen)).toMatchObject({ matched: 3, contradicted: 1, not_checked: 0 });
  await screen.getByText("Show each check").click();
  await expect
    .element(screen.getByText("Experiment mean: recomputed value differs from the report"))
    .toBeVisible();
  await expect.element(screen.getByText(/Recomputed 72 · Reported 60/)).toBeVisible();
});

it("does not call a mean contradicted when the report kept only part of its samples", async () => {
  await using screen = await render(
    <VerificationProtocolPanel view={viewWith({}, { value: 60, sampleCount: 30 })} ko />,
  );
  await screen.getByText("검사 항목 보기").click();
  await expect.element(screen.getByText("실험 평균: 표본 30개 중 5개만 기록됨")).toBeVisible();
  expect(countsOf(screen)).toMatchObject({ contradicted: 0, not_checked: 1 });
});

it("leaves sources unchecked when a cited source is missing", async () => {
  await using screen = await render(
    <VerificationProtocolPanel
      view={viewWith({ sources: [{ ...source, id: "ev-b", name: "Baseline log" }] })}
      ko
    />,
  );
  await screen.getByText("검사 항목 보기").click();
  await expect.element(screen.getByText("출처: 2개 중 1개를 열 수 없음")).toBeVisible();
  expect(countsOf(screen)).toMatchObject({ matched: 3, not_checked: 1 });
});

const criteria = {
  direction: 1,
  directionDigest: "a".repeat(64),
  evaluation: "p95 지연 5% 이상 감소",
  evaluationRevision: 2,
};

/** A supported study whose criteria may have been rewritten since the previous version. */
function supportedView(previous: object | null = null): StudyView {
  return {
    ...viewWith(),
    assessment: "supported",
    proposal: { ...criteria, previous },
  } as unknown as StudyView;
}

const run = (runId: string, conditionValue: number) =>
  ({
    runId,
    conditionLabel: "batch " + runId,
    status: "completed",
    baselineValue: 100,
    conditionValue,
    unit: "ms",
  }) as unknown as ResearchStudyRun;

const attention = (screen: Screen, name = "먼저 확인할 항목") =>
  screen.getByRole("group", { name });

it("shows the prior and current criteria side by side before any check is expanded", async () => {
  const previous = { ...criteria, evaluation: "p95 지연 10% 이상 감소", evaluationRevision: 1 };
  await using screen = await render(
    <VerificationProtocolPanel view={supportedView(previous)} ko />,
  );
  const callout = attention(screen);
  await expect.element(callout.getByText("확인 필요 1건")).toBeVisible();
  await expect.element(callout.getByText("기존 기준")).toBeVisible();
  await expect.element(callout.getByText("p95 지연 10% 이상 감소")).toBeVisible();
  await expect.element(callout.getByText("현재 기준")).toBeVisible();
  await expect.element(callout.getByText("p95 지연 5% 이상 감소")).toBeVisible();
  expect(countsOf(screen)).toMatchObject({ matched: 4, needs_review: 1 });
});

it("says the direction moved instead of diffing two identical criteria texts", async () => {
  const previous = { ...criteria, direction: 0 };
  await using screen = await render(
    <VerificationProtocolPanel view={supportedView(previous)} ko={false} />,
  );
  const callout = attention(screen, "Check these first");
  await expect.element(callout.getByText("The text is the same", { exact: false })).toBeVisible();
  expect(callout.getByText("Prior criteria").query()).toBeNull();
});

it.each([
  [true, "먼저 확인할 항목", "이전 버전과 연구 맥락이 달라요", "이전 버전과 기준이 달라요"],
  [
    false,
    "Check these first",
    "Research context differs from the previous version",
    "Criteria differ from the previous version",
  ],
] as const)(
  "calls an ordinary replication a research context change (ko: %s)",
  async (ko, name, context, criteriaText) => {
    const view = supportedView({ ...criteria, directionDigest: "b".repeat(64) });
    await using screen = await render(
      <>
        <VerificationProtocolBadge view={view} ko={ko} />
        <VerificationProtocolPanel view={view} ko={ko} />
      </>,
    );
    await expect.element(attention(screen, name).getByText(context)).toBeVisible();
    await expect
      .element(
        screen
          .getByRole("group", { name: ko ? "검증 요약" : "Verification summary" })
          .getByText(context),
      )
      .toBeVisible();
    expect(screen.getByText(criteriaText).query()).toBeNull();
  },
);

it("names the failed checks in the callout", async () => {
  const check = { evaluator: "ntpo", source: "ev-c" };
  await using screen = await render(
    <VerificationProtocolPanel
      view={viewWith({
        checks: [
          { ...check, name: "정확도 유지", status: "failed" },
          { ...check, name: "지표 기록", status: "passed" },
          { ...check, name: "표본 수", status: "failed" },
        ],
      })}
      ko
    />,
  );
  await expect
    .element(attention(screen).getByText("통과하지 못한 검사: 정확도 유지, 표본 수"))
    .toBeVisible();
});

it("stays quiet when the criteria are unchanged and every check agrees", async () => {
  await using screen = await render(
    <VerificationProtocolPanel view={supportedView(criteria)} ko />,
  );
  await expect.element(screen.getByText("5/5 확인됨")).toBeVisible();
  expect(attention(screen).query()).toBeNull();
});

it("opens the cited log from the callout and from the expanded check", async () => {
  const onInspectSource = vi.fn();
  await using screen = await render(
    <VerificationProtocolPanel
      view={viewWith({}, { value: 60 })}
      ko
      onInspectSource={onInspectSource}
    />,
  );
  const callout = attention(screen);
  await expect.element(callout.getByText("모순 1건")).toBeVisible();
  await expect
    .element(callout.getByText("실험 평균: 보고값 60 ms, 표본 계산값 72 ms"))
    .toBeVisible();
  await callout.getByRole("button", { name: "근거 보기: Condition log" }).click();
  expect(onInspectSource).toHaveBeenLastCalledWith(expect.objectContaining({ id: "ev-c" }));

  await screen.getByText("검사 항목 보기").click();
  await screen
    .getByRole("listitem")
    .filter({ hasText: "기준 평균" })
    .getByRole("button", { name: "근거 보기: Baseline log" })
    .click();
  expect(onInspectSource).toHaveBeenLastCalledWith(expect.objectContaining({ id: "ev-b" }));
});

it("offers no evidence button in the callout when the cited source cannot be opened", async () => {
  await using screen = await render(
    <VerificationProtocolPanel
      view={viewWith(
        { sources: [{ ...source, id: "ev-c", name: "Condition log", availability: "redacted" }] },
        { value: 60 },
      )}
      ko
      onInspectSource={vi.fn()}
    />,
  );
  await expect.element(attention(screen).getByText("모순 1건")).toBeVisible();
  expect(attention(screen).getByRole("button").query()).toBeNull();
  await screen.getByText("검사 항목 보기").click();
  await expect
    .element(screen.getByRole("button", { name: "출처 정보: Condition log" }).first())
    .toBeVisible();
  expect(screen.getByRole("button", { name: "근거 보기" }).query()).toBeNull();
});

it("lists only the completed runs that contradict the verdict and opens the chosen one", async () => {
  const onInspectRun = vi.fn();
  const worse = run("32", 130);
  const queued = { ...run("64", 140), status: "running" } as ResearchStudyRun;
  await using screen = await render(
    <VerificationProtocolPanel
      view={supportedView()}
      ko={false}
      runs={[run("16", 72), worse, queued]}
      lowerIsBetter
      onInspectRun={onInspectRun}
    />,
  );
  const callout = attention(screen, "Check these first");
  await expect.element(callout.getByText("1 run disagrees with the verdict")).toBeVisible();
  expect(callout.getByRole("button").all()).toHaveLength(1);
  await callout.getByRole("button", { name: "batch 32 100 → 130 ms" }).click();
  expect(onInspectRun).toHaveBeenLastCalledWith(worse);
});

it("tells apart run values that round to the same text and keeps long labels readable", async () => {
  const close = {
    ...run("32", 100.001),
    conditionLabel: "batch 32 with a long condition label that fills a narrow pane",
  } as ResearchStudyRun;
  await using screen = await render(
    <div style={{ width: 240 }}>
      <VerificationProtocolPanel
        view={supportedView()}
        ko={false}
        runs={[run("16", 72), close, close]}
        lowerIsBetter
        onInspectRun={vi.fn()}
      />
    </div>,
  );
  const callout = attention(screen, "Check these first");
  await expect.element(callout.getByText("100 → 100.001 ms")).toBeVisible();
  const button = callout.getByRole("button").element();
  expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
  expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
    callout.element().getBoundingClientRect().right,
  );
  await screen.getByText("Show each check").click();
  await expect
    .element(screen.getByText("Runs in this study: 1 of 2 moved against the verdict"))
    .toBeVisible();
});

it("does not count runs that never changed as agreeing with the verdict", async () => {
  await using screen = await render(
    <VerificationProtocolPanel
      view={supportedView()}
      ko
      runs={[run("16", 100), run("32", 100)]}
      lowerIsBetter
    />,
  );
  await screen.getByText("검사 항목 보기").click();
  await expect
    .element(screen.getByText("같은 연구의 실행: 2개 모두 변화가 없어 결론과 비교하지 못함"))
    .toBeVisible();
  expect(countsOf(screen)).toMatchObject({ matched: 4, not_checked: 1 });
});

it("summarizes coverage and both warnings inside the board result", async () => {
  const view = supportedView({ ...criteria, evaluation: "p95 지연 10% 이상 감소" });
  const summary = (runs: ReadonlyArray<ResearchStudyRun>, shownView = view) => (
    <ResultSummary
      ko
      view={shownView}
      state={runningStudyStateFixture()}
      verification={<VerificationProtocolBadge view={shownView} runs={runs} lowerIsBetter ko />}
    />
  );
  await using screen = await render(summary([run("16", 72), run("32", 130)]));
  const badge = screen
    .getByRole("region", { name: "결과 요약" })
    .getByRole("group", { name: "검증 요약" });
  await expect.element(badge.getByText("확인 필요 2")).toBeVisible();
  await expect.element(badge.getByText("6/6 확인됨")).toBeVisible();
  await expect.element(badge.getByText("이전 버전과 기준이 달라요")).toBeVisible();
  await expect.element(badge.getByText("결론과 어긋난 실행 1개")).toBeVisible();
  await screen.rerender(summary([run("16", 72)], supportedView()));
  await expect.element(badge.getByText("기록과 일치")).toBeVisible();
  await expect.element(badge.getByText("4/4 확인됨")).toBeVisible();
});
