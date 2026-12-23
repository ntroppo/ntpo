import type { ResearchQuestionV2, ResearchStudyState } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import "~/index.css";
import { createFakeResearch, PROJECT_ID } from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { localTarget, studyStateFixture } from "../shell/researchBoard.testkit";
import { QuestionV2Card } from "./QuestionV2Card";

function plan(ko: boolean) {
  const base = studyStateFixture();
  const q = base.questions[0];
  if (!base.study || !q) throw new Error("Expected study fixture");
  const local = { ...localTarget, label: "Blue" };
  const remote = {
    ...local,
    label: "Green",
    mode: "ssh" as const,
    targetId: "ssh",
    allowed: false,
    sshHost: "green.test",
  };
  const study = { ...base.study, workspaceMode: "worktree" as const, samples: 1, metric: "p95" };
  const question: ResearchQuestionV2 = {
    ...q,
    summary: "Limit 100 cpu_ms",
    options: [
      {
        ...q.options[0]!,
        conditionLabel: "primary-condition",
        label: ko
          ? "표준 실행: Blue에서 기준선과 실험 조건 비교"
          : "Standard run: compare baseline and condition on Blue",
        rationale: "first reason",
        uncertainty: "first risk",
      },
      {
        ...q.options[1]!,
        targetId: remote.targetId,
        conditionLabel: "secondary-target-condition",
        label: ko
          ? "정책이 고른 다른 대상: Green에 배치"
          : "Another target chosen by the policy: Green",
        rationale: "other reason",
        uncertainty: "other risk",
      },
      {
        ...q.options[1]!,
        id: "o3",
        conditionLabel: "lightweight-check",
        label: "최소 점검 실행: Blue에서 경량 확인 · 반영: 원문을 유지",
        commandOverride: "echo metric=6",
      },
    ],
  };
  const state: ResearchStudyState = {
    ...base,
    study,
    targets: [local, remote],
    questions: [question],
  };
  return { state, question };
}

it.each(["ko", "en"] as const)(
  "shows the selected %s plan before its changing target and collapsed limits",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    const ko = locale === "ko";
    const fake = createFakeResearch({});
    const { state, question } = plan(ko);
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <div style={{ width: ko ? 320 : 896 }}>
          <QuestionV2Card
            projectId={PROJECT_ID}
            question={question}
            studyState={state}
            budgetUnit="cpu_ms"
            onChanged={async () => undefined}
          />
        </div>
      </ResearchHarness>,
    );
    const group = screen.getByRole("radiogroup");
    const conditions = screen.getByRole("group", {
      name: ko ? "실행 조건" : "Execution conditions",
    });
    const choices = group.getByRole("radio").all();
    expect(choices).toHaveLength(3);
    expect(group.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      conditions.element().getBoundingClientRect().top,
    );
    for (let i = 1; i < choices.length; i++) {
      expect(choices[i]!.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
        choices[i - 1]!.element().getBoundingClientRect().bottom,
      );
    }
    await expect
      .element(choices[0]!.getByText(ko ? "표준 실행" : "Standard run", { exact: true }))
      .toBeVisible();
    await expect
      .element(choices[1]!.getByText(ko ? "다른 장비" : "Another target", { exact: true }))
      .toBeVisible();
    await expect.element(choices[2]!.getByText(question.options[2]!.label)).toBeVisible();
    await expect.element(group.getByText("first reason")).toBeVisible();
    expect(group.element().textContent).not.toContain("other reason");
    expect(group.element().textContent).not.toContain("other risk");
    expect(conditions.getByText("Blue", { exact: true }).query()).toBeNull();
    await expect.element(conditions.getByRole("img", { name: /p95/ })).toBeVisible();
    await expect.element(conditions.getByRole("definition").getByText(/p95/)).toBeVisible();
    await expect
      .element(conditions.getByText(ko ? "명령당 1회 측정" : "1 sample per command"))
      .toBeVisible();
    const disclosure = conditions.getByText(ko ? "실행 상세" : "Execution details", {
      exact: true,
    });
    const details = disclosure.element().closest("details");
    expect(details?.open).toBe(false);
    const card = group.element().closest<HTMLElement>("[data-question-v2-id]");
    expect(card?.innerText).not.toMatch(/CPU|cpu_ms|작업 위치|Working directory|만료 시각|Expires/);
    (disclosure.element().closest("summary") as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    expect(details?.open).toBe(true);
    await expect
      .element(conditions.getByText(question.options[0]!.label, { exact: true }))
      .toBeVisible();
    expect(card?.innerText).toContain(ko ? "CPU 시간 30 ms" : "30 ms of CPU time");
    await userEvent.keyboard("{Enter}");
    expect(details?.open).toBe(false);
    await choices[1]!.click();
    await expect.element(group.getByText("other risk", { exact: false })).toBeVisible();
    expect(group.element().textContent).not.toContain("first reason");
    await expect.element(conditions.getByText("green.test")).toBeVisible();
    await expect
      .element(conditions.getByText(ko ? /허용된 장비인지/ : /Could not verify/))
      .toBeVisible();
    await choices[2]!.click();
    await expect
      .element(
        conditions.getByText(ko ? /기존과 다른 비교 조건/ : /different comparison condition/),
      )
      .toBeVisible();
    expect(conditions.element().textContent).not.toContain("echo metric=6");
    expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);
  },
);

it("preserves the original request and unshortened titles on a revised plan", async () => {
  using _locale = researchLocaleScope("ko");
  const fake = createFakeResearch({});
  const { state, question } = plan(true);
  const revision = {
    ...question,
    summary: "수정한 조건을 확인해 주세요.",
    freeTextAnswer: "비교 대상을 변경해 주세요.",
  };
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <QuestionV2Card
        inline
        projectId={PROJECT_ID}
        question={revision}
        studyState={state}
        budgetUnit="cpu_ms"
        onChanged={async () => undefined}
      />
    </ResearchHarness>,
  );
  await expect.element(screen.getByText(revision.summary)).toBeVisible();
  await expect.element(screen.getByText(revision.freeTextAnswer)).toBeVisible();
  await expect
    .element(screen.getByRole("radio").first().getByText(question.options[0]!.label))
    .toBeVisible();
});
