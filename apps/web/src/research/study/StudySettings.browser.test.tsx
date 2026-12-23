import "~/index.css";
import { EnvironmentId, type ResearchStudyState } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { ALL_ALLOWED, createFakeResearch, ok, PROJECT_ID } from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { runningStudyStateFixture, studyStateFixture } from "../shell/researchBoard.testkit";
import { StudyBudget } from "./StudyBudget";
import { ExecutionSettings } from "./StudySettings";
import { StudyTeam } from "./StudyTeam";

vi.mock("~/components/ntpoBot/useNtpoBotComputerReadable", async (original) => ({
  ...(await original<typeof import("~/components/ntpoBot/useNtpoBotComputerReadable")>()),
  useNtpoBotComputerReadable: () => true,
}));

vi.mock("~/state/channels", async (original) => {
  const actual = await original<typeof import("~/state/channels")>();
  return {
    ...actual,
    channelEnvironment: { ...actual.channelEnvironment, listBots: () => "study-bots" },
  };
});

vi.mock("~/state/query", async (original) => ({
  ...(await original<typeof import("~/state/query")>()),
  useEnvironmentQuery: (query: unknown) => ({
    error: null,
    isPending: false,
    data:
      query === "study-bots"
        ? {
            bots: [
              { name: "Nova", botId: "bot-1", environmentId: "study-pickers" },
              { name: "Hidden", botId: "bot-2", environmentId: "study-pickers", hidden: true },
              { name: "Deleted", botId: "bot-3", environmentId: "study-pickers", state: "deleted" },
              { name: "Other", botId: "bot-4", environmentId: "other" },
            ],
          }
        : null,
  }),
}));

