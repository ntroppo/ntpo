import "~/index.css";
import { RegistryProvider } from "@effect/atom-react";
import { EnvironmentId, ProjectId, type DesktopTmuxPane } from "@ntpo/contracts";
import type { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { ToastProvider } from "~/components/ui/toast";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { render, stubGlobal, type Screen } from "../../../test/render";
import { FleetServerCard } from "./FleetServerCard";
import { FleetTopologySelection } from "./FleetTopologySelection";
import { TmuxSessions } from "./TmuxSessions";
import { resetTmuxTakeoverGuideForTest, TmuxTakeoverDialogHost } from "./TmuxTakeoverDialog";

const state = vi.hoisted(() => ({
  openServerChat: vi.fn(async (_input: unknown) => true),
  createProject: vi.fn(async (_input: unknown): Promise<unknown> => ({ _tag: "Failure" })),
  importThreads: vi.fn(async (_input: unknown): Promise<unknown> => ({ _tag: "Failure" })),
  addToast: vi.fn(),
  projects: [] as unknown[],
  threadsAtom: null as unknown as Atom.Writable<ReadonlyArray<unknown>>,
}));
vi.mock("~/hooks/useOpenServerChat", async (original) => ({
  ...(await original<typeof import("~/hooks/useOpenServerChat")>()),
  useOpenServerChat: () => ({ openServerChat: state.openServerChat, opening: false }),
}));
vi.mock("~/state/agentSessions", () => ({ agentSessionImport: "import" }));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: (command: unknown) =>
    command === "import" ? state.importThreads : state.createProject,
}));
vi.mock("~/state/session", async (original) => ({
  ...(await original<typeof import("~/state/session")>()),
  readEnvironmentScope: () => true,
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironmentId: () => "desk",
}));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  readProjects: () => state.projects,
}));
vi.mock("~/state/threads", async (original) => {
  const { Atom } = await import("effect/reactivity");
  const real = await original<typeof import("~/state/threads")>();
  state.threadsAtom = Atom.make<ReadonlyArray<unknown>>([]).pipe(Atom.keepAlive);
  return {
    ...real,
    environmentThreadShells: {
      ...real.environmentThreadShells,
      threadShellsForProjectRefsAtom: () => state.threadsAtom,
    },
  };
});
vi.mock("~/components/ui/toast", async (original) => {
  const real = await original<typeof import("~/components/ui/toast")>();
  const add: typeof real.toastManager.add = (toast) => {
    state.addToast(toast);
    return real.toastManager.add(toast);
  };
  return { ...real, toastManager: { ...real.toastManager, add } };
});

const pane = (name: string, command: string, over: Partial<DesktopTmuxPane> = {}) =>
  ({
    key: name,
    session: name,
    name,
    window: 0,
    index: 0,
    command,
    attached: 0,
    dead: false,
    ...over,
  }) satisfies DesktopTmuxPane;

const review = pane("review", "claude", { agentState: "waiting_input", cwd: "/data/bench" });
const refactor = pane("refactor", "codex", { agentState: "working", cwd: "/data/refactor" });
const train = pane("train", "qsub", { agentState: "running" });
const shell = pane("shell", "bash");

function setup(over: Partial<Parameters<typeof TmuxSessions>[0]> = {}) {
  const attach = vi.fn();
  const onContinueInChat = vi.fn();
  const ui = (
    <TmuxSessions
      alias="lab"
      rows
      expandIdle
      ko
      panes={[review, refactor, train, shell]}
      view={null}
      busy={false}
      readLog={() => {}}
      close={() => {}}
      attach={attach}
      onContinueInChat={onContinueInChat}
      {...over}
    />
  );
  return { ui, attach, onContinueInChat };
}

it("offers chat and terminal on live Claude and Codex panes and leaves other rows as one button", async () => {
  await page.viewport(900, 600);
  await using screen = await render(setup().ui);
  for (const name of ["review", "refactor"]) {
    await expect
      .element(screen.getByRole("button", { name: `${name} 채팅으로 이어받기` }))
      .toBeVisible();
    await expect.element(screen.getByRole("button", { name: `${name} 터미널 열기` })).toBeVisible();
  }
  await expect.element(screen.getByText("bench", { exact: true })).toBeVisible();
  expect(screen.getByText("refactor", { exact: true }).elements()).toHaveLength(1);
  for (const name of [/^train .*터미널 열기$/, /^shell .*터미널 열기$/])
    await expect.element(screen.getByRole("button", { name })).toBeVisible();
  expect(screen.getByRole("button", { name: /채팅으로 이어받기/ }).elements()).toHaveLength(2);
  expect(screen.getByRole("button").elements()).toHaveLength(6);
  await captureBoard("tmux-takeover");
});

