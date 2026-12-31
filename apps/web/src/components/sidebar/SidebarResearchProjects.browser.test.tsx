import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { setWorkspaceView } from "~/research/shell/workspaceView";
import { scopeProjectRef, scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import { page, userEvent } from "vite-plus/test/browser";
import { EnvironmentId, ProjectId, ThreadId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";

import { act, render, stubGlobal } from "../../../test/render";
import { researchLocaleScope } from "~/research/harness.testkit";
import { ResearchHome } from "~/research/home/ResearchHome";
import { SidebarProvider } from "../ui/sidebar";
import { SidebarResearchProjects } from "./SidebarResearchProjects";
import { conversationsOpenKey } from "./projectConversations";
import { useUiStateStore } from "~/uiStateStore";
import "~/index.css";

const noConversations = { conversations: new Map(), renderConversations: () => null };

const state = vi.hoisted(() => ({
  noProjects: false,
  read: vi.fn(),
  enabled: vi.fn<(environmentId: string, kind: string) => boolean>(),
  alert: vi.fn<(body: string, onClick: () => void, silent: boolean) => void>(),
}));
vi.mock("~/components/ntpoBot/studyAlerts", () => ({
  useBotStudyAlerts: () => state.enabled,
  showBotStudyAlert: state.alert,
}));
const noProjects: never[] = [];
const projects = ["분류 정확도", "응답 시간", "알림 방식", "의미 검색"].map((title, index) => ({
  id: ProjectId.make("p" + index),
  title,
  environmentId: EnvironmentId.make(index === 1 ? "gpu" : "local"),
  workspaceRoot: "/projects/p" + index,
  repositoryIdentity: null,
  defaultModelSelection: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  scripts: [],
}));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useProjects: () => (state.noProjects ? noProjects : projects),
  useQuietThreadShells: () => [
    { id: "loose", environmentId: "local", projectId: "p0", title: "메모 대화", archivedAt: null },
    {
      id: "channel-member-bot:sample",
      environmentId: "local",
      projectId: "p0",
      title: "봇 기본 대화",
      archivedAt: null,
    },
    { id: "tp1", environmentId: "gpu", projectId: "p1", title: "원격 대화", archivedAt: null },
  ],
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  useEnvironmentIdentities: () => [
    { environmentId: "local", label: "연구실 PC" },
    { environmentId: "gpu", label: "gpu-02" },
  ],
}));
vi.mock("~/research/environmentClient", async () => {
  const { Atom } = await import("effect/reactivity");
  const permissions = Atom.make({});
  return {
    researchPermissionsAtom: () => permissions,
    environmentResearchClient: () => ({ studyStateGet: state.read }),
  };
});
vi.mock("~/hooks/useScratchProject", () => ({
  useScratchProject: () => ({ scratchEnvironmentId: () => "local" }),
}));
const groups = projects.map((project) => ({ projectKey: project.id, memberProjects: [project] }));
const setOpen = (open: boolean) =>
  useUiStateStore.getState().setProjectExpanded(
    projects.map((p) => conversationsOpenKey(`${p.environmentId}:${p.id}`)),
    open,
  );
