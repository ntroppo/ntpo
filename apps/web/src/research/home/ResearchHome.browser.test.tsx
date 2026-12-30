import { RouterProvider } from "@tanstack/react-router";
import { launch } from "./homeRouter.testkit";
import { captureBoard as captureSurface } from "~/research/shell/researchBoard.testkit";
import { mockBridge } from "./loopBridge.testkit";
import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { EnvironmentId, type ProjectId, ThreadId } from "@ntpo/contracts";
import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { chosenWorkspaceView, setWorkspaceView } from "../shell/workspaceView";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { act, render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { studyKey } from "../study/studyNavigation";
import { initialSetup, studyDraft } from "../study/setupDraft";
import { ResearchHome } from "./ResearchHome";
import { projectDraft } from "./homeProject";
import { questionDraft } from "./questionDraft";
import { questionReply, readyReply } from "./interviewFixture.testkit";

const state = vi.hoisted(() => ({
  projects: ["분류 정확도", "응답 시간", "알림 방식"].map((title, i) => ({
    title,
    environmentId: "local",
    id: "p" + i,
  })),
  read: vi.fn(),
  stageRead: vi.fn(async () => ({ ok: true, value: { payloadJson: null, updatedAt: null } })),
  interviewStep: vi.fn(),
  masterModels: vi.fn(async () => ({ ok: true, value: [] as unknown[] })),
  threads: vi.fn(() => [] as unknown[]),
  create: vi.fn(async () => ({ draftId: "draft-home", threadId: "home-thread" })),
}));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useProjects: () => state.projects,
  useQuietThreadShells: () => state.threads(),
  useQuietThreadShell: (ref?: { threadId?: string } | null) =>
    ref
      ? {
          title: ref.threadId === "next" ? "다음 대화" : "지난 대화",
          environmentId: "local",
          projectId: "p0",
          archivedAt: null,
          deletedAt: null,
        }
      : null,
  useAllEnvironmentProjectSnapshotsReady: () => true,
  useAllEnvironmentShellsBootstrapped: () => true,
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  useEnvironments: () => ({ isReady: true, environments: [{ environmentId: "local" }] }),
  useEnvironmentIdentities: () => [{ environmentId: "local", label: "workstation-7" }],
}));
vi.mock("../environmentClient", async () => {
  const { Atom } = await import("effect/reactivity");
  const permissions = Atom.make({});
  const client = {
    studyStateGet: state.read,
    workspaceStateGet: state.stageRead,
    studyInterviewStep: state.interviewStep,
    masterModels: state.masterModels,
  };
  return { researchPermissionsAtom: () => permissions, environmentResearchClient: () => client };
});
vi.mock("~/hooks/useScratchProject", () => ({
  useScratchProject: () => ({ scratchEnvironmentId: () => "local" }),
}));
it("lists pending results separately from plan approvals and running work without starting a run", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockImplementation(async ({ projectId }: { projectId: ProjectId }) => {
    const running = projectId === "p1";
    return {
      ok: true,
      value: {
        stageSettings: {
          project: JSON.stringify({ stages: [{ id: "a", label: "문헌 정리", bind: "custom" }] }),
        },
        study: {
          studyId: "s-" + projectId,
          projectId,
          hypothesis:
            projectId === "p0"
              ? "예시를 추가하면 정답률이 높아진다"
              : running
                ? "캐시를 사용하면 응답 시간이 줄어든다"
                : "알림 횟수를 줄이면 재방문율이 높아진다",
          status: running ? "running" : "awaiting_plan",
          updatedAt: 1,
        },
        questions: running
          ? []
          : [
              {
                status: "open",
                kind: projectId === "p0" ? "next_step" : "plan_approval",
                question:
                  projectId === "p0"
                    ? "정답률이 82%에서 79%로 낮아졌어요. 어느 문항에서 달라졌을까요?"
                    : "알림을 하루 한 번으로 제한하는 조건을 승인할까요?",
              },
            ],
        runs: running
          ? [{ status: "running", conditionLabel: "동일 조건에서 응답 시간 반복 측정" }]
          : [],
      },
    };
  });
  await using screen = await render(<ResearchHome onDefaultChat={() => {}} />);
  const attention = screen.getByRole("region", { name: "검토 필요" });
  await expect.element(attention.getByText("결과 검토")).toBeVisible();
  await expect.element(attention.getByText("계획 승인")).toBeVisible();
  await expect.element(attention.getByText(/정답률이 82%/)).toBeVisible();
  await expect
    .element(screen.getByRole("region", { name: "진행 중" }).getByText("응답 시간"))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "인터뷰 시작" })).toBeDisabled();
  expect(state.stageRead).not.toHaveBeenCalled();
  expect(attention.element().textContent).not.toContain("문헌 정리");
  state.read.mockImplementation(async () => ({ ok: false, failure: { kind: "unavailable" } }));
  await screen.getByRole("button", { name: "홈 메뉴" }).click();
  await page.getByRole("menuitem", { name: "새로고침" }).click();
  await expect.element(screen.getByText(/다시 시도해요 \(1\/4\)/)).toBeVisible();
  await expect.element(attention).not.toBeInTheDocument();
  await expect.element(screen.getByText(/마지막 전체 확인/)).toBeVisible();
});
it("shows the current destination, cancels with Escape and supports keyboard selection", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockReset().mockResolvedValue({ ok: true, value: { study: null } });
  await using screen = await render(<ResearchHome onDefaultChat={() => {}} />);
  const trigger = screen.getByRole("button", { name: /프로젝트 없이 시작/ });
  await captureSurface("home");
  await userEvent.click(trigger);
  await expect
    .element(page.getByRole("menuitemradio", { name: "프로젝트 없이 시작" }))
    .toHaveAttribute("aria-checked", "true");
  await expect.element(page.getByRole("menuitem", { name: "프로젝트 추가" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByRole("menu")).toBeVisible();
  await userEvent.keyboard("{Home}{ArrowDown}{Enter}");
  const updated = screen.getByRole("button", { name: /분류 정확도/ });
  await expect.element(updated).toBeVisible();
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await userEvent.click(updated);
  await expect
    .element(page.getByRole("menuitemradio", { name: "분류 정확도" }))
    .toHaveAttribute("aria-checked", "true");
  await userEvent.click(page.getByRole("menuitemradio", { name: "프로젝트 없이 시작" }));
  await expect.element(trigger).toBeVisible();
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "인터뷰 시작" })).toBeDisabled();
});