it("continues a pane in chat or attaches its terminal", async () => {
  const { ui, attach, onContinueInChat } = setup();
  await using screen = await render(ui);
  await screen.getByRole("button", { name: "review 채팅으로 이어받기" }).click();
  expect(onContinueInChat).toHaveBeenCalledExactlyOnceWith(review);
  expect(attach).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "refactor 터미널 열기" }).click();
  expect(attach).toHaveBeenCalledExactlyOnceWith(refactor);
  expect(onContinueInChat).toHaveBeenCalledOnce();
});

it("shows which pane is importing and holds the other takeovers until it ends", async () => {
  await using screen = await render(setup({ resumingKey: review.key }).ui);
  const importing = screen.getByRole("button", { name: "review 채팅으로 이어받기" });
  await expect.element(importing).toHaveTextContent("불러오는 중…");
  await expect.element(importing).toBeDisabled();
  await expect.element(importing).toHaveAttribute("aria-busy", "true");
  const other = screen.getByRole("button", { name: "refactor 채팅으로 이어받기" });
  await expect.element(other).toHaveTextContent("채팅으로 이어받기");
  await expect.element(other).toBeDisabled();
  await expect.element(screen.getByRole("button", { name: "review 터미널 열기" })).toBeEnabled();
});

it("labels the takeover in English", async () => {
  await using screen = await render(setup({ ko: false }).ui);
  await expect
    .element(screen.getByRole("button", { name: "Continue review in chat" }))
    .toHaveTextContent("Continue in chat");
  await screen.getByRole("button", { name: "Open review terminal" }).hover();
  await expect.element(page.getByText("Open in terminal")).toBeVisible();
  expect(screen.container.textContent).not.toMatch(/[가-힣]/u);
});

it("keeps the pane name readable on a narrow screen", async () => {
  await page.viewport(320, 700);
  await using screen = await render(setup().ui);
  const name = screen.getByText("refactor", { exact: true });
  await expect.element(name).toBeVisible();
  await captureBoard("tmux-takeover-narrow");
  const element = name.element();
  expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
  expect(screen.container.scrollWidth).toBeLessThanOrEqual(screen.container.clientWidth);
});

it("says that a takeover over SSH only drafts a task", async () => {
  await using screen = await render(setup({ continueMode: "ssh", resumingKey: review.key }).ui);
  await expect
    .element(screen.getByRole("button", { name: "review SSH 요청 작성" }))
    .toHaveTextContent("작성 중…");
  await expect
    .element(screen.getByRole("button", { name: "refactor SSH 요청 작성" }))
    .toHaveTextContent("SSH 요청 작성");
  expect(screen.container.textContent).not.toContain("채팅으로 이어받기");
  await screen.rerender(setup({ continueMode: "ssh", ko: false }).ui);
  await expect
    .element(screen.getByRole("button", { name: "Draft SSH task for review" }))
    .toHaveTextContent("Draft SSH task");
});

const gpu01 = EnvironmentId.make("gpu-01");
const project = (id: string, workspaceRoot: string) => ({
  environmentId: gpu01,
  id: ProjectId.make(id),
  workspaceRoot,
  archivedAt: null,
});
const thread = (id: string, day: number, instance = "claude") => ({
  id: `import:${instance}:${id}`,
  title: `대화 ${id}`,
  providerInstanceId: instance,
  modelSelection: null,
  archivedAt: null,
  updatedAt: `2026-12-${day}T03:00:00.000Z`,
});
const imported = (importedCount: number) => ({
  _tag: "Success",
  value: { importedCount, skippedCount: 0 },
});

