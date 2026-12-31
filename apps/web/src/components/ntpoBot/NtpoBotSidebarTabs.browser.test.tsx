import "~/index.css";
import {
  clearBotTemplateDraft,
  forgetNewBotEnvironment,
  newBotSlot,
  readBotTemplateDraft,
} from "@ntpo/client-runtime/ntpoBot";
import { BotProfile, BotThreadRow, EnvironmentId } from "@ntpo/contracts";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import {
  useSyncExternalStore,
  cloneElement,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { act, fakeTimers, render } from "../../../test/render";
import { useGlobalAgentStore } from "~/globalAgentStore";

const actions = vi.hoisted(() => ({
  show: vi.fn(),
  changeHome: vi.fn(),
  register: vi.fn(),
  browse: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  refresh: vi.fn(),
  retryBots: vi.fn(),
}));
const navigation = vi.hoisted(() => ({ pathname: "/", environmentId: "", threadId: "" }));
const bots = vi.hoisted(() => ({
  roster: [{ kind: "main", profile: { name: "Helper" } }] as Array<object>,
  profiles: [] as Array<object>,
  members: [] as Array<object>,
  supportsMembers: false,
  supportsTemplates: false,
  locations: false,
  claimed: false,
  available: "both" as "both" | "removed" | "archived",
  listeners: new Set<() => void>(),
  scratch: "/scratch",
  memberShell: null as object | null,
  error: null as string | null,
  eligible: false,
  rosterKnown: true,
}));
const channels = vi.hoisted(() => ({
  homeCurrentOpenableWorkAtom: () => "current-work",
  homeCurrentUnreadAtom: () => "unread-count",
  updateTaskView: { permissionAtom: () => null },
  createBot: { permissionAtom: () => null },
  setBotHidden: { permissionAtom: () => null },
  updateBot: { permissionAtom: () => null },
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useLocation: () => ({ pathname: navigation.pathname, search: {} }),
  useParams: () => ({ environmentId: navigation.environmentId, threadId: navigation.threadId }),
  useNavigate: () => (options: { to: string }) => {
    navigation.pathname = options.to;
    return Promise.resolve();
  },
  useRouter: () => ({
    state: { location: { href: navigation.pathname } },
    navigate: (options: { to: string }) => {
      navigation.pathname = options.to;
      return Promise.resolve();
    },
    subscribe: () => () => {},
  }),
  Link: ({
    to,
    params,
    activeOptions: _activeOptions,
    children,
    ...props
  }: ComponentProps<"a"> & {
    to: string;
    params?: { environmentId: string; threadId: string };
    activeOptions?: object;
  }) => (
    <a
      {...props}
      href={params ? `/${params.environmentId}/${params.threadId}` : to}
      onClick={(event) => {
        event.preventDefault();
        props.onClick?.(event);
        navigation.pathname = params ? `/${params.environmentId}/${params.threadId}` : to;
        navigation.environmentId = params?.environmentId ?? "";
        navigation.threadId = params?.threadId ?? "";
      }}
    >
      {children}
    </a>
  ),
}));
vi.mock("./useNtpoBotHome", () => ({
  useNtpoBotHome: () => undefined,
  useNtpoBotHomeSettings: () => ({
    busy: false,
    error: null,
    changeHome: actions.changeHome,
    targets: [{ environmentId: "env-2", connected: true, supportsBot: true, supportsHome: true }],
    writableIds: new Set(["env-2"]),
    resolution: { state: "claimed", claim: { environmentId: "env-1" } },
  }),
}));
vi.mock("./useNtpoBotSession", () => ({ useNtpoBotEnabled: () => ({ enabled: true }) }));
vi.mock("./useNtpoBotWaitingCount", () => ({ useNtpoBotWaitingCount: () => 3 }));
vi.mock("./useNtpoBotReadMenu", () => ({ useNtpoBotReadMenu: () => ({}) }));

vi.mock("~/hooks/useSettings", async (original) => ({
  ...(await original<typeof import("~/hooks/useSettings")>()),
  useClientSettingsHydrationStatus: () => "ready",
}));
vi.mock("./useNtpoBotMemberStatus", () => ({
  useNtpoBotMemberWaitingCount: () => 0,
  useNtpoBotMemberStatus: () => ({ waitingCount: 0, sidebarWaitingCount: 0, latest: undefined }),
}));
function useAvailability() {
  return useSyncExternalStore(
    (notify) => {
      bots.listeners.add(notify);
      return () => {
        bots.listeners.delete(notify);
      };
    },
    () => bots.available,
  );
}
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  useEnvironments: () => {
    const availability = useAvailability();
    return {
      environments: bots.locations
        ? (availability === "removed" ? ["env-1"] : ["env-1", "env-2"]).map((environmentId, i) => ({
            environmentId,
            label: i ? "compute" : "Local",
            entry: { target: { _tag: i ? "SshConnectionTarget" : "PrimaryConnectionTarget" } },
            connection: { phase: "connected" },
            serverConfig: {
              scratchWorkspaceRoot: bots.scratch,
              settings: bots.claimed ? { ntpoBotHome: { environmentId: "env-1" } } : {},
              environment: {
                capabilities: {
                  ntpoBotProject: true,
                  ntpoBotMembers: true,
                  ntpoBotTemplates: true,
                },
              },
            },
          }))
        : [],
      isReady: true,
    };
  },
  useEnvironment: () => ({
    connection: { phase: "connected" },
    serverConfig: {
      environment: {
        capabilities: {
          ntpoBotProfileEdit: true,
          ntpoBotProject: bots.locations,
          ntpoBotTemplates: bots.supportsTemplates,
        },
      },
    },
  }),
}));
vi.mock("~/state/session", async (original) => ({
  ...(await original<typeof import("~/state/session")>()),
  useEnvironmentScope: () => true,
}));
vi.mock("~/state/entities", async (original) => {
  const entities = await original<typeof import("~/state/entities")>();
  return {
    ...entities,
    useProjects: () => {
      const availability = useAvailability();
      return ["env-1", "env-2"].map((environmentId) => ({
        environmentId,
        id: environmentId + "-id",
        workspaceRoot: "/data/src",
        archivedAt: availability === "archived" ? "2026-12-13T00:00:00Z" : null,
        title: "Source",
      }));
    },
    useQuietThreadShell: () => null,
    useThreadShell: (ref: Parameters<typeof entities.useThreadShell>[0]) => {
      const shell = entities.useThreadShell(ref);
      return ref?.threadId === "member-session" ? bots.memberShell : shell;
    },
  };
});
vi.mock("./NtpoBotNeedsYou", () => ({ NtpoBotNeedsYou: () => null }));
vi.mock("./NtpoBotSidebarRow", () => ({
  NtpoBotSidebarRow: ({ name }: { name: string }) => <div>{name} Main</div>,
}));
vi.mock("@effect/atom-react", async (original) => ({
  ...(await original<typeof import("@effect/atom-react")>()),
  useAtomValue: (atom: unknown) =>
    atom === "governed"
      ? bots.rosterKnown && bots.eligible
      : atom === "unread-count"
        ? 0
        : atom === "current-work"
          ? { eligible: true, list: "ready", work: { running: [], waiting: [], finished: [] } }
          : true,
}));
vi.mock("~/state/projects", async (original) => ({
  ...(await original<typeof import("~/state/projects")>()),
  projectEnvironment: { create: "register" },
}));
vi.mock("~/state/filesystem", async (original) => ({
  ...(await original<typeof import("~/state/filesystem")>()),
  useFilesystemReadAccess: () => ({ canReadFiles: true }),
  filesystemEnvironment: { browse: actions.browse },
}));
vi.mock("~/state/query", async (original) => ({
  ...(await original<typeof import("~/state/query")>()),
  useEnvironmentQuery: () => ({
    data: { parentPath: "/data/drafts", entries: [] },
    error: null,
    isPending: false,
  }),
}));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: (command: unknown) =>
    command === "register"
      ? actions.register
      : command === channels.createBot
        ? actions.create
        : actions.update,
}));
vi.mock("~/localApi", () => {
  const api = () => ({
    contextMenu: { show: actions.show },
    persistence: { getClientSettings: async () => null },
  });
  return { readLocalApi: api, ensureLocalApi: api };
});
vi.mock("./ntpoBotGoverned", () => ({ ntpoBotGovernedAtom: () => "governed" }));
vi.mock("~/state/channels", () => ({ channelEnvironment: channels }));
vi.mock("../ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children, render }: { children?: ReactNode; render?: ReactElement }) =>
    render ? children === undefined ? render : cloneElement(render, {}, children) : <>{children}</>,
  TooltipPopup: () => null,
}));
vi.mock("../ui/sidebar", () => ({
  SidebarGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SidebarMenu: ({ children }: { children: ReactNode }) => <ul>{children}</ul>,
  SidebarMenuItem: ({ children }: { children: ReactNode }) => (
    <li className="relative">{children}</li>
  ),
  SidebarMenuButton: ({
    render: link,
    children,
    isActive: _isActive,
    size: _size,
    ...props
  }: Omit<ComponentProps<"button">, "size"> & {
    render?: ReactElement;
    isActive?: boolean;
    size?: "default" | "icon" | "lg" | "sm";
    children: ReactNode;
  }) => (link ? cloneElement(link, props, children) : <button {...props}>{children}</button>),
  useSidebarVisibility: () => true,
  useSidebar: () => ({ setOpenMobile: () => {} }),
}));
const at = "2026-11-04T10:00:00.000Z";
const decodeRow = Schema.decodeSync(BotThreadRow);
const rows = [
  Schema.decodeSync(BotThreadRow)({
    kind: "task",
    task: { taskId: "task-1", title: "Review work", status: "waiting_input", updatedAt: at },
    view: { taskId: "task-1", pinnedAt: null, doneAt: null, readThrough: null },
    lastActivityAt: at,
    unread: true,
    mainMessagesSinceQuiet: 0,
  }),
  Schema.decodeSync(BotThreadRow)({
    kind: "coding",
    taskId: "task-1",
    environmentId: "env-1",
    threadId: "thread-1",
    title: "Fix code",
    state: "bound",
    lastActivityAt: at,
  }),
];
vi.mock("./useBotRoster", () => ({
  useBotRoster: () => ({
    bots: bots.supportsMembers ? bots.profiles : undefined,
    botsError: bots.error,
    retryBots: actions.retryBots,
    roster: [...bots.roster],
    groups: { main: null, members: bots.members, hidden: [], deleted: [] },
    supportsMembers: bots.supportsMembers,
    rows,
    rowsLoaded: true,
    environmentId: EnvironmentId.make("env-1"),
    refresh: actions.refresh,
    slackEnabled: false,
  }),
}));
import { NtpoBotChildRows } from "./NtpoBotChildRows";
import { NtpoBotSidebarTabs } from "./NtpoBotSidebarTabs";
import { resetNameRowFocusForTests } from "./ntpoBotNewBotOpen";
import { resetNavigationHoldsForTests } from "~/lib/navigationHolds";

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const decodeProfile = Schema.decodeSync(BotProfile);
const profile = (botId: string, name: string, state?: "deleted") =>
  decodeProfile({
    botId,
    role: "member",
    name,
    avatar: null,
    purpose: "",
    defaultModelSelection: null,
    defaultProjectId: null,
    environmentId: "env-1",
    sessionThreadId: `thread-${botId}`,
    createdAt: "2026-11-07T00:00:00.000Z",
    updatedAt: "2026-11-07T00:00:00.000Z",
    ...(state ? { state } : {}),
  });