vi.mock("~/hooks/useHandleNewThread", async (original) => ({
  ...(await original<typeof import("~/hooks/useHandleNewThread")>()),
  useNewThreadHandler: () => state.create,
}));

it("keeps a normal draft verbatim and adds guidance only on explicit request", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockReset().mockResolvedValue({ ok: true, value: { study: null } });
  const registry = AtomRegistry.make();
  const thread = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("home-thread"));
  const draft = studyDraft(studyKey(scopedThreadKey(thread), "p0"));
  await using screen = await render(
    <RegistryContext.Provider value={registry}>
      <ResearchHome onDefaultChat={() => {}} />
    </RegistryContext.Provider>,
  );
  await screen.getByRole("button", { name: /프로젝트 없이 시작/ }).click();
  await page.getByRole("menuitemradio", { name: "분류 정확도" }).click();
  const id = DraftId.make("draft-home");
  const store = useComposerDraftStore.getState();
  const previousPanels = useRightPanelStore.getState();
  const prompt = () => store.getComposerDraft(id)?.prompt;
  await screen.getByRole("button", { name: "일반 작업", exact: true }).click();
  const create = screen.getByRole("button", { name: "보내기" });
  expect(create.element().textContent?.trim()).toBe("");
  try {
    await screen.getByRole("textbox").fill("회의록을 정리해 줘");
    await create.click();
    await vi.waitFor(() => expect(prompt()).toBe("회의록을 정리해 줘"));
    expect(registry.get(draft).question).toBe("");
    store.clearComposerContent(id);
    await screen.getByRole("textbox").fill("응답 속도가 달라지는 이유");
    await screen.getByRole("button", { name: "연구 설계", exact: true }).click();
    expect(screen.getByRole("button", { name: "직접 연구 설계" }).query()).toBeNull();
    state.interviewStep
      .mockResolvedValueOnce({ ok: true, value: questionReply })
      .mockResolvedValueOnce({ ok: true, value: readyReply });
    await screen.getByRole("button", { name: "인터뷰 시작" }).click();
    await expect.element(screen.getByText(questionReply.question.prompt)).toBeVisible();
    expect(prompt() ?? "").toBe("");
    await screen.getByRole("button", { name: /p95 응답 시간/ }).click();
    await expect.element(screen.getByText(readyReply.refinedHypothesis)).toBeVisible();
    await screen.getByRole("button", { name: "다시 답하기" }).click();
    await expect.element(screen.getByText(questionReply.question.prompt)).toBeVisible();
    expect(state.interviewStep).toHaveBeenCalledTimes(2);
    state.interviewStep.mockResolvedValueOnce({ ok: true, value: readyReply });
    await screen.getByRole("button", { name: /p95 응답 시간/ }).click();
    await screen.getByRole("button", { name: "이 내용으로 연구 시작" }).click();
    await vi.waitFor(() =>
      expect(prompt()?.startsWith(readyReply.handoffPrompt + "\n\n")).toBe(true),
    );
    expect(prompt()).toContain("연구 설계 초안");
    expect(prompt()).not.toContain("ntpo_research_study_draft_setup");
    expect(registry.get(draft).hypothesis).toBe(readyReply.refinedHypothesis);
    expect(chosenWorkspaceView(scopedThreadKey(thread))).toBe("chat");
  } finally {
    state.interviewStep.mockReset();
    useRightPanelStore.setState(previousPanels, true);
    registry.set(draft, initialSetup);
    store.clearComposerContent(id);
  }
});

it("resumes a remembered thread once while experiments run, then respects a visit to Home", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockReset().mockResolvedValue({
    ok: true,
    value: {
      study: { status: "running", hypothesis: "진행하는 연구" },
      questions: [],
      runs: [{ status: "running" }],
    },
  });
  using app = launch();
  const threadKey = scopedThreadKey(
    scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("last")),
  );
  localStorage.setItem("ntpo:last-study-view:v1", "report:" + threadKey);
  await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Real app launch and navigation
  await expect.element(screen.getByRole("link", { name: "홈으로 돌아가기" })).toBeVisible();
  expect(app.router.state.location.pathname).toBe("/local/last");
  expect(chosenWorkspaceView(threadKey)).toBe("report");
  await userEvent.click(screen.getByRole("link", { name: "홈으로 돌아가기" }));
  await expect.element(screen.getByRole("region", { name: "진행 중" })).toBeVisible();
  const tabs = screen.getByRole("navigation", { name: "열린 작업" });
  await expect.element(tabs.getByRole("link", { name: "지난 대화" })).toBeVisible();
  await userEvent.click(tabs.getByRole("button", { name: "탭 닫기 지난 대화" }));
  await expect.element(tabs.getByRole("link", { name: "지난 대화" })).not.toBeInTheDocument();
  expect(app.router.state.location.pathname).toBe("/");
});