/** A server's card listing `target`, with the projects and conversations that server holds. */
function setupCard({
  target = review,
  extraPanes = [],
  projects = [project("bench", "/data/bench")],
  threads = [],
  linked = true,
  closeTmuxPane = vi.fn().mockResolvedValue({ kind: "closed" }),
}: {
  readonly target?: DesktopTmuxPane;
  readonly extraPanes?: ReadonlyArray<DesktopTmuxPane>;
  readonly projects?: unknown[];
  readonly threads?: ReadonlyArray<ReturnType<typeof thread>>;
  readonly linked?: boolean;
  readonly closeTmuxPane?: ReturnType<typeof vi.fn>;
} = {}) {
  vi.clearAllMocks();
  resetTmuxTakeoverGuideForTest();
  state.importThreads.mockResolvedValue(imported(0));
  state.projects = projects;
  appAtomRegistry.set(state.threadsAtom, threads);
  const bridge = {
    readTmux: vi.fn().mockResolvedValue({ kind: "list", panes: [target, ...extraPanes] }),
    closeTmuxPane,
  };
  const card = (
    <ToastProvider>
      <TmuxTakeoverDialogHost />
      <FleetServerCard
        host={{
          id: "gpu-01",
          label: "gpu-01",
          environmentId: linked ? gpu01 : null,
          local: false,
          via: null,
          threads: [],
        }}
        alias="lab-host"
        savedState={linked ? "connected" : "unknown"}
        phaseCounts={undefined}
        paneFilter={() => true}
        expandIdle
        onSettings={() => {}}
        ko
      >
        {null}
      </FleetServerCard>
    </ToastProvider>
  );
  const ui = <RegistryProvider>{card}</RegistryProvider>;
  const takeOver = async (screen: Screen) => {
    await screen.getByRole("button", { name: linked ? "작업 보기" : "기기 연결" }).click();
    const label = linked ? "채팅으로 이어받기" : "SSH 요청 작성";
    await screen.getByRole("button", { name: `${target.name} ${label}` }).click();
  };
  return { ui, card, bridge, takeOver };
}
const pathOf = (screen: Screen) => decodeURIComponent(screen.router?.state.location.pathname ?? "");

it("reports a failed import instead of opening a conversation that was already there", async () => {
  const { ui, bridge, takeOver } = setupCard({ threads: [thread("old", 20)] });
  state.importThreads.mockResolvedValue({ _tag: "Failure" });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent(
      "대화 기록을 불러오지 못했어요. 서버 연결을 확인하거나 터미널로 열어 주세요.",
    );
  expect(pathOf(screen)).toBe("/");
  expect(state.openServerChat).not.toHaveBeenCalled();
  expect(state.addToast).not.toHaveBeenCalled();
});

