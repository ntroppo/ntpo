import { expect, it, vi } from "vite-plus/test";
import { EnvironmentId, ProjectId } from "@ntpo/contracts";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { reviewOrbit } from "../../../../../packages/research-workbench-core/src/loop";
import {
  executionOrbit,
  type ExecutionSnapshot,
} from "../../../../../packages/research-workbench-core/src/execution";
import { researchLocaleScope } from "../harness.testkit";
import { ProjectHome } from "./ProjectHome";

vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useProjects: () => [],
}));
vi.mock("../workbench/directory", () => ({
  useReviews: () => [{ project: { id: "linked", revision: 7, localWatch: {} } }],
  reloadReviews: vi.fn(),
}));

function report(id: string, name: string, updated: string) {
  return reviewOrbit(
    { id, name, updated, goal: "", primary: false, sample: false },
    {
      versionId: "v1",
      seq: 1,
      checkpointId: "",
      claimCount: 1,
      evidenceCount: 1,
      comparisonCount: 0,
      issues: [{ kind: "unreviewed_claim", claimId: id, versionId: "v1" }],
    },
  );
}

it("opens each report from its whole row and exposes the status and action to keyboard users", async () => {
  using _locale = researchLocaleScope("ko");
  const recent = report("recent", "추론 속도와 정확도 비교", "2025-01-10T12:00:00Z");
  const older = report("older", "모델별 응답 속도 및 비용 비교", "2025-01-08T12:00:00Z");
  const go = vi.fn();
  await using screen = await render(
    <ProjectHome
      watches={new Map()}
      previewWatch={vi.fn()}
      orbits={[older, recent]}
      entries={[]}
      chats={[]}
      composer={null}
      go={go}
    />,
  );
  const reports = screen.getByRole("region", { name: "보고서" });
  const first = reports.getByRole("button", { name: recent.title + " · 판단 남기기" });
  const second = reports.getByRole("button", { name: older.title + " · 판단 남기기" });
  await expect.element(first).toBeVisible();
  await expect.element(reports.getByRole("heading", { name: "보고서" })).toBeVisible();
  await expect.element(reports.getByText("할 일 2", { exact: true })).toBeVisible();
  expect(reports.element().textContent).not.toMatch(/판단 남기기|\d+\/\d+/);
  await expect.element(first).toHaveAccessibleDescription("미검토 주장 1건");
  await first.getByText("미검토 주장 1건").click();
  expect(go).toHaveBeenLastCalledWith(recent, recent.destination);
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(second).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(go).toHaveBeenLastCalledWith(older, older.destination);
  await userEvent.keyboard("{ArrowUp} ");
  expect(go).toHaveBeenLastCalledWith(recent, recent.destination);
  expect(go).toHaveBeenCalledTimes(3);
});

it("keeps the linked execution and watched file actions separate from opening a report", async () => {
  using _locale = researchLocaleScope("ko");
  const review = report("linked", "연결된 보고서", "2025-01-08T12:00:00Z");
  const companion = {
    ...review,
    projectId: "run",
    orbitState: "running" as const,
    intervention: null,
    destination: { panel: "run" as const },
    execution: { environmentId: "local", studyId: "study", checkedAt: 1 },
  };
  const orbit = { ...review, companion };
  const watch = {
    projectId: review.projectId,
    dir: "samples",
    status: "ready" as const,
    files: [{ name: "sample.md", size: 5, mtimeMs: 1 }],
    totalBytes: 5,
    fingerprint: "file",
    checkedAt: 2,
  };
  const go = vi.fn();
  const previewWatch = vi.fn();
  const call = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("reviewBridge", { call });
  try {
    await using screen = await render(
      <ProjectHome
        watches={new Map([[review.projectId, watch]])}
        previewWatch={previewWatch}
        orbits={[orbit]}
        entries={[]}
        chats={[]}
        composer={null}
        go={go}
      />,
    );
    await screen.getByRole("button", { name: /미리보기/ }).click();
    expect(previewWatch).toHaveBeenCalledWith(review.projectId, "file");
    await screen.getByRole("button", { name: "무시" }).click();
    expect(call).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: review.projectId,
        expectedRevision: 7,
        method: "watch.dismiss",
        input: { fingerprint: "file" },
      }),
    );
    expect(go).not.toHaveBeenCalled();
    await screen.getByRole("button", { name: "실행 보드 열기" }).click();
    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith(companion, companion.destination);
    await expect
      .element(screen.getByRole("button", { name: /연결된 보고서/ }))
      .toHaveAccessibleDescription("미검토 주장 1건 · 확인 당시 실행 중");
    await screen.getByText(review.title).click();
    expect(go).toHaveBeenCalledTimes(2);
    expect(go).toHaveBeenLastCalledWith(orbit, review.destination);
  } finally {
    vi.unstubAllGlobals();
  }
});

const T0 = "2025-01-08T12:00:00Z";
const project = {
  id: ProjectId.make("lab"),
  environmentId: EnvironmentId.make("local"),
  title: "Lab",
  workspaceRoot: "/lab",
  defaultModelSelection: null,
  scripts: [],
  createdAt: T0,
  updatedAt: T0,
};

function experiment(title: string, checked: number, overrides: Partial<ExecutionSnapshot>) {
  return executionOrbit({
    title,
    checked,
    projectId: project.id,
    environmentId: project.environmentId,
    studyId: title,
    runId: "run-" + checked,
    updated: T0,
    round: 1,
    primary: false,
    current: "",
    nodes: [],
    status: "waiting",
    approval: 0,
    decisions: 0,
    exitCode: null,
    ...overrides,
  });
}