it("keeps an unanswered result visible even when a second run is still active", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockReset().mockResolvedValue({
    ok: true,
    value: {
      study: { status: "running", hypothesis: "가설 확인" },
      questions: [{ status: "open", kind: "next_step", question: "조건을 다시 확인할까요?" }],
      runs: [{ status: "running" }],
    },
  });
  using app = launch();
  await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Real app launch and navigation
  await expect.element(screen.getByRole("region", { name: "검토 필요" })).toBeVisible();
  expect(app.router.state.location.pathname).toBe("/");
});

it("keeps Home open if the user starts writing before study checks finish", async () => {
  using _locale = researchLocaleScope("ko");
  const pending = Promise.withResolvers<unknown>();
  state.read.mockReset().mockReturnValue(pending.promise);
  using app = launch();
  await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Exercise launch while reads are pending.
  const question = screen.getByRole("textbox", { name: "무엇이 궁금하세요?" });
  await question.fill("내가 작성 중인 질문");
  pending.resolve({ ok: true, value: { study: null } });
  await expectRefreshReady(screen);
  await expect.element(question).toHaveValue("내가 작성 중인 질문");
  await question.fill("");
});

it("stays on Home when a project could not be checked", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockReset().mockResolvedValue({ ok: false, failure: { kind: "unavailable" } });
  using app = launch();
  await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Mount the actual home route.
  await expect.element(screen.getByText(/뒤에 다시 시도해요/)).toBeVisible();
  expect(app.router.state.location.pathname).toBe("/");
});

it("leaves a direct thread link alone and never resumes over a subsequent Home visit", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockReset().mockResolvedValue({ ok: true, value: { study: null } });
  using app = launch("/local/requested");
  await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Exercise a direct link.
  await expect.element(screen.getByRole("link", { name: "홈으로 돌아가기" })).toBeVisible();
  expect(app.router.state.location.pathname).toBe("/local/requested");
  expect(state.read).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("link", { name: "홈으로 돌아가기" }));
  await expectRefreshReady(screen);
  expect(app.router.state.location.pathname).toBe("/");
});

it("opens studies from the same project side by side and remembers a custom layout", async () => {
  using _locale = researchLocaleScope("ko");
  const key = "ntpo:study-layout:v1";
  const previous = localStorage.getItem(key);
  try {
    localStorage.removeItem(key);
    state.read.mockImplementation(
      async ({ projectId, studyId }: { projectId: ProjectId; studyId?: string }) => {
        if (projectId !== "p0") return { ok: true, value: { study: null } };
        return {
          ok: true,
          value: {
            study: {
              projectId,
              studyId: studyId ?? "child",
              hypothesis: studyId === "root" ? "최초 가설" : studyId ? "원래 가설" : "분기한 가설",
              status: "running",
              updatedAt: 1,
            },
            questions: [],
            runs: [],
            targets: [{ targetId: "ssh-0", mode: "ssh", sshHost: studyId ? "old" : "new" }],
            relatedStudyIds: studyId ? [] : ["parent", "root"],
            journal:
              studyId === "root"
                ? []
                : studyId
                  ? [{ kind: "branch", source: "root", text: "측정 환경 선택" }]
                  : [{ kind: "branch", source: "parent", text: "표본 수 변경" }],
          },
        };
      },
    );
    await using screen = await render(<ResearchHome onDefaultChat={() => {}} />);
    const compare = screen.getByRole("region", { name: "결과 비교" });
    expect(compare.getByRole("button", { name: /^(접기|펼치기)$/ }).query()).toBeNull();
    await expect.element(screen.getByText("분기 이유 · 표본 수 변경")).toBeVisible();
    await expect.element(screen.getByText("달라진 항목 · 가설 · 후보 장비")).toBeVisible();
    const path = screen.getByRole("list", { name: "가설 변경 경로" });
    await expect.element(path).toBeVisible();
    expect(path.element().textContent).toMatch(
      /최초 가설.*측정 환경 선택.*원래 가설.*표본 수 변경.*분기한 가설/,
    );
    await path.getByRole("button", { name: /최초 가설/ }).click();
    await expect
      .element(path.getByRole("button", { name: /최초 가설/ }))
      .toHaveAttribute("aria-pressed", "true");
    await screen.getByRole("button", { name: "홈 메뉴" }).click();
    await page.getByRole("menuitem", { name: "홈 구성 바꾸기" }).click();
    expect(screen.getByRole("button", { name: /알림/ }).all()).toHaveLength(0);
    await screen.getByRole("button", { name: "질문 먼저" }).click();
    await screen.getByRole("button", { name: "이 기기에 저장" }).click();
    expect(JSON.parse(localStorage.getItem(key) ?? "{}").order[0]).toBe("new");
    await screen.getByRole("searchbox", { name: "작업 검색" }).fill("표본 수");
    await expect.element(screen.getByText("원래 가설")).not.toBeInTheDocument();
  } finally {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  }
});