function setup() {
  forgetNewBotEnvironment(EnvironmentId.make("env-1"));
  resetNavigationHoldsForTests();
  resetNameRowFocusForTests();
  bots.roster = [{ kind: "main", profile: { name: "Helper" } }];
  bots.profiles = [];
  bots.members = [];
  bots.supportsMembers = false;
  bots.supportsTemplates = false;
  bots.locations = false;
  bots.claimed = false;
  bots.available = "both";
  bots.scratch = "/scratch";
  bots.memberShell = null;
  bots.error = null;
  bots.eligible = false;
  bots.rosterKnown = true;
  actions.create.mockReset();
  actions.register.mockReset();
  actions.changeHome.mockReset();
  actions.browse.mockReset();
  navigation.pathname = "/";
  navigation.environmentId = "";
  navigation.threadId = "";
  useGlobalAgentStore.getState().setMode("thread");
}

it("Bots section lists the main bot and its task threads and keeps its selection when a coding thread opens", async () => {
  setup();
  useGlobalAgentStore.getState().setMode("thread");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });

  await expect.element(screen.getByText("Helper Main")).toBeVisible();
  await expect.element(screen.getByText("Review work")).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "ntpo thread: Fix code" })).toBeVisible();
  await userEvent.click(screen.getByText("Fix code"));
  await screen.rerender(<NtpoBotSidebarTabs />);
  expect(navigation.pathname).toBe("/env-1/thread-1");
  await expect.element(screen.getByRole("heading", { name: "Bots" })).toBeVisible();
  await expect.element(screen.getByText("Fix code")).toBeVisible();
});