function setup() {
  setOpen(true);
  state.alert.mockClear();
  state.enabled.mockReset().mockReturnValue(false);
  state.read.mockReset().mockImplementation(async ({ projectId }: { projectId: string }) => {
    const review = projectId === "p0";
    const running = projectId === "p1";
    const hypothesis = review
      ? "예시를 추가하면 정답률이 높아진다"
      : running
        ? "캐시를 사용하면 지연이 줄어든다"
        : "알림 횟수와 재방문율";
    return {
      ok: true,
      value: {
        study:
          projectId === "p3"
            ? null
            : {
                projectId,
                studyId: "s" + projectId,
                threadId: "t" + projectId,
                status: running ? "running" : "awaiting_plan",
                hypothesis,
              },
        questions: running
          ? []
          : [
              {
                status: "open",
                kind: review ? "next_step" : "plan_approval",
                question: "계속할까요?",
              },
            ],
        runs: running ? [{ status: "running" }] : [],
      },
    };
  });
}
it("shows project studies without filtering the list and opens the report on its own machine", async () => {
  using _locale = researchLocaleScope("ko");
  setup();
  const scope = vi.fn();
  const root = createRootRoute({
    component: () => (
      <SidebarProvider>
        <aside className="w-80 bg-sidebar text-sidebar-foreground">
          <SidebarResearchProjects
            {...noConversations}
            groups={groups}
            scope={[]}
            onScope={scope}
            onAdd={() => {}}
          />
        </aside>
      </SidebarProvider>
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/" }),
      createRoute({ getParentRoute: () => root, path: "/$environmentId/$threadId" }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await using screen = await render(<RouterProvider router={router} />, { router: false }); // Track real thread route changes with the sidebar still mounted.
  const review = screen.getByRole("button", { name: /예시를 추가하면.*결과 검토/ });
  await expect.element(review).toBeVisible();
  await review.hover();
  await expect.element(page.getByText("결과 검토 · 분류 정확도 · 연구실 PC")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /알림 횟수.*계획 승인/ })).toBeVisible();
  await expect.element(screen.getByText("gpu-02")).toBeVisible();
  const project = screen.getByRole("button", { name: /응답 시간.*gpu-02/ });
  await project.click();
  await expect.element(project).toHaveAttribute("aria-expanded", "false");
  await expect
    .element(screen.getByText("캐시를 사용하면", { exact: false }))
    .not.toBeInTheDocument();
  await project.click();
  expect(scope).not.toHaveBeenCalled();
  const task = screen.getByRole("button", { name: /캐시를 사용하면/ });
  await task.click();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/gpu/tp1"));
  await expect.element(task).toHaveAttribute("aria-current", "page");
  const threadKey = scopedThreadKey(
    scopeThreadRef(EnvironmentId.make("gpu"), ThreadId.make("tp1")),
  );
  await act(() => setWorkspaceView(threadKey, "chat"));
  await expect.element(task).not.toHaveAttribute("aria-current");
  await act(() => setWorkspaceView(threadKey, "report"));
  await expect.element(task).toHaveAttribute("aria-current", "page");
  await router.navigate({ to: "/" });
  await expect.element(task).not.toHaveAttribute("aria-current");
});
it("keeps a scratch question local when switching to a project on another machine", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1280, 720);
  setup();
  await using screen = await render(
    <SidebarProvider>
      <SidebarResearchProjects
        {...noConversations}
        groups={groups}
        scope={[]}
        onScope={() => {}}
        onAdd={() => {}}
      />
      <ResearchHome onDefaultChat={() => {}} />
    </SidebarProvider>,
  );
  const question = screen.getByRole("textbox", { name: "무엇이 궁금하세요?" });
  await question.fill("기존 질문");
  expect(state.read).toHaveBeenCalledTimes(projects.length);
  await screen.getByRole("button", { name: "응답 시간 · 새 작업" }).click();
  await expect.element(question).toHaveValue("");
  await expect
    .element(screen.getByRole("button", { name: "프로젝트, 응답 시간", exact: true }))
    .toBeVisible();
  await screen.getByRole("button", { name: "프로젝트, 응답 시간", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "프로젝트 없이 시작" }).click();
  await expect.element(question).toHaveValue("기존 질문");
  await screen.getByRole("button", { name: "질문 지우기" }).click();
});

it("keeps research on when a new study starts from the sidebar twice", async () => {
  using _locale = researchLocaleScope("ko");
  using _bridge = stubGlobal("reviewBridge", {
    onClose: () => () => {},
    call: async () => ({ ok: true, revision: 1, data: [] }),
  });
  await page.viewport(1280, 720);
  setup();
  await using screen = await render(
    <SidebarProvider>
      <SidebarResearchProjects
        {...noConversations}
        groups={groups}
        scope={[]}
        onScope={() => {}}
        onAdd={() => {}}
      />
      <ResearchHome onDefaultChat={() => {}} />
    </SidebarProvider>,
  );
  const design = screen.getByRole("button", { name: "연구 설계", exact: true });
  const add = screen.getByRole("button", { name: "연구 추가" });
  const field = screen.getByRole("textbox", { name: "무엇이 궁금하세요?" });
  await design.click();
  await expect.element(design).toHaveAttribute("aria-pressed", "false");
  for (const _ of [1, 2]) {
    await add.click();
    await page.getByRole("menuitem", { name: "새 연구 설계" }).click();
    await expect.element(field).toHaveFocus();
    await expect.element(design).toHaveAttribute("aria-pressed", "true");
  }
});