it("fits two workspaces without clipping either tab beside a compact review panel", async () => {
  using _locale = researchLocaleScope("ko");
  using app = launch("/local/last");
  await using screen = await render(
    <div style={{ width: 444 }}>
      <RouterProvider router={app.router} />
    </div>,
    { router: false }, // Real route history and tab registration.
  );
  const tabs = screen.getByRole("navigation", { name: "열린 작업" });
  const last = tabs.getByRole("link", { name: "지난 대화" });
  await expect.element(last).toBeVisible();
  await app.router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: "local", threadId: "next" },
  });
  const next = tabs.getByRole("link", { name: "다음 대화" });
  await expect.element(next).toBeVisible();
  const strip = next.element().parentElement!.parentElement!;
  expect(strip.scrollWidth).toBeLessThanOrEqual(strip.clientWidth + 1);
  expect(last.element().parentElement!.clientWidth).toBeGreaterThan(110);

  for (const threadId of ["third", "next"]) {
    await app.router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: "local", threadId },
    });
    // The tab list is recorded on route resolution, after the link has rendered.
    await vi.waitFor(() => {
      expect(app.router.state.resolvedLocation?.pathname).toBe("/local/" + threadId);
      const active = tabs.element().querySelector('[data-workspace-link="current"]');
      expect(active?.getAttribute("href")).toBe("/local/" + threadId);
    });
  }
  const frame = tabs.element().parentElement!;
  frame.style.width = "360px";
  const current = next.element().parentElement!;
  const rail = current.parentElement!;
  await vi.waitFor(() => {
    expect(current.getBoundingClientRect().width).toBeCloseTo(rail.clientWidth, 0);
    expect(current.getBoundingClientRect().left).toBeCloseTo(rail.getBoundingClientRect().left, 0);
  });
  frame.style.width = "468px";
  await vi.waitFor(() => {
    const gap = 4;
    const expectedWidth = (rail.clientWidth - gap) / 2;
    expect(current.getBoundingClientRect().width).toBeCloseTo(expectedWidth, 0);
    const offset = current.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    // Either position is valid as long as two whole tabs fit.
    const distance = Math.min(Math.abs(offset), Math.abs(offset - (expectedWidth + gap)));
    expect(distance).toBeLessThanOrEqual(1);
  });
});