it("keeps the list visible without a disclosure control", async () => {
  setup();
  useGlobalAgentStore.getState().setMode("bot");
  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await expect.element(screen.getByRole("heading", { name: "Bots" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Bots" }).query()).toBeNull();
  await expect.element(screen.getByText("Helper Main")).toBeVisible();
});

it("updates a task view and refreshes the roster after the server accepts it", async () => {
  setup();
  actions.show.mockResolvedValue("pin");
  actions.update.mockResolvedValue({ _tag: "Success" });
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "Actions for Review work" }));
  await vi.waitFor(() =>
    expect(actions.update).toHaveBeenCalledWith({
      environmentId: "env-1",
      input: { taskId: "task-1", pinned: true },
    }),
  );
  expect(actions.refresh).toHaveBeenCalled();
});

it("expands and collapses older task rows", async () => {
  setup();
  const extra = Array.from({ length: 6 }, (_, i) =>
    decodeRow({
      kind: "task",
      task: { taskId: `old-${i}`, title: `Older task ${i}`, status: "completed", updatedAt: at },
      view: { taskId: `old-${i}`, pinnedAt: null, doneAt: null, readThrough: at },
      lastActivityAt: at,
      unread: false,
      mainMessagesSinceQuiet: 0,
    }),
  );
  rows.push(...extra);
  try {
    useGlobalAgentStore.getState().setMode("bot");

    await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
    const more = screen.getByRole("button", { name: "Show more" });
    await expect.element(more).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(more);
    await expect.element(screen.getByText("Older task 5")).toBeVisible();
    const less = screen.getByRole("button", { name: "Show less" });
    await expect.element(less).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(less);
    await expect.element(screen.getByRole("button", { name: "Show more" })).toBeVisible();
    await expect.element(screen.getByText("Older task 5")).not.toBeInTheDocument();
  } finally {
    rows.splice(2);
  }
});