it.each(["ko", "en"] as const)(
  "opens experiments and chats from their title or status and keeps the decision order in %s",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    const ko = locale === "ko";
    const go = vi.fn();
    const reply = {
      id: "reply",
      title: "Chat reply",
      project,
      updatedAt: 40,
      group: "action" as const,
      statusLabel: ko ? "답변 대기" : "Awaiting reply",
      open: vi.fn(),
    };
    const background = {
      id: "running",
      title: "Chat running",
      project,
      updatedAt: 80,
      group: "live" as const,
      statusLabel: ko ? "AI 작업 중" : "AI working",
      open: vi.fn(),
    };
    const plan = experiment("Plan", 50, { approval: 1 });
    const decision = experiment("Decision", 30, { decisions: 2 });
    const error = experiment("Failed", 20, { status: "failed", exitCode: 7 });
    const uncertain = experiment("Unknown", 10, { status: "uncertain" });
    const live = experiment("Cache", 100, { status: "running" });
    await using screen = await render(
      <ProjectHome
        watches={new Map()}
        previewWatch={vi.fn()}
        orbits={[live, decision, uncertain, error, plan]}
        entries={[{ project }]}
        chats={[background, reply]}
        composer={null}
        go={go}
      />,
    );
    const group = screen.getByRole("region", { name: "Lab" });
    const action = (title: string, label: string) =>
      group.getByRole("button", { name: title + " · " + label, exact: true });
    const first = action(plan.title, ko ? "계획 검토" : "Review plan");
    const openReply = action(reply.title, ko ? "대화 열기" : "Open chat");
    const choose = action(decision.title, ko ? "판단하기" : "Decide");
    const running = action(live.title, ko ? "실행 보드 열기" : "Open execution board");
    const pending = ko
      ? "계획 승인 대기 · 실행 조건과 예산 확인"
      : "Plan approval pending · Check conditions and budget";
    await expect.element(first).toHaveAccessibleDescription(pending);
    await expect.element(openReply).toHaveAccessibleDescription(reply.statusLabel);
    await expect
      .element(choose)
      .toHaveAccessibleDescription(ko ? "연구 방향 결정 필요 · 2건" : "Choose a direction · 2");
    await expect
      .element(running)
      .toHaveAccessibleDescription(ko ? "확인 당시 실행 중" : "Running at last check");
    await expect
      .element(group.getByText(ko ? "실행 실패 · 종료 코드 7" : "Run failed · Exit code 7"))
      .toBeVisible();
    await expect
      .element(
        group.getByText(ko ? "연결 또는 실행 상태 확인 필요" : "Check connection or run status"),
      )
      .toBeVisible();
    await expect
      .element(group.getByText(ko ? "할 일 5" : "To do 5", { exact: true }))
      .toBeVisible();
    expect(group.element().textContent).not.toMatch(
      /계획 검토|판단하기|대화 열기|Review plan|Decide|Open chat|\d+:\d+|\d+\/\d+/,
    );
    expect(group.getByRole("button").elements()).toHaveLength(7);
    expect(go).not.toHaveBeenCalled();
    await first.getByText(pending).click();
    expect(go).toHaveBeenLastCalledWith(plan, { panel: "approval" });
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(openReply).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(reply.open).toHaveBeenCalledTimes(1);
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(choose).toHaveFocus();
    await userEvent.keyboard(" ");
    expect(go).toHaveBeenLastCalledWith(decision, { panel: "decisions" });
    await running.getByText(live.title).click();
    expect(go).toHaveBeenLastCalledWith(live, { panel: "run" });
    await group.getByText(background.statusLabel).click();
    expect(background.open).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(3);
  },
);

it("keeps the linked report reachable beside a primary execution", async () => {
  using _locale = researchLocaleScope("en");
  const review = report("linked", "Report", T0);
  const run = { ...experiment("Execution", 10, { status: "uncertain" }), companion: review };
  const go = vi.fn();
  await using screen = await render(
    <ProjectHome
      watches={new Map()}
      previewWatch={vi.fn()}
      orbits={[run]}
      entries={[{ project }]}
      chats={[]}
      composer={null}
      go={go}
    />,
  );
  await screen.getByRole("button", { name: "Open review" }).click();
  expect(go).toHaveBeenCalledExactlyOnceWith(review, review.destination);
  await screen.getByRole("button", { name: "Execution · View run" }).click();
  expect(go).toHaveBeenLastCalledWith(run, { panel: "run" });
  expect(go).toHaveBeenCalledTimes(2);
});

it("greets with the ntpo logo on the start screen", async () => {
  using _locale = researchLocaleScope("ko");
  using _hours = vi.spyOn(Date.prototype, "getHours").mockReturnValue(23);
  await using screen = await render(
    <ProjectHome
      resumeReport={vi.fn()}
      watches={new Map()}
      previewWatch={vi.fn()}
      orbits={[]}
      entries={[]}
      chats={[]}
      composer={null}
      go={vi.fn()}
    />,
  );
  await expect
    .element(screen.getByRole("heading", { name: "늦은 밤이네요. 천천히 진행해요." }))
    .toBeVisible();
  expect(screen.container.querySelector("[data-ntpo-dot-logo]")).not.toBeNull();
});