it("says on a folded project what its conversations and tasks ask for", async () => {
  using _locale = researchLocaleScope("ko");
  setup();
  setOpen(false);
  const asking = { rows: [], shownSettled: 0, yours: 1, working: true, unread: true };
  const conversations = new Map([["local:p0", asking]]);
  await using screen = await render(
    <SidebarProvider>
      <SidebarResearchProjects
        groups={groups}
        scope={[]}
        onScope={() => {}}
        onAdd={() => {}}
        conversations={conversations}
        renderConversations={(project) => <p>{project.title} 대화 목록</p>}
      />
    </SidebarProvider>,
  );
  // One conversation and one result review wait on the user.
  const row = screen.getByRole("button", { name: /분류 정확도.*Working.*Your turn 2/ });
  await expect.element(row).toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByText("분류 정확도 대화 목록")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: /응답 시간.*Working/ })).toBeVisible();
  await row.click();
  await expect.element(screen.getByText("분류 정확도 대화 목록")).toBeVisible();
  await expect.element(screen.getByText(/Your turn 2/)).not.toBeInTheDocument();
});

it("lists only the filtered projects, and an archived one only for unfinished conversations", async () => {
  using _locale = researchLocaleScope("ko");
  setup();
  const archived: { title: string; archivedAt?: string } = projects[3]!;
  archived.archivedAt = "2026-01-02T00:00:00.000Z";
  using _archived = { [Symbol.dispose]: () => void delete archived.archivedAt };
  const held = (rows: number, shownSettled: number) => ({
    rows: Array.from({ length: rows }) as never[],
    shownSettled,
    yours: 0,
    working: false,
    unread: false,
  });
  const list = (scope: readonly string[], conversations: ReturnType<typeof held>) => (
    <SidebarProvider>
      <SidebarResearchProjects
        groups={groups}
        scope={scope}
        onScope={() => {}}
        onAdd={() => {}}
        conversations={new Map([["local:p3", conversations]])}
        renderConversations={() => null}
      />
    </SidebarProvider>
  );
  await using screen = await render(list([], held(2, 1)));
  const old = screen.getByRole("button", { name: /^의미 검색.*연구실 PC/ });
  await expect.element(old).toBeVisible();
  await screen.rerender(list([], held(1, 1)));
  await expect.element(old).not.toBeInTheDocument();
  await screen.rerender(list(["p1"], held(1, 1)));
  await expect.element(screen.getByRole("button", { name: /^응답 시간/ }).first()).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: /^분류 정확도/ }))
    .not.toBeInTheDocument();
});