it("labels task status", async () => {
  setup();
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await expect.element(screen.getByRole("img", { name: "Waiting for you" })).toBeInTheDocument();
});

it("opens the task actions with the keyboard and returns focus on Escape", async () => {
  setup();
  const { showContextMenuFallback } = await import("~/contextMenuFallback");
  actions.show.mockImplementationOnce(showContextMenuFallback);
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  const row = screen.getByRole("link", { name: /Review work/ });
  await userEvent.click(row);
  await userEvent.keyboard("{Tab}");
  const action = screen.getByRole("button", { name: "Actions for Review work" });
  await expect.element(action).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(document.body.querySelector<HTMLElement>('[role="menu"]')!).toBeVisible();
  await userEvent.keyboard("{ArrowDown}{Escape}");
  await expect.element(action).toHaveFocus();
});

it("keeps New bot disabled until the server offers member bots and its list has loaded", async () => {
  setup();
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await expect.element(screen.getByRole("button", { name: /New bot/ })).toBeDisabled();
  await expect.element(screen.getByText("Coming soon")).toBeVisible();
  bots.supportsMembers = true;
  await screen.rerender(<NtpoBotSidebarTabs />);
  await expect.element(screen.getByRole("button", { name: "New bot" })).toBeEnabled();
});

it("omits the template picker on an older host that supports blank member bots", async () => {
  setup();
  bots.supportsMembers = true;
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await expect.element(screen.getByRole("button", { name: "New bot" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "From a template" }).query()).toBeNull();
});

it("shows the paused automation and offers the first message as a draft", async () => {
  setup();
  bots.supportsMembers = true;
  bots.supportsTemplates = true;
  const bot = profile("watcher", "CI watcher");
  actions.create.mockResolvedValueOnce({ _tag: "Success", value: { bot } });
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "Bot tools" }));
  await userEvent.click(screen.getByRole("button", { name: "From a template" }));
  const dialog = screen.getByRole("dialog", { name: "From a template" });
  await expect.element(dialog.getByText("Paused", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText(/Help me decide which repository/)).toBeVisible();
  const create = dialog.getByRole("button", { name: "Create bot" });
  (create.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(dialog).not.toBeInTheDocument();
  expect(actions.create).toHaveBeenCalledExactlyOnceWith({
    environmentId: "env-1",
    input: expect.objectContaining({
      templateId: "ci-watcher",
      clientRequestId: expect.any(String),
    }),
  });
  expect(readBotTemplateDraft(bot.environmentId, bot.sessionThreadId)).toBe(
    "Help me decide which repository and checks to watch.",
  );
  clearBotTemplateDraft(bot.environmentId, bot.sessionThreadId);
});