it.each([
  { title: "tmux reports no folder", target: pane("review", "claude"), creates: 0 },
  { title: "the folder cannot become a project", target: review, creates: 1 },
])("opens no unrelated project when $title", async ({ target, creates }) => {
  const { ui, bridge, takeOver } = setupCard({
    target,
    projects: [project("unrelated", "/data/unrelated")],
    threads: [thread("unrelated", 20)],
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent(
      "이 세션의 작업 폴더를 확인하지 못해 대화를 이어받을 수 없어요. 터미널로 직접 확인해 주세요.",
    );
  expect(state.createProject).toHaveBeenCalledTimes(creates);
  expect(state.importThreads).not.toHaveBeenCalled();
  expect(state.openServerChat).not.toHaveBeenCalled();
  expect(pathOf(screen)).toBe("/");
});

it("opens the post-takeover modal with keep-open focused and never closes on keep open", async () => {
  await page.viewport(900, 600);
  const { ui, bridge, takeOver } = setupCard({
    threads: [thread("one", 20), thread("other-agent", 21, "codex")],
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  expect(pathOf(screen)).toBe("/gpu-01/import:claude:one");
  const dialog = page.getByRole("dialog", { name: "이제 tmux 없이도 대화가 유지돼요" });
  await expect.element(dialog).toBeVisible();
  const keepOpen = dialog.getByRole("button", { name: "열어 두기" });
  await expect.element(keepOpen).toHaveFocus();
  await expect.element(dialog.getByRole("button", { name: "tmux 창 닫기" })).toBeVisible();
  await keepOpen.click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(bridge.closeTmuxPane).not.toHaveBeenCalled();
});

it("re-checks pane state before closing and confirms close with a toast", async () => {
  await page.viewport(900, 600);
  const { ui, bridge, takeOver } = setupCard({ threads: [thread("one", 20)] });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  const dialog = page.getByRole("dialog", { name: "이제 tmux 없이도 대화가 유지돼요" });
  await expect.element(dialog).toBeVisible();
  const readsBefore = bridge.readTmux.mock.calls.length;
  await dialog.getByRole("button", { name: "tmux 창 닫기" }).click();
  await vi.waitFor(() =>
    expect(bridge.closeTmuxPane).toHaveBeenCalledExactlyOnceWith({
      alias: "lab-host",
      pane: review.key,
    }),
  );
  expect(bridge.readTmux.mock.calls.length).toBeGreaterThan(readsBefore);
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(page.getByText("대화는 여기서 계속됩니다.")).toBeVisible();
});

it("refuses to close when the pane resumed working before confirmation", async () => {
  await page.viewport(900, 600);
  const { ui, bridge, takeOver } = setupCard({ threads: [thread("one", 20)] });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  const dialog = page.getByRole("dialog", { name: "이제 tmux 없이도 대화가 유지돼요" });
  await expect.element(dialog).toBeVisible();
  bridge.readTmux.mockResolvedValueOnce({
    kind: "list",
    panes: [{ ...review, agentState: "working" }],
  });
  await dialog.getByRole("button", { name: "tmux 창 닫기" }).click();
  const activeDialog = page.getByRole("dialog", { name: "tmux에서 아직 작업 중이에요" });
  await expect
    .element(activeDialog.getByRole("alert"))
    .toHaveTextContent("tmux에서 작업이 다시 시작돼 창을 닫지 않았어요.");
  expect(bridge.closeTmuxPane).not.toHaveBeenCalled();
  await expect
    .element(activeDialog.getByRole("button", { name: "tmux 창 닫기" }))
    .not.toBeInTheDocument();
});

it("warns without a close button when the taken-over pane is still working", async () => {
  await page.viewport(900, 600);
  const { ui, bridge, takeOver } = setupCard({
    target: refactor,
    projects: [project("refactor", "/data/refactor")],
    threads: [thread("work", 20, "codex")],
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  const dialog = page.getByRole("dialog", { name: "tmux에서 아직 작업 중이에요" });
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: "채팅 계속하기" })).toHaveFocus();
  await expect.element(dialog.getByRole("button", { name: /닫기/ })).not.toBeInTheDocument();
  await expect.element(dialog.getByRole("checkbox")).not.toBeInTheDocument();
});

it("skips future idle modals when opted out, but still warns for working panes", async () => {
  await page.viewport(900, 600);
  const { ui, bridge, takeOver } = setupCard({
    projects: [project("bench", "/data/bench"), project("refactor", "/data/refactor")],
    threads: [thread("one", 20)],
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  const idleDialog = page.getByRole("dialog", { name: "이제 tmux 없이도 대화가 유지돼요" });
  await idleDialog.getByRole("checkbox", { name: "대기 중일 때 다시 보지 않기" }).click();
  await idleDialog.getByRole("button", { name: "열어 두기" }).click();
  await expect.element(idleDialog).not.toBeInTheDocument();

  await screen.getByRole("button", { name: "review 채팅으로 이어받기" }).click();
  await expect.element(idleDialog).not.toBeInTheDocument();
  await expect.element(page.getByText("채팅으로 이어받았어요")).toBeVisible();

  bridge.readTmux.mockResolvedValue({ kind: "list", panes: [refactor] });
  await screen.getByRole("button", { name: "gpu-01 더보기" }).click();
  await page.getByRole("menuitem", { name: "새로고침" }).click();
  appAtomRegistry.set(state.threadsAtom, [thread("work", 21, "codex")]);
  await screen.getByRole("button", { name: "refactor 채팅으로 이어받기" }).click();
  await expect
    .element(page.getByRole("dialog", { name: "tmux에서 아직 작업 중이에요" }))
    .toBeVisible();
});

it("names the close action as a panel when the tmux session is split", async () => {
  await page.viewport(900, 600);
  const sibling = pane("logs", "bash", { session: review.session, index: 1 });
  const { ui, bridge, takeOver } = setupCard({
    extraPanes: [sibling],
    threads: [thread("one", 20)],
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  const dialog = page.getByRole("dialog", { name: "이제 tmux 없이도 대화가 유지돼요" });
  await expect.element(dialog.getByRole("button", { name: "이 tmux 패널 닫기" })).toBeVisible();
});

it("handles dead panes, approval transitions, and busy errors accurately during close re-check", async () => {
  await page.viewport(900, 600);
  const { ui, bridge, takeOver } = setupCard({ threads: [thread("one", 20)] });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);

  await takeOver(screen);
  let dialog = page.getByRole("dialog", { name: "이제 tmux 없이도 대화가 유지돼요" });
  bridge.readTmux.mockResolvedValueOnce({ kind: "error", code: "busy" });
  await dialog.getByRole("button", { name: "tmux 창 닫기" }).click();
  await expect
    .element(dialog.getByText("tmux 상태를 조회하는 중이에요. 잠시 후 다시 시도해 주세요."))
    .toBeVisible();
  expect(bridge.closeTmuxPane).not.toHaveBeenCalled();

  bridge.readTmux.mockResolvedValueOnce({
    kind: "list",
    panes: [{ ...review, agentState: "needs_approval" }],
  });
  await dialog.getByRole("button", { name: "tmux 창 닫기" }).click();
  await expect
    .element(page.getByRole("dialog", { name: "tmux에서 승인을 기다리고 있어요" }))
    .toBeVisible();
  await expect
    .element(page.getByText("tmux에서 승인을 기다리고 있어 창을 닫지 않았어요."))
    .toBeVisible();
  expect(bridge.closeTmuxPane).not.toHaveBeenCalled();
  await page.getByRole("button", { name: "채팅 계속하기" }).click();

  await screen.getByRole("button", { name: "review 채팅으로 이어받기" }).click();
  dialog = page.getByRole("dialog", { name: "이제 tmux 없이도 대화가 유지돼요" });
  bridge.readTmux.mockResolvedValueOnce({ kind: "list", panes: [{ ...review, dead: true }] });
  await dialog.getByRole("button", { name: "tmux 창 닫기" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(page.getByText("이미 종료된 tmux 창이에요")).toBeVisible();
  expect(bridge.closeTmuxPane).not.toHaveBeenCalled();
});

it("continues the one conversation this import added among older ones", async () => {
  const known = [thread("a", 20), thread("b", 21)];
  const { ui, bridge, takeOver } = setupCard({ threads: known });
  state.importThreads.mockImplementation(async () => {
    appAtomRegistry.set(state.threadsAtom, [...known, thread("added", 10)]);
    return imported(1);
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  await vi.waitFor(() => expect(pathOf(screen)).toBe("/gpu-01/import:claude:added"));
});

it("waits for every imported conversation before deciding that only one matches", async () => {
  const { ui, bridge, takeOver } = setupCard();
  state.importThreads.mockImplementation(async () => {
    appAtomRegistry.set(state.threadsAtom, [thread("first", 20)]);
    return imported(2);
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  await expect
    .element(screen.getByRole("button", { name: "review 채팅으로 이어받기" }))
    .toHaveTextContent("불러오는 중…");
  expect(pathOf(screen)).toBe("/");
  appAtomRegistry.set(state.threadsAtom, [thread("first", 20), thread("second", 21)]);
  await expect
    .element(screen.getByRole("group", { name: "review에서 이어받을 대화를 골라 주세요" }))
    .toBeVisible();
  expect(pathOf(screen)).toBe("/");
});

it("asks which conversation to continue when several match, and opens exactly that one", async () => {
  await page.viewport(900, 600);
  const { ui, bridge, takeOver } = setupCard({
    threads: [11, 12, 13, 14, 15, 16, 17].map((day) => thread(`${day}일`, day)),
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  const chooser = screen.getByRole("group", { name: "review에서 이어받을 대화를 골라 주세요" });
  await expect.element(chooser).toHaveFocus();
  const items = chooser.getByRole("listitem").elements();
  expect(items.map((item) => item.querySelector("span")?.textContent)).toEqual(
    [17, 16, 15, 14, 13, 12].map((day) => `대화 ${day}일`),
  );
  await expect.element(chooser.getByText(/대화 7개 중 6개만 보여요/)).toBeVisible();
  await captureBoard("tmux-takeover-choice");
  expect(pathOf(screen)).toBe("/");
  expect(state.addToast).not.toHaveBeenCalled();

  await chooser.getByRole("button", { name: "대화 선택 취소" }).click();
  await expect.element(chooser).not.toBeInTheDocument();
  expect(pathOf(screen)).toBe("/");

  await page.viewport(320, 700);
  await screen.getByRole("button", { name: "review 채팅으로 이어받기" }).click();
  await expect.element(chooser).toBeVisible();
  await captureBoard("tmux-takeover-choice-narrow");
  expect(screen.container.scrollWidth).toBeLessThanOrEqual(screen.container.clientWidth);
  await chooser.getByRole("button", { name: /^대화 14일/ }).click();
  await vi.waitFor(() => expect(pathOf(screen)).toBe("/gpu-01/import:claude:14일"));
  await expect.element(chooser).not.toBeInTheDocument();
  expect(state.openServerChat).not.toHaveBeenCalled();
});

it("asks the same question below the fleet graph", async () => {
  await page.viewport(900, 700);
  const { card, bridge } = setupCard({ threads: [thread("a", 20), thread("b", 21)] });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(
    <RegistryProvider>
      {card}
      <FleetTopologySelection
        server={{
          id: "gpu-01",
          label: "gpu-01",
          isLocal: false,
          environmentId: gpu01,
          sshAlias: "lab-host",
          connectionState: "connected",
          activeGpuCount: 0,
          totalGpuCount: 0,
          gpuLanes: [],
          workItems: [],
          phaseCounts: { waiting: 1, experiment: 0, iterating: 0, reporting: 0 },
          isIdle: false,
        }}
        item={{
          id: "pane:review",
          title: "review",
          phase: "waiting",
          kind: "agent",
          paneKey: review.key,
        }}
        ko
        onClear={() => {}}
      />
    </RegistryProvider>,
  );
  await screen.getByRole("button", { name: "작업 보기" }).click();
  const bar = screen.getByRole("group", { name: "선택한 서버" });
  await expect.element(bar.getByRole("button").first()).toHaveTextContent("이 창 열기");
  await expect.element(bar.getByRole("button", { name: "채팅으로 이어받기" })).toBeVisible();
  await expect
    .element(bar.getByRole("button", { name: "터미널", exact: true }))
    .not.toBeInTheDocument();
  await bar.getByRole("button", { name: "채팅으로 이어받기" }).click();
  const chooser = bar.getByRole("group", { name: "review에서 이어받을 대화를 골라 주세요" });
  await expect.element(chooser).toBeVisible();
  await captureBoard("tmux-takeover-choice-graph");
  await chooser.getByRole("button", { name: /^대화 a/ }).click();
  await vi.waitFor(() => expect(pathOf(screen)).toBe("/gpu-01/import:claude:a"));
});

it("starts a new chat in the same folder when it holds no conversation yet", async () => {
  const { ui, bridge, takeOver } = setupCard();
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  await expect
    .element(
      page.getByText("이 tmux 창의 대화 기록을 찾지 못해 같은 폴더에서 새 대화를 시작했어요."),
    )
    .toBeVisible();
  expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
    environmentId: gpu01,
    driver: "claudeAgent",
    projectRef: { environmentId: gpu01, projectId: "bench" },
  });
});

it("opens the conversation the server found in the pane, even with others in the folder", async () => {
  const target = { ...review, key: "$1|1700000000|4242|%7" };
  const { ui, bridge, takeOver } = setupCard({
    target,
    threads: [thread("newer", 21), thread("open", 20)],
  });
  state.importThreads.mockResolvedValue({
    _tag: "Success",
    value: { importedCount: 0, skippedCount: 0, paneThreadIds: ["import:claude:open"] },
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  await vi.waitFor(() => expect(pathOf(screen)).toBe("/gpu-01/import:claude:open"));
  expect(state.importThreads).toHaveBeenCalledExactlyOnceWith({
    environmentId: gpu01,
    input: expect.objectContaining({
      pane: { provider: "claudeAgent", paneId: "%7", tmuxPid: 4242 },
    }),
  });
});

it("starts a new chat instead of another conversation when the pane's own was not found", async () => {
  const { ui, bridge, takeOver } = setupCard({ threads: [thread("unrelated", 20)] });
  state.importThreads.mockResolvedValue({
    _tag: "Success",
    value: { importedCount: 0, skippedCount: 0, paneThreadIds: [] },
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  await vi.waitFor(() => expect(state.openServerChat).toHaveBeenCalledOnce());
  expect(pathOf(screen)).toBe("/");
});

it("drafts an SSH task on this device for a host without ntpo", async () => {
  const { ui, bridge, takeOver } = setupCard({ linked: false });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await takeOver(screen);
  await vi.waitFor(() =>
    expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
      environmentId: "desk",
      driver: "claudeAgent",
      initialPrompt: expect.stringContaining("lab-host"),
    }),
  );
  expect(state.importThreads).not.toHaveBeenCalled();
});