it("warns about insufficient budget before opening exact monetary amounts", async () => {
  using _locale = researchLocaleScope("en");
  const state = runningStudyStateFixture();
  const account = {
    ...state.account!,
    unit: "usd_micros" as const,
    capacity: 10001,
    spent: 9995,
    uncertain: 5,
    held: 0,
    available: 1,
  };
  await using screen = await render(<StudyBudget account={account} questions={state.questions} />);
  const disclosure = screen.getByRole("button", { name: "Budget limit and usage" });
  await expect.element(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("Some options exceed the remaining budget.");
  expect(screen.getByText("0.000001 USD").query()).toBeNull();
  await disclosure.click();
  for (const amount of ["0.000001 USD", "0.010001 USD", "0.000005 USD", "0.009995 USD"]) {
    await expect.element(screen.getByText(amount, { exact: true })).toBeVisible();
  }
  await expect.element(screen.getByRole("img", { name: "Budget utilization 100%" })).toBeVisible();
  await disclosure.click();
  await expect.element(screen.getByRole("alert")).toBeVisible();
});

it("keeps an exhausted CPU warning visible even without a pending question", async () => {
  using _locale = researchLocaleScope("ko");
  const state = runningStudyStateFixture();
  await using screen = await render(
    <StudyBudget account={{ ...state.account!, held: 100, available: 0 }} questions={[]} />,
  );
  await expect
    .element(screen.getByRole("button", { name: "CPU 한도 및 사용량" }))
    .toHaveAttribute("aria-expanded", "false");
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("남은 예산이 없어 새 작업을 예약할 수 없어요.");
});

it("preserves an explicitly paused coordinator and disables SSH without an eligible target", async () => {
  using _locale = researchLocaleScope("ko");
  const base = studyStateFixture();
  const state: ResearchStudyState = {
    ...base,
    study: {
      ...base.study!,
      coordinatorMode: "absent",
      coordinatorStatus: "paused_no_coordinator",
    },
    coordinator: { ...base.coordinator, mode: "absent", status: "paused_no_coordinator" },
  };
  const change = vi.fn(async () => {});
  await using screen = await render(
    <ResearchHarness fake={createFakeResearch({})}>
      <ExecutionSettings
        state={state}
        pending={false}
        onCoordinator={change}
        onPolicy={change}
        onSync={change}
      />
    </ResearchHarness>,
  );
  const coordinator = screen.getByRole("combobox", { name: "조정기 모드" });
  await expect.element(coordinator).toHaveTextContent("사용 안 함");
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("새 작업 배치와 판단을 멈췄어요. 이미 시작한 작업은 계속돼요.");
  await coordinator.click();
  await expect
    .element(page.getByRole("option", { name: "SSH" }))
    .toHaveAttribute("aria-disabled", "true");
  await userEvent.keyboard("{Escape}");
  expect(change).not.toHaveBeenCalled();
  await coordinator.click();
  await page.getByRole("option", { name: "로컬" }).click();
  expect(change).toHaveBeenCalledExactlyOnceWith("local");
});

it("never promises continued execution for an unknown run and respects read-only access", async () => {
  using _locale = researchLocaleScope("en");
  const base = runningStudyStateFixture();
  const state: ResearchStudyState = {
    ...base,
    runs: base.runs.map((run) => ({ ...run, status: "unknown" })),
  };
  const change = vi.fn(async () => {});
  await using screen = await render(
    <ResearchHarness
      fake={createFakeResearch({})}
      permissions={{
        ...ALL_ALLOWED,
        studyPolicySet: false,
        studyTick: false,
        studyCoordinatorSet: false,
      }}
    >
      <ExecutionSettings
        state={state}
        pending={false}
        onCoordinator={change}
        onPolicy={change}
        onSync={change}
      />
    </ResearchHarness>,
  );
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("Could not confirm whether the work is still running.");
  await expect.element(screen.getByRole("combobox", { name: "Coordinator mode" })).toBeDisabled();
  await expect.element(screen.getByRole("button")).toBeDisabled();
  expect(change).not.toHaveBeenCalled();
});

it("assigns bots directly without discarding other saved IDs or sharing selected notes", async () => {
  using _locale = researchLocaleScope("ko");
  const environmentId = EnvironmentId.make("study-pickers");
  const key = "ntpo:study-team:v1:" + JSON.stringify([environmentId, PROJECT_ID]);
  const prior = localStorage.getItem(key);
  const lead = { id: "lead", name: "연구 설계", bot: "offline", scope: "evidence" };
  const review = { id: "review", name: "결과 검토", bot: "", scope: "none" };
  const fake = createFakeResearch({
    workspaceStateGet: () => ok({ payloadJson: JSON.stringify([lead, review]), updatedAt: 1 }),
    workspaceStateSet: ({ payloadJson }) => ok({ payloadJson, updatedAt: 2 }),
  });
  const state: ResearchStudyState = {
    ...studyStateFixture(),
    journal: [{ entryId: "note", kind: "note", text: "개인 메모", createdAt: 1 }],
  };
  try {
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <div style={{ width: 272 }}>
          <StudyTeam environmentId={environmentId} projectId={PROJECT_ID} state={state} />
        </div>
      </ResearchHarness>,
    );
    await expect
      .element(screen.getByRole("combobox", { name: "담당 봇 · 연구 설계" }))
      .toHaveTextContent("저장된 봇 확인 불가");
    const details = screen.getByText("역할 및 공유 상세", { exact: true });
    await details.click();
    const note = screen.getByRole("checkbox", { name: "개인 메모" });
    await note.click();
    await details.click();
    const picker = screen.getByRole("combobox", { name: "담당 봇 · 결과 검토" });
    await picker.click();
    const nova = page.getByRole("option", { name: "Nova" });
    await expect.element(nova).toBeVisible();
    expect(page.getByRole("option").all()).toHaveLength(2);
    await nova.click();
    await expect.element(picker).toHaveTextContent("Nova");
    expect(fake.inputsOf("workspaceStateSet")).toHaveLength(0);
    await details.click();
    await expect.element(note).not.toBeChecked();
    await expect
      .element(screen.getByRole("textbox", { name: "역할 이름" }))
      .toHaveValue("결과 검토");
    await screen.getByRole("button", { name: "구성 저장" }).click();
    await expect
      .element(screen.getByRole("status"))
      .toHaveTextContent("서버에 팀 구성을 저장했어요.");
    const serialized = JSON.stringify([lead, { ...review, bot: "bot-1" }]);
    expect(fake.inputsOf("workspaceStateSet")).toEqual([
      { projectId: PROJECT_ID, kind: "study_team", payloadJson: serialized },
    ]);
    expect(localStorage.getItem(key)).toBe(serialized);
    await details.click();
    await screen.getByRole("button", { name: "역할 추가" }).click();
    await expect.element(screen.getByRole("textbox", { name: "역할 이름" })).toHaveFocus();
  } finally {
    if (prior === null) localStorage.removeItem(key);
    else localStorage.setItem(key, prior);
  }
});