it("keeps Retry on the bot after opening it from a partial template setup", async () => {
  setup();
  bots.supportsMembers = true;
  bots.supportsTemplates = true;
  const bot = profile("partial", "CI watcher");
  actions.create.mockImplementationOnce(async ({ input }) => {
    const pending = {
      ...bot,
      defaultProjectId: "template-workspace",
      templateSetup: { clientRequestId: input.clientRequestId, templateId: input.templateId },
    };
    bots.profiles = [pending];
    bots.members = [pending];
    return { _tag: "Success", value: { bot: pending, templateAutomationPending: true } };
  });
  actions.create.mockResolvedValueOnce({ _tag: "Success", value: { bot } });
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "Bot tools" }));
  await userEvent.click(screen.getByRole("button", { name: "From a template" }));
  const dialog = screen.getByRole("dialog", { name: "From a template" });
  (dialog.getByRole("button", { name: "Create bot" }).element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  const open = dialog.getByRole("button", { name: "Open bot" });
  await expect.element(open).toBeVisible();
  (open.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(dialog).not.toBeInTheDocument();
  await screen.rerender(<NtpoBotSidebarTabs />);
  const retry = screen.getByRole("button", { name: "Retry setup for CI watcher" });
  await expect.element(retry).toBeVisible();
  await userEvent.click(retry);
  await vi.waitFor(() => expect(actions.create).toHaveBeenCalledTimes(2));
  expect(actions.create.mock.calls[1]?.[0].input).toMatchObject({
    templateId: "ci-watcher",
    clientRequestId: actions.create.mock.calls[0]?.[0].input.clientRequestId,
    defaultProjectId: "template-workspace",
    retryForBotId: bot.botId,
  });
  await expect.element(retry).not.toBeInTheDocument();
  clearBotTemplateDraft(bot.environmentId, bot.sessionThreadId);
});

it("one click sends createBot named New bot 2 beside a deleted New bot, with no dialog, and a second click sends nothing", async () => {
  setup();
  bots.supportsMembers = true;
  bots.profiles = [profile("old", "New bot", "deleted")];
  const answer = deferred<object>();
  actions.create.mockReturnValue(answer.promise);
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  const newBot = screen.getByRole("button", { name: "New bot" });
  await userEvent.click(newBot);
  await expect.element(screen.getByRole("status").getByText("New bot 2")).toBeVisible();
  await expect.element(screen.getByRole("status").getByText("Creating…")).toBeVisible();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(actions.create).toHaveBeenCalledExactlyOnceWith({
    environmentId: "env-1",
    input: {
      clientRequestId: expect.any(String),
      name: "New bot 2",
      avatar: null,
      purpose: "",
      defaultModelSelection: null,
    },
  });

  await expect.element(newBot).toHaveAttribute("aria-disabled", "true");

  newBot.element().dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(actions.create).toHaveBeenCalledOnce();

  const created = profile("made", "New bot 2");
  answer.resolve({ _tag: "Success", value: { bot: created } });
  await expect.element(screen.getByRole("link", { name: "New bot 2" })).toBeVisible();
  await expect.element(newBot).not.toHaveAttribute("aria-disabled", "true");
  bots.profiles = [profile("old", "New bot", "deleted"), created];
  bots.members = [created];
  await screen.rerender(<NtpoBotSidebarTabs />);
  await expect
    .element(screen.getByRole("button", { name: "Dismiss New bot 2" }))
    .not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /New bot 2/ }).elements()).toHaveLength(1);
});

it("failure shows the reason, Retry resends the same request, Dismiss frees New bot", async () => {
  setup();
  bots.supportsMembers = true;
  actions.create.mockResolvedValueOnce({
    _tag: "Failure",
    cause: Cause.fail(new Error("The server is busy.")),
  });
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  const newBot = screen.getByRole("button", { name: "New bot" });
  await userEvent.click(newBot);
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("Couldn't create New bot: The server is busy.");
  await expect.element(newBot).toHaveAttribute("aria-disabled", "true");
  const firstId = actions.create.mock.calls[0]?.[0].input.clientRequestId;
  actions.create.mockResolvedValueOnce({
    _tag: "Failure",
    cause: Cause.fail(new Error("Still busy.")),
  });
  await userEvent.click(screen.getByRole("button", { name: "Retry creating New bot" }));
  await vi.waitFor(() => expect(actions.create).toHaveBeenCalledTimes(2));
  expect(actions.create.mock.calls[1]?.[0].input).toMatchObject({
    clientRequestId: firstId,
    name: "New bot",
  });
  await userEvent.click(screen.getByRole("button", { name: "Dismiss creating New bot" }));
  await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  await expect.element(newBot).not.toHaveAttribute("aria-disabled", "true");
  expect(newBotSlot(EnvironmentId.make("env-1")).operation).toBeNull();
});

