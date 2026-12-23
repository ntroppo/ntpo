import "~/index.css";
import type { EnvironmentConnectionPresentation } from "@ntpo/client-runtime/connection";
import {
  EnvironmentId,
  MessageId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2TurnItem,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import { cloneElement, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { act, render } from "../../../test/render";
import {
  createPrimarySessionCheck,
  type PrimarySessionCheck,
} from "~/environments/primary/sessionCheck";

vi.unmock("./useNtpoBotComputerReadable");

type Connection = Pick<EnvironmentConnectionPresentation, "phase" | "failure">;
type Failure = NonNullable<Connection["failure"]>;
const state = vi.hoisted(() => ({
  botRef: null as { environmentId: EnvironmentId; threadId: ThreadId } | null,
  items: [] as ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
  presentation: null as null | {
    connection: Connection;
    serverConfig: { environment: { capabilities: object } };
  },
  primaryId: null as EnvironmentId | null,
  check: null as PrimarySessionCheck | null,
  listeners: new Set<() => void>(),
  version: 0,
}));
function useTick() {
  useSyncExternalStore(
    (listener) => {
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    },
    () => state.version,
  );
}
function notify() {
  state.version += 1;
  for (const listener of state.listeners) listener();
}

vi.mock("~/globalAgentStore", () => ({
  useGlobalAgentStore: (selector: (value: object) => unknown) => {
    useTick();
    return selector({ botRef: state.botRef });
  },
}));
vi.mock("~/globalAgentRoute", () => ({ NTPO_BOT_PATH: "/ntpo", isNtpoBotRoute: () => false }));
vi.mock("~/threadRoutes", () => ({ resolveThreadRouteTarget: () => null }));
vi.mock("./useBotRoster", () => ({ useBotThreads: () => ({ rows: [], supported: false }) }));
vi.mock("./NtpoBotMemberRows", () => ({ NtpoBotMainMenu: () => null }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useLocation: ({
    select,
  }: {
    select: (location: { pathname: string; search: object }) => unknown;
  }) => select({ pathname: "/fleet", search: {} }),
  useParams: () => ({}),
  Link: ({ children }: { children: ReactNode }) => <a href="/ntpo">{children}</a>,
}));
vi.mock("./useNtpoBotSession", () => ({ useNtpoBotEnabled: () => ({ enabled: true }) }));
vi.mock("./useNtpoBotHome", () => ({ useNtpoBotHome: () => undefined }));
vi.mock("./useNtpoBotWaitingCount", () => ({
  useNtpoBotWaitingCount: () => 2,
  useNtpoBotSidebarWaiting: () => ({
    environmentId: state.botRef?.environmentId ?? null,
    governed: false,
    count: 2,
    state: "ready",
  }),
  useMarkNtpoBotRead: () => null,
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  useEnvironment: () => {
    useTick();
    return state.presentation;
  },
  usePrimaryEnvironmentId: () => state.primaryId,
}));

vi.mock("~/environments/primary/sessionCheck", async (original) => ({
  ...(await original<typeof import("~/environments/primary/sessionCheck")>()),
  primarySessionCheck: {
    subscribe: (listener: () => void) => state.check?.subscribe(listener) ?? (() => {}),
    revoked: () => state.check?.revoked() ?? false,
  },
}));
vi.mock("~/state/channels", async (original) => ({
  ...(await original<typeof import("~/state/channels")>()),
  channelEnvironment: {
    homeCurrentOpenableWorkAtom: () => "main-work",
    homeCurrentUnreadAtom: () => "main-unread",
  },
}));
vi.mock("@effect/atom-react", async (original) => {
  const actual = await original<typeof import("@effect/atom-react")>();
  const work = { eligible: true, list: "ready", work: { running: [], waiting: [], finished: [] } };
  return {
    ...actual,
    useAtomValue: (atom: unknown) => {
      if (atom === "main-unread") return 0;
      if (atom === "main-work") return work;
      return actual.useAtomValue(atom as never);
    },
  };
});
vi.mock("./ntpoBotChannelPort", async () => {
  const React = await import("react");
  return { NtpoBotChannelContext: React.createContext(null) };
});
vi.mock("../ui/sidebar", () => ({
  SidebarGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SidebarMenu: ({ children }: { children: ReactNode }) => <ul>{children}</ul>,
  SidebarMenuItem: ({ children }: { children: ReactNode }) => <li>{children}</li>,
  SidebarMenuButton: ({ render: link, children }: { render: ReactElement; children: ReactNode }) =>
    cloneElement(link, {}, children),
  useSidebar: () => ({ isMobile: false, setOpenMobile: vi.fn() }),
}));
vi.mock("../ui/badge", () => ({
  Badge: ({ children }: { children: ReactNode }) => <b data-testid="badge">{children}</b>,
}));
vi.mock("~/state/entities", () => ({
  useThreadShell: (ref: unknown) => {
    useTick();
    return ref
      ? { lastVisitedAt: "2026-10-12T12:00:00.000Z", updatedAt: "2026-10-12T12:00:00.000Z" }
      : null;
  },
  resolveThreadDetailRef: (ref: unknown) => ref,
  useThreadVisibleTurnItems: () => {
    useTick();
    return state.items;
  },
}));
vi.mock("~/uiStateStore", () => ({
  useUiStateStore: (selector: (value: object) => unknown) =>
    selector({ threadLastVisitedAtById: {} }),
}));

import { NtpoBotMainAvatar } from "./NtpoBotAvatar";
import { NtpoBotSidebarRow } from "./NtpoBotSidebarRow";

const BOT_COMPUTER = EnvironmentId.make("bot-computer");
const OTHER_COMPUTER = EnvironmentId.make("other-computer");
const LINE = "The deploy finished";

function projectedBot(id: string, at: string, text: string): OrchestrationV2ProjectedTurnItem {
  const time = DateTime.makeUnsafe(at);
  const item = {
    id: TurnItemId.make(id),
    threadId: ThreadId.make("bot"),
    runId: null,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 0,
    status: "completed",
    title: null,
    startedAt: time,
    completedAt: time,
    updatedAt: time,
    type: "assistant_message",
    messageId: MessageId.make(`m-${id}`),
    text,
    streaming: false,
  } satisfies OrchestrationV2TurnItem;
  return {
    item,
    position: 0,
    visibility: "local",
    sourceThreadId: item.threadId,
    sourceItemId: item.id,
  };
}

function connection(phase: Connection["phase"], failure?: Failure) {
  return {
    connection: failure === undefined ? { phase } : { phase, failure },
    serverConfig: { environment: { capabilities: {} } },
  };
}

function setup({ primary = false }: { primary?: boolean } = {}) {
  state.botRef = { environmentId: BOT_COMPUTER, threadId: ThreadId.make("bot") };
  state.items = [projectedBot("b1", "2026-10-12T12:01:00.000Z", LINE)];
  state.presentation = connection("connected");
  state.primaryId = primary ? BOT_COMPUTER : OTHER_COMPUTER;
  state.listeners = new Set();
  state.version = 0;
  state.check = null;
  if (!primary) return;
  state.check = createPrimarySessionCheck({
    primary: () => ({
      environmentId: BOT_COMPUTER,
      connection: state.presentation?.connection ?? null,
    }),
    subscribePrimary: (listener) => {
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    },
    eligible: () => true,
  });
}

async function renderRow() {
  await using stack = new AsyncDisposableStack();

  const screen = stack.use(await render(<NtpoBotSidebarRow />, { router: false }));
  await expect.element(screen.getByText(LINE)).toBeVisible();
  await expect.element(screen.getByRole("img", { name: "2 waiting for you" })).toBeVisible();
  expect(screen.container.querySelector("[data-slot=ntpo-bot-waiting-mark]")).not.toBeNull();
  stack.move();
  return screen;
}

function expectClosed(screen: Awaited<ReturnType<typeof render>>) {
  expect(screen.getByText(LINE).query()).toBeNull();
  expect(screen.container.querySelector("[data-slot=ntpo-bot-relative-time]")).toBeNull();
  expect(screen.getByRole("img", { name: "2 waiting for you" }).query()).toBeNull();
  expect(screen.container.querySelector("[data-slot=ntpo-bot-waiting-mark]")).toBeNull();

  expect(
    screen
      .getByTestId("badge")
      .elements()
      .map((badge) => badge.textContent),
  ).toEqual(["Main"]);
  expect(screen.getByRole("link").query()).not.toBeNull();

  expect(screen.getByRole("link", { name: /^ntpo bot\s*Main$/ }).query()).not.toBeNull();
}

it.each([
  ["error", { kind: "blocked", reason: "authentication", detail: "Credential refused" }],
  ["reconnecting", { kind: "blocked", reason: "permission", detail: "Scope missing" }],
] as const)(
  "the main row shows no line, time or badges, and its face rests, once its computer refuses this client's credential or scope (%s); they come back once it connects",
  async (phase, failure) => {
    setup();
    await using screen = await renderRow();
    await act(async () => {
      state.presentation = connection(phase, failure);
      notify();
    });
    expectClosed(screen);
    await act(async () => {
      state.presentation = connection("connected");
      notify();
    });
    await expect.element(screen.getByText(LINE)).toBeVisible();
    await expect.element(screen.getByRole("img", { name: "2 waiting for you" })).toBeVisible();
  },
);

it("the main row shows no line once its computer is removed from the app, though its messages are still cached", async () => {
  setup();
  await using screen = await renderRow();
  await act(async () => {
    state.presentation = null;
    notify();
  });
  expectClosed(screen);
});

it("the chat header's face rests while its computer refuses this client, even as the chat says the bot works", async () => {
  setup();

  await using screen = await render(
    <NtpoBotMainAvatar chatOpen activity={{ state: "working" }} waitingOverride={0} />,
    { router: false },
  );
  await expect.element(screen.getByRole("img", { name: "Working" })).toBeVisible();
  await act(async () => {
    state.presentation = connection("error", {
      kind: "blocked",
      reason: "authentication",
      detail: "Credential refused",
    });
    notify();
  });
  expect(screen.getByRole("img").query()).toBeNull();
});

it("on this tab's own server, a refusal hides the main row's line through Retry and a later dropped socket until it connects (#3473, steady refusal)", async () => {
  setup({ primary: true });
  await using screen = await renderRow();
  await act(async () => {
    state.presentation = connection("error", {
      kind: "blocked",
      reason: "authentication",
      detail: "This browser is no longer signed in to the bot's computer.",
    });
    notify();
  });
  expectClosed(screen);

  await act(async () => {
    state.presentation = connection("connecting");
    notify();
  });
  expectClosed(screen);
  await act(async () => {
    state.presentation = connection("reconnecting", {
      kind: "retrying",
      reason: "transport",
      detail: "Socket closed",
    });
    notify();
  });
  expectClosed(screen);
  await act(async () => {
    state.presentation = connection("connected");
    notify();
  });
  await expect.element(screen.getByText(LINE)).toBeVisible();
});

it.each([
  ["host-unreachable", false],
  ["transport", false],
  ["transport", true],
] as const)(
  "guard: a computer that cannot be reached (%s, its own server: %s) keeps the main row's line while nothing says its access ended",
  async (reason, primary) => {
    setup({ primary });
    await using screen = await renderRow();
    await act(async () => {
      state.presentation = connection("reconnecting", {
        kind: "retrying",
        reason,
        detail: "Unreachable",
      });
      notify();
    });
    expect(screen.getByText(LINE).query()).not.toBeNull();
    await expect.element(screen.getByRole("img", { name: "2 waiting for you" })).toBeVisible();
  },
);
