import type { StudyView } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";
import "~/index.css";
import { render, type Screen } from "../../../test/render";
import { VerificationProtocolPanel } from "./VerificationProtocolPanel";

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