it("a list read that fails after a create keeps New bot enabled, shows the created row and offers Retry", async () => {
  setup();
  bots.supportsMembers = true;
  actions.create.mockResolvedValueOnce({
    _tag: "Success",
    value: { bot: profile("made", "New bot") },
  });
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "New bot" }));
  await expect.element(screen.getByRole("link", { name: "New bot" })).toBeVisible();

  bots.error = "The environment request failed.";
  await screen.rerender(<NtpoBotSidebarTabs />);
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("Couldn't load bots: The environment request failed.");
  await userEvent.click(screen.getByRole("button", { name: "Retry loading bots" }));
  expect(actions.retryBots).toHaveBeenCalledOnce();
  await expect.element(screen.getByRole("link", { name: "New bot" })).toBeVisible();
  const newBot = screen.getByRole("button", { name: "New bot", exact: true });
  await expect.element(newBot).toBeEnabled();
  await expect.element(newBot).not.toHaveAttribute("aria-disabled", "true");
});

it("draws a member bot's face from its own session, never the main bot's waiting count", async () => {
  setup();
  const { DateTime } = await import("effect");
  bots.supportsMembers = true;
  bots.members = [
    {
      botId: "member",
      role: "member",
      name: "Scout",
      environmentId: "env-1",
      sessionThreadId: "member-session",
    },
  ];
  bots.memberShell = {
    source: {
      activityRunStatus: "running",
      pendingRuntimeRequest: null,
      latestRunCompletedAt: null,
      status: "running",
      latestVisibleMessage: null,
      latestUserMessageAt: null,
      createdAt: DateTime.makeUnsafe("2026-11-07T10:00:00.000Z"),
    },
  };
  try {
    useGlobalAgentStore.getState().setMode("bot");

    await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
    const member = screen.getByRole("link", { name: /Scout/ });
    await expect.element(member.getByRole("img", { name: "Working" })).toBeInTheDocument();
    await expect
      .element(member.getByRole("img", { name: "Waiting for you" }))
      .not.toBeInTheDocument();
  } finally {
    bots.supportsMembers = false;
    bots.members = [];
    bots.memberShell = null;
  }
});

it("removes legacy child rows when eligible and restores them when eligibility is withdrawn", async () => {
  setup();
  bots.eligible = true;
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await expect.element(screen.getByText("Helper Main")).toBeVisible();
  expect(screen.getByText("Review work").query()).toBeNull();
  expect(screen.getByRole("button", { name: "Actions for Review work" }).query()).toBeNull();
  bots.eligible = false;
  await screen.rerender(<NtpoBotSidebarTabs />);
  await expect.element(screen.getByText("Review work")).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Actions for Review work" }))
    .toBeVisible();
});

it("keeps legacy child rows while the member roster is unknown, even with every listed bot eligible", async () => {
  setup();
  bots.eligible = true;
  bots.rosterKnown = false;
  useGlobalAgentStore.getState().setMode("bot");

  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await expect.element(screen.getByText("Review work")).toBeVisible();
  bots.rosterKnown = true;
  await screen.rerender(<NtpoBotSidebarTabs />);
  await vi.waitFor(() => expect(screen.getByText("Review work").query()).toBeNull());
});

it("labels unnamed coding rows, keeps an explicit title, and retires a task at its deadline without a roster update", async () => {
  setup();
  const quiet = decodeRow({
    kind: "task",
    task: { taskId: "quiet", title: "Quiet work", status: "completed", updatedAt: at },
    view: { taskId: "quiet", pinnedAt: null, doneAt: at, readThrough: null },
    lastActivityAt: at,
    unread: false,
    mainMessagesSinceQuiet: 10,
  });
  const child = (id: string, title: string) =>
    decodeRow({
      kind: "coding",
      taskId: "quiet",
      threadId: id,
      environmentId: "env-1",
      title,
      state: "bound",
      lastActivityAt: at,
    });
  const screenRows = [quiet, child("blank", ""), child("named", "NTPO custom name")];
  await using screen = await render(<div />, { router: false });
  using _timers = fakeTimers();
  vi.setSystemTime(Date.parse(at) + 2 * 3_600_000 - 1);
  await screen.rerender(
    <NtpoBotChildRows
      environmentId={EnvironmentId.make("env-1")}
      rows={screenRows}
      refresh={() => {}}
    />,
  );
  expect(screen.getByText("Quiet work").query()).not.toBeNull();
  const blank = screen.getByRole("link", { name: "ntpo thread: ntpo thread" }).element();
  expect(blank.textContent).toBe("ntpo thread");
  expect(blank.getAttribute("tooltip")).toBe("ntpo thread: ntpo thread");
  expect(
    screen.getByRole("link", { name: "ntpo thread: NTPO custom name" }).element().textContent,
  ).toBe("NTPO custom name");
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByText("Quiet work").query()).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByText("Quiet work").query()).toBeNull();
});