it("keeps icon-only tabs selectable and closes the current one from the workspace menu", async () => {
  using _locale = researchLocaleScope("ko");
  using app = launch("/local/last");
  await using screen = await render(
    <div style={{ width: 170 }}>
      <RouterProvider router={app.router} />
    </div>,
    { router: false }, // Real route history and tab registration.
  );
  const tabs = screen.getByRole("navigation", { name: "열린 작업" });
  const tab = tabs.getByRole("link", { name: "지난 대화" });
  await expect.element(tab).toBeVisible();
  await expect
    .element(tabs.getByRole("button", { name: "탭 닫기 지난 대화" }))
    .not.toBeInTheDocument();
  await tabs.getByRole("button", { name: "열린 작업 목록" }).click();
  await page.getByRole("menuitem", { name: "현재 탭 닫기" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/"));
  await expect.element(tab).not.toBeInTheDocument();
});

it("navigates the visible tab strip and closes to the adjacent workspace", async () => {
  using _locale = researchLocaleScope("ko");
  using app = launch("/local/last");
  await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Real route history and tab registration
  const tabs = screen.getByRole("navigation", { name: "열린 작업" });
  const last = tabs.getByRole("link", { name: "지난 대화" });
  await expect.element(last).toBeVisible();
  await app.router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: "local", threadId: "next" },
  });
  const next = tabs.getByRole("link", { name: "다음 대화" });
  await expect.element(next).toBeVisible();
  const list = tabs.getByRole("button", { name: "열린 작업 목록" });
  await list.click();
  await expect.element(page.getByRole("menuitem", { name: "지난 대화" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(list).toHaveFocus();
  await list.click();
  await page.getByRole("menuitem", { name: "지난 대화" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/local/last"));
  await next.click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/local/next"));
  next.element().focus();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(last).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/local/last"));
  await tabs.getByRole("link", { name: "다음 대화" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/local/next"));
  await tabs.getByRole("link", { name: "지난 대화" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/local/last"));
  await tabs.getByRole("button", { name: "탭 닫기 지난 대화" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/local/next"));
  await expect.element(last).not.toBeInTheDocument();
  await tabs.getByRole("button", { name: "탭 닫기 다음 대화" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/"));
});

it("starts a chat in the selected project in one click without opening a menu", async () => {
  using _locale = researchLocaleScope("ko");
  state.create.mockClear();
  state.read.mockReset().mockResolvedValue({ ok: true, value: { study: null } });
  await using screen = await render(<ResearchHome onDefaultChat={() => {}} />);
  await screen.getByRole("button", { name: /^프로젝트, / }).click();
  await page.getByRole("menuitemradio", { name: "분류 정확도" }).click();
  const strip = screen.getByRole("navigation", { name: "열린 작업" });
  const add = strip.getByRole("button", { name: "새 대화", exact: true });
  await expect.element(add).toBeVisible();
  const key = scopedThreadKey(
    scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("home-thread")),
  );
  setWorkspaceView(key, "report");
  await add.click();
  expect(state.create).toHaveBeenCalledExactlyOnceWith({ environmentId: "local", projectId: "p0" });
  expect(page.getByRole("menu").elements()).toHaveLength(0);
  await vi.waitFor(() => expect(chosenWorkspaceView(key)).toBe("chat"));
});

it("pins a background tab, closes the rest and reopens from the tab menu", async () => {
  using _locale = researchLocaleScope("ko");
  using app = launch("/local/last");
  await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Real routes exercise close and restore.
  const tabs = screen.getByRole("navigation", { name: "열린 작업" });
  const last = tabs.getByRole("link", { name: "지난 대화" });
  await expect.element(last).toBeVisible();
  await app.router.navigate({ href: "/local/next" });
  const next = tabs.getByRole("link", { name: "다음 대화" });
  await next.click({ button: "right" });
  await page.getByRole("menuitem", { name: "탭 고정", exact: true }).click();
  await vi.waitFor(() =>
    expect(tabs.getByRole("link").elements()[1]?.textContent).toContain("다음 대화"),
  );
  await last.click();
  await next.click({ button: "right" });
  await page.getByRole("menuitem", { name: "다른 탭 닫기" }).click();
  await expect.element(last).not.toBeInTheDocument();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/local/next"));
  await tabs.getByRole("button", { name: "열린 작업 목록" }).click();
  await page.getByRole("menuitem", { name: /지난 대화/ }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/local/last"));
});

it("keeps pinned tabs when closing a group from the New chat tab context menu", async () => {
  using _locale = researchLocaleScope("ko");
  using app = launch("/local/last");
  await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Real tab lifecycle
  const tabs = screen.getByRole("navigation", { name: "열린 작업" });
  const last = tabs.getByRole("link", { name: "지난 대화" });
  await last.click({ button: "right" });
  await page.getByRole("menuitem", { name: "탭 고정", exact: true }).click();
  await app.router.navigate({ href: "/local/next" });
  const next = tabs.getByRole("link", { name: "다음 대화" });
  await expect.element(next).toBeVisible();
  await tabs.getByRole("link", { name: "새 대화", exact: true }).click({ button: "right" });
  const close = page.getByRole("menuitem", { name: "고정하지 않은 탭 닫기" });
  await expect.element(close).toBeVisible();
  expect(page.getByRole("menuitem").elements()).toHaveLength(1);
  await close.click();
  await expect.element(next).not.toBeInTheDocument();
  await expect.element(last).toBeVisible();
});

it("filters by project, finds a machine alias and restores a matched run on reopening", async () => {
  using _locale = researchLocaleScope("ko");
  using app = launch();
  state.read.mockImplementation(async ({ projectId }: { projectId: ProjectId }) => ({
    ok: true,
    value: {
      study: {
        projectId,
        studyId: "lookup",
        threadId: "last",
        hypothesis: "비교 " + projectId,
        status: "awaiting_plan",
      },
      questions: [],
      runs: [
        {
          runId: "run-" + projectId,
          conditionLabel: "비교 조건",
          targetId: "cpu",
          status: "completed",
        },
      ],
      journal: [{ kind: "observation", text: "중앙값 변화", runId: "run-" + projectId }],
    },
  }));
  const threadKey = scopedThreadKey(
    scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("last")),
  );
  const key = "ntpo:reading:v1:study:" + JSON.stringify([threadKey, "p1"]);
  const before = localStorage.getItem(key);
  try {
    await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Exercise the same thread twice
    const search = screen.getByRole("searchbox", { name: "작업 검색" });
    await search.fill("WORKSTATION-7");
    await expect.element(screen.getByText("비교 p0")).toBeVisible();
    await screen.getByRole("button", { name: "작업 범위" }).click();
    await page.getByRole("menuitemradio", { name: /응답 시간/ }).click();
    await expect.element(screen.getByText("비교 p0")).not.toBeInTheDocument();
    await search.fill("중앙값");
    await screen.getByRole("button", { name: /run-p1/ }).click();
    const back = screen.getByRole("link", { name: "홈으로 돌아가기" });
    await expect.element(back).toBeVisible();
    await back.click();
    await screen.getByText("비교 p1").click();
    await expect.element(back).toBeVisible();
    expect(JSON.parse(localStorage.getItem(key) ?? "null")).toEqual({
      id: "lookup",
      run: "run-p1",
    });
  } finally {
    if (before === null) localStorage.removeItem(key);
    else localStorage.setItem(key, before);
  }
});

it("reopens home questions in their own project and clears one without touching another", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockReset().mockResolvedValue({ ok: true, value: { study: null } });
  const home = <ResearchHome onDefaultChat={() => {}} />;
  {
    await using first = await render(home);
    await first.getByRole("button", { name: /^프로젝트, / }).click();
    await page.getByRole("menuitemradio", { name: "응답 시간" }).click();
    await first.getByRole("textbox").fill("시간 작업");
    await first.getByRole("button", { name: /^프로젝트, / }).click();
    await page.getByRole("menuitemradio", { name: "알림 방식" }).click();
    expect(first.getByRole("textbox").element()).toHaveValue("");
    await first.getByRole("textbox").fill("알림 작업");
  }
  await using second = await render(
    <RegistryContext.Provider value={AtomRegistry.make()}>{home}</RegistryContext.Provider>,
  );
  await expect.element(second.getByRole("textbox")).toHaveValue("알림 작업");
  await second.getByRole("button", { name: "질문 지우기" }).click();
  await second.getByRole("button", { name: /^프로젝트, / }).click();
  await page.getByRole("menuitemradio", { name: "응답 시간" }).click();
  await expect.element(second.getByRole("textbox")).toHaveValue("시간 작업");
  await second.getByRole("button", { name: "질문 지우기" }).click();
});
it("keeps the research mode when switching to a project with no saved question", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockReset().mockResolvedValue({ ok: true, value: { study: null } });
  const registry = AtomRegistry.make();
  await using screen = await render(
    <RegistryContext.Provider value={registry}>
      <ResearchHome onDefaultChat={() => {}} />
    </RegistryContext.Provider>,
  );
  await screen.getByRole("button", { name: "연구 설계", exact: true }).click();
  await screen.getByRole("button", { name: /^프로젝트, / }).click();
  await page.getByRole("menuitemradio", { name: "분류 정확도" }).click();
  await expect.element(screen.getByRole("textbox", { name: "무엇이 궁금하세요?" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "인터뷰 시작" })).toBeDisabled();
  const key = registry.get(projectDraft);
  if (!key) throw new Error("Missing project selection");
  await act(() => {
    const draft = { guided: true, question: "왜 차이가 날까?", reviewProject: key };
    registry.set(questionDraft(key), draft);
  });
  await expect.element(screen.getByRole("button", { name: "보내기" })).toBeEnabled();
});
it("opens the measured result, even when another run is active, and keeps the home draft", async () => {
  using _locale = researchLocaleScope("ko");
  using app = launch();
  const studyId = "latency";
  state.read.mockImplementation(async ({ projectId }) => ({
    ok: true,
    value:
      projectId !== "p0"
        ? { study: null }
        : {
            study: {
              projectId,
              studyId,
              threadId: "last",
              hypothesis: "캐시 비교",
              status: "running",
            },
            questions: [
              { kind: "next_step", status: "open", question: "캐시 비교: 다음 조건을 검토할까요?" },
            ],
            runs: [
              { runId: "live", status: "running", targetId: "gpu", conditionLabel: "두 번째 측정" },
              {
                runId: "older",
                status: "completed",
                finishedAt: 3,
                baselineValue: 30,
                conditionValue: 12,
                unit: "ms",
              },
              {
                runId: "done",
                status: "completed",
                finishedAt: 9,
                baselineValue: 12,
                conditionValue: 0,
                unit: "ms",
              },
            ],
            targets: [{ targetId: "gpu", mode: "ssh", sshHost: "spark-02" }],
          },
  }));
  const ref = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("last"));
  const scope = JSON.stringify([scopedThreadKey(ref), "p0"]);
  const key = "ntpo:reading:v1:study:" + scope;
  const pane = "ntpo:reading:v1:pane:" + JSON.stringify([scope, studyId]);
  const old = [key, pane].map((k) => localStorage.getItem(k));
  const previousPanels = useRightPanelStore.getState();
  previousPanels.open(ref, "files");
  try {
    await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Exercise the actual destination.
    const attention = screen.getByRole("region", { name: "검토 필요" });
    await expect.element(attention.getByText("12 ms → 0 ms")).toBeVisible();
    await expect.element(attention.getByText("다음 조건을 검토할까요?")).toBeVisible();
    await expect.element(attention.getByText(/spark-02/)).toBeVisible();
    expect(screen.getByText("캐시 비교", { exact: true }).all()).toHaveLength(1);
    const draft = screen.getByRole("textbox", { name: "무엇이 궁금하세요?" });
    await draft.fill("결과를 비교하는 방법");
    await screen.getByRole("button", { name: "진행 중 1", exact: true }).click();
    await expect
      .element(screen.getByRole("region", { name: "진행 중" }).getByText("두 번째 측정"))
      .toBeVisible();
    await expect.element(draft).toHaveValue("결과를 비교하는 방법");
    await draft.fill("");
    await screen.getByRole("button", { name: "검토 필요 1", exact: true }).click();
    await attention.getByRole("button", { name: /근거 보기/ }).click();
    await expect.element(screen.getByRole("link", { name: "홈으로 돌아가기" })).toBeVisible();
    const tabs = screen.getByRole("navigation", { name: "열린 작업" });
    await expect.element(tabs.getByRole("link", { name: "캐시 비교", exact: true })).toBeVisible();
    await act(() => setWorkspaceView(scopedThreadKey(ref), "chat"));
    await expect.element(tabs.getByRole("link", { name: "지난 대화", exact: true })).toBeVisible();
    await act(() => setWorkspaceView(scopedThreadKey(ref), "report"));
    await expect.element(tabs.getByRole("link", { name: "캐시 비교", exact: true })).toBeVisible();
    expect(chosenWorkspaceView(scopedThreadKey(ref))).toBe("report");
    const currentPanel = useRightPanelStore.getState().byThreadKey[scopedThreadKey(ref)];
    expect(currentPanel?.activeSurfaceId).toBe("research");
    expect(currentPanel?.surfaces.some((item) => item.kind === "files")).toBe(true);
    expect(JSON.parse(localStorage.getItem(key) ?? "null")).toEqual({ id: studyId, run: "done" });
    expect(localStorage.getItem(pane)).toBe("evidence");
  } finally {
    useRightPanelStore.setState(previousPanels);
    [key, pane].forEach((k, i) => {
      const value = old[i];
      if (value != null) localStorage.setItem(k, value);
      else localStorage.removeItem(k);
    });
  }
});

it("flags an unreachable run, searches by its SSH alias and clears a filter with no matches", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockImplementation(async ({ projectId }) => ({
    ok: true,
    value:
      projectId !== "p1"
        ? { study: null }
        : {
            study: { projectId, studyId: "task", hypothesis: "로그 확인", status: "running" },
            questions: [],
            runs: [
              {
                runId: "remote",
                status: "running",
                transportState: "disconnected",
                targetId: "ssh-0",
                conditionLabel: "같은 설정으로 다시 측정",
              },
            ],
            targets: [{ targetId: "ssh-0", mode: "ssh", sshHost: "remote-A" }],
          },
  }));
  await using screen = await render(<ResearchHome onDefaultChat={() => {}} />);
  const attention = screen.getByRole("region", { name: "검토 필요" });
  await expect.element(attention.getByText("상태 확인 필요")).toBeVisible();
  const search = screen.getByRole("searchbox", { name: "작업 검색" });
  await search.fill("REMOTE-A");
  await expect.element(attention.getByText("로그 확인")).toBeVisible();
  await search.fill("missing");
  await screen.getByRole("button", { name: "필터 초기화" }).click();
  await expect.element(search).toHaveValue("");
  await expect.element(attention.getByText("로그 확인")).toBeVisible();
});

function chat(id: string, title: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title,
    projectId: "p0",
    environmentId: "local",
    runtime: { status: "running" },
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingBackgroundTasks: [],
    archivedAt: null,
    deletedAt: null,
    sideChatOf: null,
    lineage: { relationshipToParent: null },
    source: {},
    updatedAt: "2026-12-13T01:20:00Z",
    ...overrides,
  };
}

it("combines live chats and studies, keeps questions on Home, and opens the chat without sending", async () => {
  using _locale = researchLocaleScope("ko");
  using app = launch();
  state.read.mockReset().mockImplementation(async ({ projectId }) => ({
    ok: true,
    value:
      projectId !== "p1"
        ? { study: null }
        : {
            study: {
              projectId,
              studyId: "study",
              hypothesis: "캐시 크기별 지연 시간",
              status: "running",
            },
            questions: [],
            runs: [
              { status: "running", conditionLabel: "반복 측정", targetId: "gpu", runId: "live" },
            ],
            targets: [{ targetId: "gpu", mode: "ssh", sshHost: "spark-02" }],
          },
  }));
  state.threads.mockReturnValue([
    chat("next", "분류 기준 선택", { hasPendingUserInput: true }),
    chat("approval", "파일 변경 확인", { hasPendingApprovals: true }),
    chat("live", "검색 결과 정리"),
    chat("done", "종료한 대화", { runtime: null }),
    chat("gone", "삭제한 대화", { deletedAt: "2026-12-13" }),
    chat("past", "보관한 대화", { archivedAt: "2026-12-13" }),
    chat("side", "하위 대화", { sideChatOf: "next" }),
  ]);
  const before = useRightPanelStore.getState();
  const priorWidth = window.innerWidth;
  const priorHeight = window.innerHeight;
  state.create.mockClear();
  try {
    await using screen = await render(<RouterProvider router={app.router} />, { router: false }); // Real home launch and thread links.
    await expect.element(screen.getByRole("button", { name: "전체 4", exact: true })).toBeVisible();
    const attention = screen.getByRole("region", { name: "검토 필요" });
    const live = screen.getByRole("region", { name: "진행 중" });
    await expect.element(attention.getByText("답변 대기")).toBeVisible();
    await expect.element(attention.getByText("승인 요청")).toBeVisible();
    await expect.element(live.getByText("검색 결과 정리")).toBeVisible();
    await expect.element(live.getByText("캐시 크기별 지연 시간")).toBeVisible();
    await screen.getByRole("button", { name: "진행 중 2", exact: true }).click();
    await expect.element(attention).not.toBeInTheDocument();
    await expect.element(live.getByText("검색 결과 정리")).toBeVisible();
    await screen.getByRole("button", { name: "검토 필요 2", exact: true }).click();
    const search = screen.getByRole("searchbox", { name: "작업 검색" });
    await search.fill("분류 기준");
    await expect.element(attention.getByText("파일 변경 확인")).not.toBeInTheDocument();
    await expect.element(attention.getByText("분류 기준 선택")).toBeVisible();
    await search.fill("");
    await screen.getByRole("button", { name: "전체 4", exact: true }).click();
    expect(screen.getByText(/종료한 대화|삭제한 대화|보관한 대화|하위 대화/).all()).toHaveLength(0);
    expect(app.router.state.location.pathname).toBe("/");
    await page.viewport(430, 900);
    const ref = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("next"));
    const key = scopedThreadKey(ref);
    before.open(ref, "research");
    before.setMaximized(ref, true);
    setWorkspaceView(key, "report");
    await attention.getByRole("button", { name: /분류 기준 선택/ }).click();
    await expect.element(screen.getByRole("link", { name: "홈으로 돌아가기" })).toBeVisible();
    expect(app.router.state.location.pathname).toBe("/local/next");
    expect(chosenWorkspaceView(key)).toBe("chat");
    const panel = useRightPanelStore.getState().byThreadKey[key];
    expect(panel?.isOpen).toBe(false);
    expect(panel?.activeSurfaceId).toBe("research");
    expect(state.create).not.toHaveBeenCalled();
  } finally {
    useRightPanelStore.setState(before);
    await page.viewport(priorWidth, priorHeight);
    state.threads.mockReturnValue([]);
  }
});

it("lets me hide active chats, keeps the preference and leaves a fresh Home ready to type", async () => {
  using _locale = researchLocaleScope("ko");
  const key = "ntpo:study-layout:v1";
  const previous = localStorage.getItem(key);
  state.read.mockReset().mockResolvedValue({ ok: true, value: { study: null } });
  state.threads.mockReturnValue([chat("live", "자료 정리")]);
  try {
    await using screen = await render(<ResearchHome onDefaultChat={() => {}} />);
    await expect.element(screen.getByText("자료 정리")).toBeVisible();
    await screen.getByRole("button", { name: "홈 메뉴" }).click();
    await page.getByRole("menuitem", { name: "홈 구성 바꾸기" }).click();
    await screen.getByRole("checkbox", { name: "진행 중이거나 응답을 기다리는 대화 표시" }).click();
    await screen.getByRole("button", { name: "이 기기에 저장" }).click();
    await screen.rerender(<ResearchHome key="reopened" onDefaultChat={() => {}} />);
    await expect.element(screen.getByText("자료 정리")).not.toBeInTheDocument();
    await expect.element(screen.getByRole("searchbox")).not.toBeInTheDocument();
    await expect.element(screen.getByRole("textbox", { name: "무엇이 궁금하세요?" })).toBeVisible();
  } finally {
    state.threads.mockReturnValue([]);
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  }
});

it("moves a live chat to review and removes it after completion without losing a new draft", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockReset().mockResolvedValue({ ok: true, value: { study: null } });
  const current = chat("running", "번역 검토");
  state.threads.mockReturnValue([current]);
  try {
    await using screen = await render(<ResearchHome onDefaultChat={() => {}} />);
    await expect
      .element(screen.getByRole("region", { name: "진행 중" }).getByText(current.title))
      .toBeVisible();
    const draft = screen.getByRole("textbox", { name: "무엇이 궁금하세요?" });
    await draft.fill("검토한 자료에서 중요한 차이는?");
    state.threads.mockReturnValue([{ ...current, hasPendingUserInput: true }]);
    await screen.rerender(<ResearchHome onDefaultChat={() => {}} />);
    await expect
      .element(screen.getByRole("region", { name: "검토 필요" }).getByText(current.title))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "진행 중 0", exact: true }))
      .toBeVisible();
    await expect.element(draft).toHaveValue("검토한 자료에서 중요한 차이는?");
    state.threads.mockReturnValue([{ ...current, runtime: { status: "idle" } }]);
    await screen.rerender(<ResearchHome onDefaultChat={() => {}} />);
    await expect.element(screen.getByText(current.title)).not.toBeInTheDocument();
    await expect.element(screen.getByRole("searchbox")).not.toBeInTheDocument();
    await expect.element(draft).toHaveValue("검토한 자료에서 중요한 차이는?");
    await draft.fill("");
  } finally {
    state.threads.mockReturnValue([]);
  }
});

it.each(["plan_approval", "next_step"])(
  "opens a %s review from Home in the full window",
  async (kind) => {
    using _locale = researchLocaleScope("ko");
    using app = launch();
    const before = useRightPanelStore.getState();
    const ref = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("review-" + kind));
    state.read.mockImplementation(async ({ projectId }: { projectId: string }) => ({
      ok: true,
      value:
        projectId === "p0"
          ? {
              study: {
                studyId: "study",
                projectId,
                threadId: ref.threadId,
                hypothesis: "검토할 연구",
                status: "awaiting_plan",
                updatedAt: 1,
              },
              runs: [],
              targets: [],
              questions: [{ status: "open", kind, question: "조건을 확인할까요?" }],
              latestReportId: kind === "next_step" ? "results" : null,
            }
          : { study: null },
    }));
    try {
      await using screen = await render(<RouterProvider router={app.router} />, { router: false });
      await screen
        .getByRole("region", { name: "검토 필요" })
        .getByRole("button", { name: /검토할 연구/ })
        .click();
      await vi.waitFor(() =>
        expect(useRightPanelStore.getState().byThreadKey[scopedThreadKey(ref)]?.maximized).toBe(
          true,
        ),
      );
    } finally {
      useRightPanelStore.setState(before, true);
    }
  },
);
it("opens a pending offline target only in the matching environment and publishes a minimal snapshot", async () => {
  using _locale = researchLocaleScope("ko");
  using app = launch();
  const { save, target, read } = mockBridge();
  state.read.mockImplementation(read);
  try {
    await using screen = await render(<RouterProvider router={app.router} />, { router: false });
    await expect.element(screen.getByRole("link", { name: "홈으로 돌아가기" })).toBeVisible();
    expect(target).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]?.[0]).toMatchObject({
      environmentId: "local",
      studyId: "bridge",
      status: "failed",
      exitCode: 1,
    });
    expect(JSON.stringify(save.mock.calls)).not.toMatch(/SECRET|PRIVATE/);
  } finally {
    vi.unstubAllGlobals();
  }
});
it("keeps normal thread restoration when the desktop has no loop target", async () => {
  using app = launch();
  vi.stubGlobal("ntpoLoops", { target: async () => null, save: async () => true });
  state.read.mockReset().mockResolvedValue({ ok: true, value: { study: null } });
  try {
    await using screen = await render(<RouterProvider router={app.router} />, { router: false });
    await expect.element(screen.getByRole("link", { name: "홈으로 돌아가기" })).toBeVisible();
    expect(app.router.state.location.pathname).toBe("/local/last");
  } finally {
    vi.unstubAllGlobals();
  }
});

async function expectRefreshReady(screen: { getByRole: typeof page.getByRole }) {
  await screen.getByRole("button", { name: "홈 메뉴" }).click();
  await expect.element(page.getByRole("menuitem", { name: "새로고침" })).toBeEnabled();
  await userEvent.keyboard("{Escape}");
}