it("opens project and study context menus without activating the row", async () => {
  using _locale = researchLocaleScope("ko");
  setup();
  const scope = vi.fn();
  await using screen = await render(
    <SidebarProvider>
      <SidebarResearchProjects
        {...noConversations}
        groups={groups}
        scope={[]}
        onScope={scope}
        onAdd={() => {}}
      />
    </SidebarProvider>,
  );
  const row = screen.getByRole("button", { name: /응답 시간.*gpu-02/ });
  await row.click({ button: "right" });
  expect(scope).not.toHaveBeenCalled();
  await page.getByRole("menuitem", { name: "이 프로젝트만 보기" }).click();
  expect(scope).toHaveBeenCalledWith(["p1"]);
  const study = screen.getByRole("button", { name: /캐시를 사용하면/ });
  study.element().focus();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await expect.element(page.getByRole("menuitem", { name: "보고서 열기" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(study).toHaveFocus();
});

it("links local scratch reports and chats without moving their originals", async () => {
  using _locale = researchLocaleScope("ko");
  setup();
  const initial = useComposerDraftStore.getState();
  using _store = { [Symbol.dispose]: () => useComposerDraftStore.setState(initial, true) };
  const draftId = DraftId.make("link-me");
  initial.setProjectDraftThreadId(
    scopeProjectRef(EnvironmentId.make("local"), ProjectId.make("p0")),
    draftId,
    { threadId: ThreadId.make("queued-draft") },
  );
  initial.setPrompt(draftId, "미전송 메모");
  const scratch: { isScratch?: true; title: string }[] = projects.slice(0, 2);
  for (const p of scratch) p.isScratch = true;
  try {
    const renderList = () =>
      render(
        <SidebarProvider>
          <SidebarResearchProjects
            {...noConversations}
            groups={groups}
            scope={[]}
            onScope={() => {}}
            onAdd={() => {}}
          />
        </SidebarProvider>,
      );
    const manage = async () => {
      await page.getByRole("button", { name: /의미 검색.*연구실 PC/ }).click({ button: "right" });
      await page.getByRole("menuitem", { name: "프로젝트에 정리" }).click();
      return page.getByRole("dialog");
    };
    {
      await using first = await renderList();
      await expect.element(first.getByText("결과 검토")).toBeVisible();
      const dialog = await manage();
      await expect.element(dialog.getByText("/projects/p3")).toBeVisible();
      expect(dialog.element().textContent).not.toMatch(/캐시를 사용하면|원격 대화|봇 기본 대화/);
      await dialog.getByRole("checkbox", { name: /예시를 추가하면/ }).click();
      await dialog.getByRole("checkbox", { name: /메모 대화/ }).click();
      await dialog.getByRole("checkbox", { name: /미전송 메모/ }).click();
      await dialog.getByRole("button", { name: "저장" }).click();
      await expect.element(first.getByRole("button", { name: /연결.*메모 대화/ })).toBeVisible();
    }
    await using next = await renderList();
    const alias = next.getByRole("button", { name: /연결.*예시를 추가하면/ });
    await alias.click();
    await vi.waitFor(() => expect(next.router?.state.location.pathname).toBe("/local/tp0"));
    await next.getByRole("button", { name: /연결.*미전송 메모/ }).click();
    await vi.waitFor(() => expect(next.router?.state.location.pathname).toBe("/draft/link-me"));
    const chat = next.getByRole("button", { name: /연결.*메모 대화/ });
    await chat.click();
    await vi.waitFor(() => expect(next.router?.state.location.pathname).toBe("/local/loose"));
    const dialog = await manage();
    await dialog.getByRole("checkbox", { name: /예시를 추가하면/ }).click();
    await dialog.getByRole("checkbox", { name: /메모 대화/ }).click();
    await dialog.getByRole("checkbox", { name: /미전송 메모/ }).click();
    await dialog.getByRole("button", { name: "저장" }).click();
    await expect.element(alias).not.toBeInTheDocument();
    await expect.element(next.getByRole("button", { name: /예시를 추가하면/ })).toBeVisible();
  } finally {
    for (const p of scratch) delete p.isScratch;
  }
});

function watchStudies() {
  setup();
  const read = state.read.getMockImplementation()!;
  const task = {
    runs: [{ runId: "run-p1", status: "running", finishedAt: null as number | null }],
    questions: [] as {
      id: string;
      kind: string;
      status: string;
      createdAt: number;
      question: string;
    }[],
  };
  const local = { ...task, questions: [...task.questions] };
  state.read.mockImplementation(async (input) => {
    const r = await read(input);
    if (input.projectId === "p1") Object.assign(r.value, task);
    if (input.projectId === "p2") Object.assign(r.value, local);
    return r;
  });
  return {
    task,
    local,
    element: (
      <SidebarProvider>
        <SidebarResearchProjects
          {...noConversations}
          groups={groups}
          scope={[]}
          onScope={() => {}}
          onAdd={() => {}}
        />
      </SidebarProvider>
    ),
  };
}

function question(id: string, kind: string, createdAt: number) {
  return { id, kind, status: "open", createdAt, question: "Private research notes" };
}

it("opens the original run from one quiet bot alert for completion and review", async () => {
  using _locale = researchLocaleScope("ko");
  const { task, local, element } = watchStudies();
  state.enabled.mockImplementation((environment) => environment === "gpu");
  await using screen = await render(element);
  const refresh = screen.getByRole("button", { name: "작업 새로고침" });
  await expect.element(refresh).toBeEnabled();
  expect(state.alert).not.toHaveBeenCalled();
  task.runs = [{ runId: "run-p1", status: "completed", finishedAt: 2000 }];
  task.questions = [question("next", "next_step", 2000)];
  local.runs = [{ runId: "run-p1", status: "failed", finishedAt: 2000 }];
  local.questions = [question("approval", "plan_approval", 2100)];
  await refresh.click();
  await expect.element(refresh).toBeEnabled();
  expect(state.alert).toHaveBeenCalledWith("실행 완료", expect.any(Function), true);
  await refresh.click();
  await expect.element(refresh).toBeEnabled();
  expect(state.alert).toHaveBeenCalledOnce();
  state.alert.mock.calls[0]![1]();
  await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/gpu/tp1"));
});

it.each(["completed", "failed", "never_started"])(
  "coalesces a later review for a %s run across repeated and stale snapshots",
  async (status) => {
    using _locale = researchLocaleScope("ko");
    const { task, element } = watchStudies();
    state.enabled.mockReturnValue(true);
    await using screen = await render(element);
    const refresh = screen.getByRole("button", { name: "작업 새로고침" });
    await expect.element(refresh).toBeEnabled();
    const transition = async (next: string, finishedAt: number | null) => {
      task.runs = [{ runId: "run-p1", status: next, finishedAt }];
      await refresh.click();
      await expect.element(refresh).toBeEnabled();
    };
    await transition("unknown", null);
    await transition("running", null);
    expect(state.alert).not.toHaveBeenCalled();
    await transition(status, 3000);
    expect(state.alert).toHaveBeenCalledWith(
      status === "completed" ? "실행 완료" : "실행 실패",
      expect.any(Function),
      status === "completed",
    );
    task.questions = [question("next", "next_step", 3000)];
    await transition(status, 3000);
    await transition("running", null);
    await transition(status, 3000);
    expect(state.alert).toHaveBeenCalledOnce();
  },
);

it("skips existing and disabled events, delivers new approvals immediately and rejects stale links", async () => {
  using _locale = researchLocaleScope("ko");
  const { task, element } = watchStudies();
  task.questions = [question("past", "plan_approval", 1000)];
  state.enabled.mockImplementation((_, kind) => kind === "failure" || kind === "approval");
  await using screen = await render(element);
  const refresh = screen.getByRole("button", { name: "작업 새로고침" });
  await expect.element(refresh).toBeEnabled();
  expect(state.alert).not.toHaveBeenCalled();
  state.enabled.mockReturnValue(false);
  task.runs = [{ runId: "run-p1", status: "failed", finishedAt: 2000 }];
  task.questions = [question("while-off", "direction_change", 2100)];
  await refresh.click();
  await expect.element(refresh).toBeEnabled();
  state.enabled.mockReturnValue(true);
  await refresh.click();
  await expect.element(refresh).toBeEnabled();
  expect(state.alert).not.toHaveBeenCalled();
  task.questions = [question("new", "budget_overrun", 3100)];
  await refresh.click();
  await expect.element(refresh).toBeEnabled();
  expect(state.alert).toHaveBeenCalledWith("승인·질문", expect.any(Function), false);
  task.questions = [{ ...task.questions[0]!, status: "hold" }];
  await refresh.click();
  await expect.element(refresh).toBeEnabled();
  expect(state.alert).toHaveBeenCalledOnce();
  await act(() => state.alert.mock.calls[0]![1]());
  expect(screen.router?.state.location.pathname).toBe("/");
});

it("uses the review policy when only review alerts were enabled", async () => {
  using _locale = researchLocaleScope("ko");
  const { task, element } = watchStudies();
  state.enabled.mockImplementation((_, kind) => kind === "review");
  await using screen = await render(element);
  const refresh = screen.getByRole("button", { name: "작업 새로고침" });
  await expect.element(refresh).toBeEnabled();
  task.runs = [{ runId: "run-p1", status: "completed", finishedAt: 2000 }];
  task.questions = [question("next", "next_step", 2000)];
  await refresh.click();
  await expect.element(refresh).toBeEnabled();
  expect(state.alert).toHaveBeenCalledOnce();
  expect(state.alert).toHaveBeenCalledWith("결과 검토", expect.any(Function), true);
});

it("counts allowed events per machine without exposing study details in a combined alert", async () => {
  using _locale = researchLocaleScope("ko");
  const { task, local, element } = watchStudies();
  state.enabled.mockReturnValue(true);
  await using screen = await render(element);
  const refresh = screen.getByRole("button", { name: "작업 새로고침" });
  await expect.element(refresh).toBeEnabled();
  task.runs = [{ runId: "run-p1", status: "completed", finishedAt: 2000 }];
  task.questions = [question("next", "next_step", 2000)];
  local.runs = [{ runId: "run-p1", status: "failed", finishedAt: 2000 }];
  local.questions = [question("next", "next_step", 2000)];
  await refresh.click();
  await expect.element(refresh).toBeEnabled();
  expect(state.alert).toHaveBeenCalledOnce();
  expect(state.alert).toHaveBeenCalledWith(
    "2건의 새 소식 · 홈에서 확인해 주세요.",
    expect.any(Function),
    false,
  );
});

it("offers the first project instead of a zero when there are none", async () => {
  using _locale = researchLocaleScope("ko");
  setup();
  state.noProjects = true;
  const add = vi.fn();
  try {
    await using screen = await render(
      <SidebarProvider>
        <aside className="w-80 bg-sidebar text-sidebar-foreground">
          <SidebarResearchProjects
            {...noConversations}
            groups={[]}
            scope={[]}
            onScope={() => {}}
            onAdd={add}
          />
        </aside>
      </SidebarProvider>,
    );
    await screen.getByRole("button", { name: "첫 프로젝트 추가" }).click();
    expect(add).toHaveBeenCalledOnce();
    expect(screen.getByText("0", { exact: true }).query()).toBeNull();
  } finally {
    state.noProjects = false;
  }
});