it("selects the SSH host before creating and scopes matching folder paths to that host", async () => {
  setup();
  bots.supportsMembers = true;
  bots.locations = true;
  useGlobalAgentStore.getState().setMode("bot");
  actions.create.mockResolvedValueOnce({
    _tag: "Success",
    value: { bot: profile("new", "Builder") },
  });
  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "New bot" }));
  expect(actions.create).not.toHaveBeenCalled();
  const dialog = screen.getByRole("dialog", { name: "New bot" });
  await userEvent.fill(dialog.getByRole("textbox", { name: "Name" }), "Builder");
  await userEvent.click(dialog.getByRole("combobox", { name: "Working folder" }));
  await userEvent.click(screen.getByRole("option", { name: /Source/ }));
  await userEvent.click(dialog.getByRole("combobox", { name: "Computer" }));
  await userEvent.click(screen.getByRole("option", { name: /SSH · compute/ }));
  await expect
    .element(dialog.getByRole("combobox", { name: "Working folder" }))
    .toHaveTextContent("Default folder");
  await userEvent.click(dialog.getByRole("combobox", { name: "Working folder" }));
  await userEvent.click(screen.getByRole("option", { name: /Source/ }));
  await expect
    .element(dialog.getByRole("combobox", { name: "Working folder" }))
    .toHaveTextContent("Source · /data/src");
  (dialog.getByRole("button", { name: "Create bot" }).element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  expect(actions.create).toHaveBeenCalledExactlyOnceWith({
    environmentId: "env-2",
    input: expect.objectContaining({ name: "Builder", defaultProjectId: "env-2-id" }),
  });
});

it("does not move a shared bot home or create a bot on server selection", async () => {
  setup();
  bots.locations = true;
  bots.claimed = true;
  bots.supportsMembers = true;
  useGlobalAgentStore.getState().setMode("bot");
  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "New bot" }));
  const dialog = screen.getByRole("dialog", { name: "New bot" });
  await userEvent.fill(dialog.getByRole("textbox", { name: "Name" }), "Builder");
  await userEvent.click(dialog.getByRole("combobox", { name: "Computer" }));
  await userEvent.click(screen.getByRole("option", { name: /SSH · compute/ }));
  await expect.element(dialog.getByRole("button", { name: "Create bot" })).toBeDisabled();
  expect(actions.create).not.toHaveBeenCalled();
  expect(actions.changeHome).not.toHaveBeenCalled();
  await userEvent.click(dialog.getByRole("button", { name: "Move bot home" }));
  expect(actions.changeHome).not.toHaveBeenCalled();
  await userEvent.click(dialog.getByRole("button", { name: "Confirm move" }));
  expect(actions.changeHome).toHaveBeenCalledExactlyOnceWith("env-2");
  expect(actions.create).not.toHaveBeenCalled();
});

it("only registers the confirmed folder on the selected computer and passes its project to the bot", async () => {
  setup();
  bots.locations = true;
  bots.supportsMembers = true;
  useGlobalAgentStore.getState().setMode("bot");
  actions.register.mockResolvedValueOnce({ _tag: "Success" });
  actions.create.mockResolvedValueOnce({
    _tag: "Success",
    value: { bot: profile("new", "Builder") },
  });
  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "New bot" }));
  const dialog = screen.getByRole("dialog", { name: "New bot" });
  await userEvent.fill(dialog.getByRole("textbox", { name: "Name" }), "Builder");
  await userEvent.click(dialog.getByRole("combobox", { name: "Computer" }));
  await userEvent.click(screen.getByRole("option", { name: /SSH · compute/ }));
  await userEvent.click(dialog.getByRole("button", { name: "Browse" }));
  expect(actions.browse).toHaveBeenCalledWith({
    environmentId: "env-2",
    input: { partialPath: "~/" },
  });
  await userEvent.click(screen.getByRole("button", { name: "Use this folder" }));
  await expect.element(dialog.getByText(/also add this folder/)).toBeVisible();
  expect(actions.register).not.toHaveBeenCalled();
  await userEvent.click(dialog.getByRole("button", { name: "Create bot" }));
  expect(actions.register).toHaveBeenCalledExactlyOnceWith({
    environmentId: "env-2",
    input: expect.objectContaining({
      workspaceRoot: "/data/drafts",
      title: "drafts",
      createWorkspaceRootIfMissing: false,
    }),
  });
  expect(actions.create).toHaveBeenCalledExactlyOnceWith({
    environmentId: "env-2",
    input: expect.objectContaining({
      name: "Builder",
      defaultProjectId: actions.register.mock.calls[0]?.[0].input.projectId,
    }),
  });
});

