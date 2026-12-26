import "~/index.css";
import { EnvironmentId, ProjectId, type DesktopTmuxPane } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { ToastProvider } from "~/components/ui/toast";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { render, stubGlobal } from "../../../test/render";
import { TmuxSessions } from "./TmuxSessions";
import { useResumeTmuxInChat } from "./useResumeTmuxInChat";

const state = vi.hoisted(() => ({
  openServerChat: vi.fn(async (_input: unknown) => true),
  createProject: vi.fn(async (_input: unknown) => ({ _tag: "Failure" })),
  importThreads: vi.fn(async (_input: unknown) => ({ _tag: "Failure" })),
  addToast: vi.fn(),
  projects: [] as unknown[],
  threads: [] as unknown[],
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
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  readProjects: () => state.projects,
}));
vi.mock("~/state/threads", async (original) => {
  const { Atom } = await import("effect/reactivity");
  const real = await original<typeof import("~/state/threads")>();
  return {
    ...real,
    environmentThreadShells: {
      ...real.environmentThreadShells,
      threadShellsForProjectRefsAtom: () => Atom.make(state.threads),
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

function Takeover({
  target,
  sshAlias = null,
}: {
  readonly target: DesktopTmuxPane;
  readonly sshAlias?: string | null;
}) {
  const { resumePane } = useResumeTmuxInChat({
    environmentId: EnvironmentId.make("gpu-01"),
    sshAlias,
    linked: true,
    ko: true,
  });
  return (
    <ToastProvider>
      <button type="button" onClick={() => void resumePane(target)}>
        resume
      </button>
    </ToastProvider>
  );
}

it.each([
  { title: "tmux reports no folder", target: pane("review", "claude"), creates: 0 },
  { title: "the folder cannot become a project", target: review, creates: 1 },
])("imports nothing from another project when $title", async ({ target, creates }) => {
  vi.clearAllMocks();
  const environmentId = EnvironmentId.make("gpu-01");
  const projectId = ProjectId.make("unrelated");
  state.projects = [
    { environmentId, id: projectId, workspaceRoot: "/data/unrelated", archivedAt: null },
  ];
  await using screen = await render(<Takeover target={target} />);
  await screen.getByRole("button", { name: "resume" }).click();
  await vi.waitFor(() =>
    expect(state.addToast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: "새 대화로 열었어요",
        description: "이 세션의 폴더를 확인하지 못해 새 대화를 열었어요.",
      }),
    ),
  );
  expect(state.createProject).toHaveBeenCalledTimes(creates);
  expect(state.importThreads).not.toHaveBeenCalled();
  expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
    environmentId,
    driver: "claudeAgent",
    projectRef: { environmentId, projectId },
  });
});

/** A server that already holds an imported conversation for the folder `target` runs in. */
function setupResumable(target: DesktopTmuxPane, instance: string) {
  vi.clearAllMocks();
  state.projects = [
    {
      environmentId: EnvironmentId.make("gpu-01"),
      id: ProjectId.make("bench"),
      workspaceRoot: target.cwd,
      archivedAt: null,
    },
  ];
  state.threads = [
    {
      id: `import:${instance}:one`,
      providerInstanceId: instance,
      modelSelection: null,
      archivedAt: null,
      updatedAt: "2026-12-20T00:00:00.000Z",
    },
  ];
  return {
    closeTmuxPane: vi.fn().mockResolvedValue({ kind: "closed" }),
    readTmux: vi.fn().mockResolvedValue({ kind: "list", panes: [] }),
  };
}

it("asks to close the old pane of a waiting agent and closes that pane only on request", async () => {
  await page.viewport(900, 600);
  const bridge = setupResumable(review, "claude");
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(<Takeover target={review} sshAlias="lab-host" />);
  await screen.getByRole("button", { name: "resume" }).click();
  const close = page.getByRole("button", { name: "기존 tmux 창 닫기" });
  await expect.element(close).toBeVisible();
  await expect.element(page.getByText(/기존 tmux 창\(review\)을 닫을까요\?/)).toBeVisible();
  expect(state.addToast).toHaveBeenLastCalledWith(expect.objectContaining({ timeout: 0 }));
  await captureBoard("tmux-takeover-close");
  expect(bridge.closeTmuxPane).not.toHaveBeenCalled();

  await close.click();
  await expect.element(page.getByText("기존 tmux 창을 닫았어요")).toBeVisible();
  expect(bridge.closeTmuxPane).toHaveBeenCalledExactlyOnceWith({
    alias: "lab-host",
    pane: review.key,
  });
  expect(bridge.readTmux).toHaveBeenCalledExactlyOnceWith({ alias: "lab-host" });
});

it("says why when the old pane changed before it could be closed", async () => {
  const bridge = setupResumable(review, "claude");
  bridge.closeTmuxPane.mockResolvedValue({ kind: "error", code: "stale" });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(<Takeover target={review} sshAlias="lab-host" />);
  await screen.getByRole("button", { name: "resume" }).click();
  await page.getByRole("button", { name: "기존 tmux 창 닫기" }).click();
  await expect.element(page.getByText("기존 tmux 창을 닫지 못했어요")).toBeVisible();
  await expect.element(page.getByText("창이 이미 바뀌었거나 닫혔어요.")).toBeVisible();
  expect(bridge.readTmux).not.toHaveBeenCalled();
});

it("never offers to close the old pane while its agent works", async () => {
  const bridge = setupResumable(refactor, "codex");
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(<Takeover target={refactor} sshAlias="lab-host" />);
  await screen.getByRole("button", { name: "resume" }).click();
  await expect.element(page.getByText(/아직 작업 중이에요/)).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "기존 tmux 창 닫기" }))
    .not.toBeInTheDocument();
  expect(bridge.closeTmuxPane).not.toHaveBeenCalled();
});
