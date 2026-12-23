import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { StudyComparison } from "./StudyComparison";
import type { HomeStudy } from "./useHomeStudies";

function makeStudy(overrides: {
  id: string;
  hypothesis: string;
  metric: string;
  unit: string;
  baseline: number;
  condition: number;
  project: HomeStudy["project"];
  sourceStudyId?: string;
}): HomeStudy {
  return {
    project: overrides.project,
    state: {
      study: {
        studyId: overrides.id,
        hypothesis: overrides.hypothesis,
        metric: overrides.metric,
        metricUnit: overrides.unit,
        metricDirection: "lower_is_better",
        baselineCommand: "echo base",
        experimentCommand: "echo exp",
        followUpCommand: "",
        policy: "fast-result",
        createdAt: 1000,
        status: "completed",
      },
      targets: [],
      runs: [
        {
          runId: `run-${overrides.id}`,
          conditionLabel: "exp",
          targetId: "local",
          status: "completed",
          startedAt: 2000,
          baselineValue: overrides.baseline,
          conditionValue: overrides.condition,
        },
      ],
      questions: [],
      journal: overrides.sourceStudyId
        ? [
            {
              kind: "branch",
              sourceStudyId: overrides.sourceStudyId,
              text: "배치 크기 조정",
            },
          ]
        : [],
    },
  } as unknown as HomeStudy;
}

const project = {
  environmentId: "local",
  id: "proj-1",
  title: "Latency Study",
} as unknown as HomeStudy["project"];

it("renders the cross-study bar chart and delta when metrics match", async () => {
  using _locale = researchLocaleScope("ko");
  const a = makeStudy({
    id: "s1",
    hypothesis: "작은 배치로 지연 줄이기",
    metric: "p95_ms",
    unit: "ms",
    baseline: 120,
    condition: 100,
    project,
  });
  const b = makeStudy({
    id: "s2",
    hypothesis: "큰 배치로 지연 줄이기",
    metric: "p95_ms",
    unit: "ms",
    baseline: 120,
    condition: 75,
    project,
    sourceStudyId: "s1",
  });
  await using screen = await render(<StudyComparison entries={[a, b]} open={vi.fn()} />);
  await expect
    .element(screen.getByRole("img", { name: "p95_ms 연구 간 비교 막대 차트" }))
    .toBeVisible();
  await expect.element(screen.getByRole("figure").getByText(/−25\.0%|-25\.0%/)).toBeVisible();
});

it("hides the cross-study bar chart when study metrics differ", async () => {
  using _locale = researchLocaleScope("ko");
  const a = makeStudy({
    id: "s1",
    hypothesis: "지연 시간 측정",
    metric: "p95_ms",
    unit: "ms",
    baseline: 120,
    condition: 100,
    project,
  });
  const b = makeStudy({
    id: "s2",
    hypothesis: "메모리 측정",
    metric: "rss_mb",
    unit: "MB",
    baseline: 512,
    condition: 480,
    project,
  });
  await using screen = await render(<StudyComparison entries={[a, b]} open={vi.fn()} />);
  expect(screen.getByRole("img").query()).toBeNull();
  await expect.element(screen.getByText(/지표·단위·방향이 달라요\./)).toBeVisible();
});

it("shows no cross-study change when a compared run failed a check", async () => {
  using _locale = researchLocaleScope("ko");
  const shared = { metric: "p95_ms", unit: "ms", baseline: 120, project };
  const a = makeStudy({ ...shared, id: "s1", hypothesis: "가설 1", condition: 100 });
  const b = makeStudy({ ...shared, id: "s2", hypothesis: "가설 2", condition: 75 });
  const failed = {
    ...b,
    state: {
      ...b.state,
      runs: b.state.runs.map((r) => ({ ...r, checks: [{ name: "단위", status: "failed" }] })),
    },
  } as HomeStudy;
  await using screen = await render(<StudyComparison entries={[a, failed]} open={vi.fn()} />);
  await expect.element(screen.getByText(/120 → 75 ms/)).toBeVisible();
  expect(screen.getByRole("figure").query()).toBeNull();
  expect(screen.container.textContent).not.toMatch(/-25|-45/u);
});

it("states the difference between two percentages in points only", async () => {
  using _locale = researchLocaleScope("ko");
  const shared = { metric: "accuracy", unit: "%", baseline: 80, project };
  const a = makeStudy({ ...shared, id: "s1", hypothesis: "가설 1", condition: 80 });
  const b = makeStudy({ ...shared, id: "s2", hypothesis: "가설 2", condition: 84 });
  await using screen = await render(<StudyComparison entries={[a, b]} open={vi.fn()} />);
  await expect
    .element(screen.getByRole("figure").getByText("+4 %p", { exact: true }))
    .toBeVisible();
  expect(screen.container.textContent).not.toContain("+5.0%");
});