it("keeps the form recoverable when the selected SSH server is removed", async () => {
  setup();
  bots.locations = true;
  bots.supportsMembers = true;
  useGlobalAgentStore.getState().setMode("bot");
  // The roster uses the mock router to observe navigation.
  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "New bot" }));
  const dialog = screen.getByRole("dialog", { name: "New bot" });
  await userEvent.fill(dialog.getByRole("textbox", { name: "Name" }), "Builder");
  const host = dialog.getByRole("combobox", { name: "Computer" });
  await userEvent.click(host);
  await userEvent.click(screen.getByRole("option", { name: /SSH · compute/ }));
  await act(() => {
    bots.available = "removed";
    for (const notify of bots.listeners) notify();
  });
  const create = dialog.getByRole("button", { name: "Create bot" });
  await expect.element(create).toBeDisabled();
  expect(host.element()).toBeEnabled();
  await userEvent.click(host);
  await userEvent.click(screen.getByRole("option", { name: /Local/ }));
  await expect.element(create).toBeEnabled();
  expect(actions.create).not.toHaveBeenCalled();
});

it("does not silently replace an archived project with the default folder", async () => {
  setup();
  bots.locations = true;
  bots.supportsMembers = true;
  useGlobalAgentStore.getState().setMode("bot");
  // The roster uses the mock router to observe navigation.
  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "New bot" }));
  const dialog = screen.getByRole("dialog", { name: "New bot" });
  await userEvent.fill(dialog.getByRole("textbox", { name: "Name" }), "Builder");
  const folder = dialog.getByRole("combobox", { name: "Working folder" });
  await userEvent.click(folder);
  await userEvent.click(screen.getByRole("option", { name: /Source/ }));
  await act(() => {
    bots.available = "archived";
    for (const notify of bots.listeners) notify();
  });
  const create = dialog.getByRole("button", { name: "Create bot" });
  await expect.element(create).toBeDisabled();
  expect(folder.element()).toBeEnabled();
  await userEvent.click(folder);
  await userEvent.click(screen.getByRole("option", { name: "Default folder" }));
  await expect.element(create).toBeEnabled();
  expect(actions.register).not.toHaveBeenCalled();
});

it("recognizes the default workspace when browsed without registering it a second time", async () => {
  setup();
  bots.locations = true;
  bots.supportsMembers = true;
  bots.scratch = "/data/drafts/";
  useGlobalAgentStore.getState().setMode("bot");
  actions.create.mockResolvedValueOnce({
    _tag: "Success",
    value: { bot: profile("new", "Builder") },
  });
  // The roster uses the mock router to observe navigation.
  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "New bot" }));
  const dialog = screen.getByRole("dialog", { name: "New bot" });
  await userEvent.fill(dialog.getByRole("textbox", { name: "Name" }), "Builder");
  await userEvent.click(dialog.getByRole("button", { name: "Browse" }));
  await userEvent.click(screen.getByRole("button", { name: "Use this folder" }));
  await userEvent.click(dialog.getByRole("button", { name: "Create bot" }));
  expect(actions.register).not.toHaveBeenCalled();
  expect(actions.create).toHaveBeenCalledOnce();
  expect(actions.create.mock.calls[0]?.[0].input).not.toHaveProperty("defaultProjectId");
});

it("replaces the bot header in place while searching and closes on X or empty blur", async () => {
  setup();
  bots.supportsMembers = true;
  bots.profiles = [profile("bot-1", "Researcher")];
  bots.members = [profile("bot-1", "Researcher")];
  await using screen = await render(<NtpoBotSidebarTabs />, { router: false });
  const groupTop = () =>
    screen.getByRole("button", { name: /env-1/ }).element().getBoundingClientRect().top;
  const beforeTop = groupTop();
  await userEvent.click(screen.getByRole("button", { name: "Search bots" }));
  const input = screen.getByRole("searchbox", { name: "Search bots" });
  await expect.element(input).toHaveFocus();
  expect(Math.round(groupTop() - beforeTop)).toBe(0);
  await userEvent.fill(input, "Res");
  await userEvent.click(screen.getByRole("button", { name: "Close bot search" }));
  await expect.element(input).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Search bots" })).toHaveFocus();
  await userEvent.click(screen.getByRole("button", { name: "Search bots" }));
  await expect.element(screen.getByRole("searchbox", { name: "Search bots" })).toHaveFocus();
  await act(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await expect
    .element(screen.getByRole("searchbox", { name: "Search bots" }))
    .not.toBeInTheDocument();
});
