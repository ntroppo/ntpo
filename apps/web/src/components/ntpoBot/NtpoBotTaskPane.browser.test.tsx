vi.mock("./useNtpoBotTaskChanges", () => ({ useNtpoBotTaskChanges: () => "stream:1:0" }));
import {
  BotProfile,
  BotThreadRow,
  ChannelTaskId,
  type ChannelTaskStatus,
  EnvironmentId,
  ThreadId,
} from "@ntpo/contracts";
import type { NtpoBotRow } from "@ntpo/client-runtime/ntpoBot";
import { useState, type ReactNode } from "react";
import * as Schema from "effect/Schema";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import "~/index.css";

const state = vi.hoisted(() => ({
  noRows: false,
  doneMeans: undefined as string | undefined,
  lookupSupported: false,
  supportsSnooze: false,
  snooze: vi.fn(async () => ({ _tag: "Success" })),
  unsnooze: vi.fn(async () => ({ _tag: "Success" })),
  lookup: vi.fn(),
  showMenu: vi.fn(),
  send: vi.fn(() => true),

  update: vi.fn(async (call?: { readonly input?: { readonly clientRequestId?: string } }) =>
    call?.input?.clientRequestId === undefined ? { _tag: "Success" } : state.retryResult,
  ),
  retryResult: {
    _tag: "Success",
    value: { status: "started", taskId: "task-1", generation: 3 },
  } as { _tag: string; value: Record<string, unknown> },
  row: { status: "waiting_input", generation: undefined, unread: true } as {
    status: ChannelTaskStatus;
    generation: number | undefined;
    unread: boolean;
  },
  supportsRetry: true,
  refresh: vi.fn(),
  session: vi.fn(),
  lists: [] as Array<string | null>,
  rows: [] as ReadonlyArray<NtpoBotRow>,
  realTimeline: false,
  sourceIdentity: "first" as string | null,
  baseline: new Set<string>(),
  sources: new Set<string>(),
  chips: new Map<string, unknown>(),
  attachmentSupport: null as { readonly maxUploadBytes: number | null } | null,
  released: [] as Array<ReadonlyArray<string>>,
  connecting: false,
}));

vi.mock("./ntpoBotAttachments", async (original) => {
  const real = await original<typeof import("./ntpoBotAttachments")>();
  return {
    ...real,
    releaseNtpoBotAttachments: (
      attachments: Parameters<typeof real.releaseNtpoBotAttachments>[0],
    ) => {
      state.released.push(attachments.map((attachment) => attachment.name));
      real.releaseNtpoBotAttachments(attachments);
    },
  };
});
vi.mock("./useNtpoBotSource", () => ({
  useNtpoBotSource: () => ({ baselineIds: state.baseline, sourceIds: state.sources }),
}));
vi.mock("@effect/atom-react", async (original) => ({
  ...(await original<typeof import("@effect/atom-react")>()),
  useAtomValue: () => true,
}));
vi.mock("~/localApi", async (original) => ({
  ...(await original<typeof import("~/localApi")>()),
  readLocalApi: () => ({ contextMenu: { show: state.showMenu } }),
}));
vi.mock("~/state/channels", () => ({
  channelEnvironment: {
    getBotTask: { permissionAtom: () => null },
    snoozeBotTask: { permissionAtom: () => null },
    unsnoozeBotTask: { permissionAtom: () => null },
    updateTaskView: { permissionAtom: () => null },
    retryTask: { permissionAtom: () => null },
  },
}));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: (command: unknown) =>
    command === channelEnvironment.getBotTask
      ? state.lookup
      : command === channelEnvironment.snoozeBotTask
        ? state.snooze
        : command === channelEnvironment.unsnoozeBotTask
          ? state.unsnooze
          : state.update,
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  useEnvironments: () => ({ isReady: true, environments: [{ environmentId: "env" }] }),
}));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useServerConfigs: () =>
    new Map([
      [
        "env",
        { environment: { capabilities: { ntpoBotTaskLookupSearch: state.lookupSupported } } },
      ],
    ]),
  useThreadShell: () => ({}),
  resolveThreadDetailRef: () => null,
  useThreadVisibleTurnItems: () => [],
}));
vi.mock("~/hooks/useResizableWidth", () => ({
  RESIZABLE_WIDTH_PROPERTY: "--resizable-width",
  useResizableWidth: () => ({ width: 480, handlers: {} }),
}));
vi.mock("./NtpoBotWorkDetails", () => ({
  NtpoBotWorkDetails: () => null,
  NtpoBotUnavailableWork: () => null,
}));
vi.mock("../WorkspacePageHeader", () => ({
  WorkspacePageHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
}));
vi.mock("./NtpoBotModelPicker", () => ({ NtpoBotModelPicker: () => null }));
vi.mock("./NtpoBotAvatar", () => ({
  NtpoBotAvatar: () => null,
  NtpoBotMainAvatar: () => null,
  NtpoBotSessionAvatar: () => null,
}));
vi.mock("./NtpoBotStepsProvider", () => ({
  NtpoBotStepsProvider: ({ children }: { children: ReactNode }) => children,
  NtpoBotStepsReader: ({ children }: { children: ReactNode }) => children,
}));
const decodeBotThreadRow = Schema.decodeSync(BotThreadRow);

vi.mock("./NtpoBotTimeline", async (original) => {
  const { NtpoBotQuestionCard } = await import("./NtpoBotQuestionCard");
  const actual = await original<typeof import("./NtpoBotTimeline")>();
  return {
    NtpoBotActivityContext: actual.NtpoBotActivityContext,
    NtpoBotTimeline: (props: {
      readonly rows: ReadonlyArray<NtpoBotRow>;
      readonly onPick?: (answer: string, taskId?: string, questionId?: string) => void;
      readonly submissions?: ReadonlyArray<{ readonly key: string }>;
    }) =>
      state.realTimeline ? (
        <actual.NtpoBotTimeline {...props} onRetry={() => {}} />
      ) : (
        <div data-submissions={props.submissions?.map((send) => send.key).join(",")}>
          Task timeline
          {props.rows.map((row) =>
            row.kind === "bot" ? (
              <NtpoBotQuestionCard key={row.id} row={row} body={row.text} onPick={props.onPick} />
            ) : null,
          )}
        </div>
      ),
  };
});

vi.mock("./useBotRoster", () => ({
  useBotThreads: (_environmentId: string, bot: { botId: string } | null) => {
    state.lists.push(bot?.botId ?? null);
    return {
      rows: state.noRows
        ? []
        : [
            decodeBotThreadRow({
              kind: "task",
              task: {
                taskId: "task-1",
                title: bot === null ? "Review work" : "Find sources",
                ...(state.doneMeans === undefined ? {} : { doneMeans: state.doneMeans }),
                status: state.row.status,
                updatedAt: "2026-11-04T10:00:00.000Z",
                ...(state.row.generation === undefined ? {} : { generation: state.row.generation }),
              },
              view: { taskId: "task-1", pinnedAt: null, doneAt: null, readThrough: null },
              lastActivityAt: "2026-11-04T10:00:00.000Z",
              unread: state.row.unread,
              mainMessagesSinceQuiet: 0,
            }),
          ],
      remoteWork: [],
      supportsSnooze: state.supportsSnooze,
      loaded: true,
      failed: false,
      chips: state.chips,
      refresh: state.refresh,
    };
  },
}));
vi.mock("./useNtpoBotSession", () => ({
  useNtpoBotSession: (_items: unknown, taskId: string) => {
    state.session(taskId);
    return {
      availability: state.connecting
        ? { kind: "connecting", environmentId: "env" }
        : { kind: "ready", bot: { environmentId: "env", threadId: "bot-thread" } },
      canOperate: true,
      supportsTaskRetry: state.supportsRetry,
      visibleTurnItems: [],
      source: {
        identity: state.sourceIdentity,
        baselineIds: state.baseline,
        sourceIds: state.sources,
      },
      rowsForTask: (id: string) => {
        state.session(id);
        return state.rows;
      },
      attachmentSupport: state.attachmentSupport,
      onSendToTask: state.send,
      onRetryInput: () => {},
      onDiscardInput: () => {},
    };
  },
}));
import { channelEnvironment } from "~/state/channels";
import { NtpoBotMemberContext } from "./ntpoBotMemberContext";
import { NtpoBotTaskPane } from "./NtpoBotTaskPane";
import { ntpoBotHomeKey } from "./ntpoBotHomeRequest";
import { resetTaskReadAcknowledgementsForTests } from "./useAcknowledgeTaskRead";
import { NtpoBotRouteDrafts } from "./NtpoBotRouteDrafts";
import { NtpoBotChatView } from "./NtpoBotChatView";
import { useNtpoBotSession } from "./useNtpoBotSession";
import { HoldsNavigation, NavigationHoldsPaused } from "~/lib/navigationHolds";

function Pane({ onClose, taskId = "task-1" }: { onClose: () => void; taskId?: string }) {
  const session = useNtpoBotSession();
  return (
    <NtpoBotTaskPane
      environmentId={EnvironmentId.make("env")}
      session={session}
      taskId={ChannelTaskId.make(taskId)}
      narrow
      onClose={onClose}
    />
  );
}

it("does not pass an earlier source's submission to the same task in a new source", async () => {
  state.sourceIdentity = "first";
  state.send.mockReturnValueOnce("old-key" as never);
  using _cleanup = {
    [Symbol.dispose]: () => {
      state.sourceIdentity = "first";
    },
  };
  await using screen = await render(<Pane onClose={() => {}} />);
  await userEvent.type(screen.getByPlaceholder("Message ntpo bot"), "hello{Enter}");
  expect(
    screen.container.querySelector("[data-submissions]")?.getAttribute("data-submissions"),
  ).toBe("old-key");
  state.sourceIdentity = "second";
  await screen.rerender(<Pane onClose={() => {}} />);
  expect(
    screen.container.querySelector("[data-submissions]")?.getAttribute("data-submissions"),
  ).toBe("");
});

it("does not jump a new source when an earlier task submission appears later", async () => {
  state.sourceIdentity = "first";
  state.realTimeline = true;
  state.send.mockReturnValueOnce("old-key" as never);
  using _cleanup = {
    [Symbol.dispose]: () => {
      state.sourceIdentity = "first";
      state.realTimeline = false;
      state.rows = [];
    },
  };
  const rows: Array<Extract<NtpoBotRow, { kind: "user" }>> = Array.from({ length: 40 }, (_, i) => ({
    kind: "user",
    id: `history-${i}`,
    sendKey: null,
    requestKey: null,
    text: `Message ${i}`,
    createdAt: "2026-11-04T10:00:00.000Z",
    firstInGroup: true,
    groupPosition: "single",
    delivery: { state: "delivered" },
    showReceipt: false,
  }));
  state.rows = rows;
  const view = () => (
    <div style={{ display: "flex", height: 400, width: 360 }}>
      <Pane onClose={() => {}} />
    </div>
  );
  await using screen = await render(view());
  await userEvent.type(screen.getByPlaceholder("Message ntpo bot"), "hello{Enter}");
  state.sourceIdentity = "second";
  await screen.rerender(view());
  const scroll = screen.container.querySelector<HTMLElement>(".ntpo-timeline > div")!;
  await act(() => {
    scroll.scrollTop = 0;
    scroll.dispatchEvent(new Event("scroll"));
  });
  state.rows = [
    ...rows,
    {
      ...rows[0]!,
      kind: "user",
      id: "pending:old-key",
      sendKey: "old-key",
      requestKey: null,
      text: "hello",
      delivery: { state: "sending" },
      showReceipt: false,
    },
  ];
  await screen.rerender(view());
  expect(scroll.scrollTop).toBe(0);
});

it("does not cue a historical result revealed in a task pane, but cues a new result", async () => {
  state.realTimeline = true;
  using _cleanup = {
    [Symbol.dispose]: () => {
      state.realTimeline = false;
      state.rows = [];
    },
  };
  const rows: NtpoBotRow[] = Array.from({ length: 40 }, (_, index) => ({
    kind: "user",
    id: `m-${index}`,
    sendKey: null,
    requestKey: null,
    text: `Message ${index}`,
    createdAt: "2026-11-04T10:00:00.000Z",
    firstInGroup: true,
    groupPosition: "single",
    delivery: { state: "delivered" },
    showReceipt: false,
  }));
  const bot = (id: string): NtpoBotRow => ({
    kind: "bot",
    id,
    text: id,
    tone: "reply",
    proactive: false,
    replyTo: null,
    options: [],
    createdAt: "2026-11-04T10:00:00.000Z",
    firstInGroup: true,
    groupPosition: "single",
  });
  state.rows = rows;
  state.baseline = new Set([...rows.map((row) => row.id), "history"]);
  state.sources = new Set(state.baseline);
  await using screen = await render(
    <div style={{ display: "flex", height: 400, width: 360 }}>
      <Pane onClose={() => {}} />
    </div>,
  );
  const scroll = screen.container.querySelector<HTMLElement>(".ntpo-timeline > div")!;
  await act(() => {
    scroll.scrollTop = 0;
    scroll.dispatchEvent(new Event("scroll"));
  });
  state.rows = [...rows, bot("history")];
  await screen.rerender(
    <div style={{ display: "flex", height: 400, width: 360 }}>
      <Pane onClose={() => {}} />
    </div>,
  );
  expect(screen.container.textContent).not.toContain("Jump to latest");
  state.sources = new Set([...state.sources, "new"]);
  state.rows = [...state.rows, bot("new")];
  await screen.rerender(
    <div style={{ display: "flex", height: 400, width: 360 }}>
      <Pane onClose={() => {}} />
    </div>,
  );
  expect(screen.container.textContent).toContain("Jump to latest");
});

function TwoTaskPanes() {
  const [answered, setAnswered] = useState(false);
  const original = useNtpoBotSession();
  const question: Extract<NtpoBotRow, { kind: "bot" }> = {
    kind: "bot",
    id: "question",
    text: "Which option?",
    createdAt: "2026-11-04T10:00:00.000Z",
    tone: "question",
    proactive: false,
    replyTo: null,
    options: answered ? [] : ["Keep", "Change"],
    choices: ["Keep", "Change"],
    answerTaskId: "task-1",
    answerQuestionId: "q1",
    firstInGroup: true,
    groupPosition: "single",
    ...(answered
      ? {
          answer: "Keep",
          answerIndex: 0,
          answerSending: true,
          answerInputRowId: "pending:pane-send",
        }
      : {}),
  };
  const messages: NtpoBotRow[] = Array.from({ length: 40 }, (_, index) => ({
    kind: "user",
    id: `message-${index}`,
    sendKey: null,
    requestKey: null,
    text: `Message ${index}`,
    createdAt: "2026-11-04T10:00:00.000Z",
    firstInGroup: true,
    groupPosition: "single",
    delivery: { state: "delivered" },
    showReceipt: false,
  }));
  const shown = [...messages.slice(0, 10), question, ...messages.slice(10)];
  const session = {
    ...original,
    rowsForTask: () => shown,
    onSendToTask: () => {
      setAnswered(true);
      return "pane-send";
    },
  } as unknown as ReturnType<typeof useNtpoBotSession>;
  return (
    <div style={{ display: "flex", height: 400, width: 720 }}>
      <NtpoBotTaskPane
        environmentId={EnvironmentId.make("env")}
        session={session}
        taskId={ChannelTaskId.make("task-1")}
        narrow
        onClose={() => {}}
      />
      <NtpoBotTaskPane
        environmentId={EnvironmentId.make("env")}
        session={session}
        taskId={ChannelTaskId.make("task-1")}
        narrow
        onClose={() => {}}
      />
    </div>
  );
}

function MainAndTaskPane() {
  const [answered, setAnswered] = useState(false);
  const original = useNtpoBotSession();
  const question: Extract<NtpoBotRow, { kind: "bot" }> = {
    kind: "bot",
    id: "question",
    text: "Which option?",
    createdAt: "2026-11-04T10:00:00.000Z",
    tone: "question",
    proactive: false,
    replyTo: null,
    options: answered ? [] : ["Keep", "Change"],
    choices: ["Keep", "Change"],
    answerTaskId: "task-1",
    answerQuestionId: "q1",
    firstInGroup: true,
    groupPosition: "single",
    ...(answered
      ? {
          answer: "Keep",
          answerIndex: 0,
          answerSending: true,
          answerInputRowId: "pending:main-send",
        }
      : {}),
  };
  const messages: NtpoBotRow[] = Array.from({ length: 40 }, (_, index) => ({
    kind: "user",
    id: `message-${index}`,
    sendKey: null,
    requestKey: null,
    text: `Message ${index}`,
    createdAt: "2026-11-04T10:00:00.000Z",
    firstInGroup: true,
    groupPosition: "single",
    delivery: { state: "delivered" },
    showReceipt: false,
  }));
  const shown = [...messages.slice(0, 10), question, ...messages.slice(10)];
  const send = () => {
    setAnswered(true);
    return "main-send";
  };
  const session = {
    ...original,
    rowsForTask: () => shown,
    onSendToTask: send,
  } as unknown as ReturnType<typeof useNtpoBotSession>;
  const environmentId = EnvironmentId.make("env");
  return (
    <div style={{ display: "flex", height: 400, width: 720 }}>
      <NtpoBotChatView
        environmentId={environmentId}
        availability={{
          kind: "ready",
          bot: { environmentId, threadId: ThreadId.make("bot-thread") },
        }}
        canOperate
        rows={shown}
        onSend={send}
        onSendToTask={send}
        onRetryInput={() => {}}
        legacyAgentRoute={null}
      />
      <NtpoBotTaskPane
        environmentId={environmentId}
        session={session}
        taskId={ChannelTaskId.make("task-1")}
        narrow
        onClose={() => {}}
      />
    </div>
  );
}

it("shares typed question words between the task pane and the bot chat (#3474)", async () => {
  setup();
  await using screen = await render(
    <NtpoBotRouteDrafts>
      <MainAndTaskPane />
    </NtpoBotRouteDrafts>,
  );
  const fields = screen.getByRole("textbox", { name: "Something else" });
  await userEvent.type(fields.nth(0), "Use the staging cache");
  await expect.element(fields.nth(1)).toHaveValue("Use the staging cache");
  await userEvent.type(fields.nth(1), "{End} today");
  await expect.element(fields.nth(0)).toHaveValue("Use the staging cache today");
  expect(state.send).not.toHaveBeenCalled();
});

it("failing-first: answering a task question in main chat leaves its task pane in place", async () => {
  state.realTimeline = true;
  using _timeline = {
    [Symbol.dispose]: () => {
      state.realTimeline = false;
    },
  };
  await using screen = await render(<MainAndTaskPane />);
  const scrollers = [
    ...screen.container.querySelectorAll<HTMLElement>(".ntpo-timeline > div:first-child"),
  ];
  expect(scrollers).toHaveLength(2);
  await act(() => {
    for (const scroll of scrollers) {
      scroll.scrollTop = 0;
      scroll.dispatchEvent(new Event("scroll"));
    }
  });
  const questions = [
    ...screen.container.querySelectorAll<HTMLElement>('[data-bot-row="question"]'),
  ];
  const pick = [...questions[0]!.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Keep"),
  )!;
  await act(() => pick.click());
  expect(questions[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    scrollers[0]!.getBoundingClientRect().bottom + 1,
  );
  expect(scrollers[1]!.scrollTop).toBe(0);
});

it("failing-first: a task-pane answer follows its own folded question without moving another pane", async () => {
  setup();
  state.realTimeline = true;
  using _timeline = {
    [Symbol.dispose]: () => {
      state.realTimeline = false;
    },
  };
  await using screen = await render(<TwoTaskPanes />);
  const panes = [...screen.container.querySelectorAll<HTMLElement>('[data-task-pane="task-1"]')];
  expect(panes).toHaveLength(2);
  const scrollers = panes.map((pane) => pane.querySelector<HTMLElement>(".ntpo-timeline > div")!);
  await act(() => {
    for (const scroll of scrollers) {
      scroll.scrollTop = 0;
      scroll.dispatchEvent(new Event("scroll"));
    }
  });
  await userEvent.type(
    screen.getByRole("textbox", { name: "Message ntpo bot" }).nth(0),
    "Keep{Enter}",
  );
  const anchor = panes[0]!.querySelector<HTMLElement>('[data-bot-row="question"]')!;
  expect(anchor.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    scrollers[0]!.getBoundingClientRect().bottom + 1,
  );
  expect(scrollers[1]!.scrollTop).toBe(0);
  expect(document.activeElement).toBe(panes[0]!.querySelector("textarea"));
});

function setup() {
  state.noRows = false;
  state.lookupSupported = false;
  state.chips = new Map();
  state.lookup.mockReset();
  state.showMenu.mockReset();
  state.showMenu.mockResolvedValue(null);
  resetTaskReadAcknowledgementsForTests();
  state.send.mockClear();
  state.update.mockClear();
  state.session.mockClear();
  state.attachmentSupport = null;
  state.released.length = 0;
  state.connecting = false;
}

it("opens the scoped task and acknowledges it, then sends and closes", async () => {
  setup();
  const close = vi.fn();
  await using screen = await render(<Pane onClose={close} />);
  await expect.element(screen.getByText("Review work")).toBeVisible();
  await expect.element(screen.getByText("Waiting for you", { exact: true })).toBeVisible();
  expect(state.session).toHaveBeenCalledWith("task-1");
  expect(state.update).toHaveBeenCalledWith({
    environmentId: "env",
    input: { taskId: "task-1", readThrough: "2026-11-04T10:00:00.000Z" },
  });
  await userEvent.type(screen.getByPlaceholder("Message ntpo bot"), "hello{Enter}");
  expect(state.send).toHaveBeenCalledWith("task-1", "hello", []);
  await userEvent.click(screen.getByRole("button", { name: "Back to Tasks" }));
  expect(close).toHaveBeenCalledOnce();
});

const showingRows = (rows: ReadonlyArray<NtpoBotRow>) => {
  state.rows = rows;
  return {
    [Symbol.dispose]: () => {
      state.rows = [];
    },
  };
};

it("answers its task's question with the question, picked or typed as something else (#2977)", async () => {
  setup();
  const rows: ReadonlyArray<NtpoBotRow> = [
    {
      kind: "bot",
      id: "b1",
      text: "Which cache should the build use?",
      createdAt: "2026-11-04T10:00:00.000Z",
      tone: "question",
      proactive: true,
      replyTo: null,
      options: ["Keep", "Clear"],
      choices: ["Keep", "Clear"],
      answerTaskId: "task-1",
      answerQuestionId: "q1",
      firstInGroup: true,
      groupPosition: "single",
    },
  ];
  using _rows = showingRows(rows);
  await using screen = await render(<Pane onClose={() => {}} />);
  await screen.getByRole("button", { name: "A. Keep" }).click();
  expect(state.send).toHaveBeenLastCalledWith("task-1", "Keep", [], "q1");
  await userEvent.type(screen.getByRole("textbox", { name: "Something else" }), "Both{Enter}");
  expect(state.send).toHaveBeenLastCalledWith("task-1", "Both", [], "q1");

  await userEvent.type(screen.getByRole("textbox", { name: "Something else" }), "Later");
  state.rows = [];
  state.connecting = true;
  await screen.rerender(<Pane onClose={() => {}} />);
  state.rows = rows;
  state.connecting = false;
  await screen.rerender(<Pane onClose={() => {}} />);
  await expect
    .element(screen.getByRole("textbox", { name: "Something else" }))
    .toHaveValue("Later");
});

const decodeProfile = Schema.decodeSync(BotProfile);
it("opens a member's task from that member's own list and marks it done there", async () => {
  state.update.mockClear();
  state.refresh.mockClear();
  state.lists = [];
  const member = decodeProfile({
    botId: "research",
    role: "member",
    name: "Research",
    avatar: null,
    purpose: "",
    defaultModelSelection: null,
    defaultProjectId: null,
    environmentId: "env",
    sessionThreadId: "thread-research",
    createdAt: "2026-11-04T10:00:00.000Z",
    updatedAt: "2026-11-04T10:00:00.000Z",
  });
  await using screen = await render(
    <NtpoBotMemberContext value={member}>
      <Pane onClose={() => undefined} />
    </NtpoBotMemberContext>,
  );
  await expect.element(screen.getByText("Find sources")).toBeVisible();
  await expect.element(screen.getByText("Review work")).not.toBeInTheDocument();
  expect(new Set(state.lists)).toEqual(new Set(["research"]));
  await expect.element(screen.getByPlaceholder("Message Research")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Mark done" }));
  await vi.waitFor(() =>
    expect(state.update).toHaveBeenCalledWith({
      environmentId: "env",
      input: { taskId: "task-1", done: true },
    }),
  );
  await vi.waitFor(() => expect(state.refresh).toHaveBeenCalled());
});

it("a deleted member's task link says it was deleted and sends nothing", async () => {
  state.send.mockClear();
  const member = decodeProfile({
    botId: "research",
    role: "member",
    name: "Research",
    avatar: null,
    purpose: "",
    defaultModelSelection: null,
    defaultProjectId: null,
    environmentId: "env",
    sessionThreadId: "thread-research",
    state: "deleted",
    createdAt: "2026-11-04T10:00:00.000Z",
    updatedAt: "2026-11-04T10:00:00.000Z",
  });
  await using screen = await render(
    <NtpoBotMemberContext value={member}>
      <Pane onClose={() => undefined} />
    </NtpoBotMemberContext>,
  );
  const composer = screen.getByPlaceholder("Research was deleted");
  await expect.element(composer).toBeDisabled();
  expect(state.send).not.toHaveBeenCalled();
});

function resetRetry(status: ChannelTaskStatus, generation?: number) {
  state.update.mockClear();
  state.retryResult = {
    _tag: "Success",
    value: { status: "started", taskId: "task-1", generation: 3 },
  };
  state.refresh.mockClear();

  state.row = { status, generation, unread: false };
  state.supportsRetry = true;
}

it("retries a failed task from its pane, names the attempt and refreshes the list", async () => {
  resetRetry("failed", 2);
  await using screen = await render(<Pane onClose={() => {}} />);
  await expect.element(screen.getByText("Failed · Attempt 2")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(state.update).toHaveBeenCalledOnce();
  expect(state.update).toHaveBeenCalledWith({
    environmentId: "env",
    input: { taskId: "task-1", clientRequestId: expect.any(String) },
  });
  await vi.waitFor(() => expect(state.refresh).toHaveBeenCalledOnce());
});

it("shows why the server refused a retry", async () => {
  resetRetry("cancelled");
  state.retryResult = {
    _tag: "Success",
    value: { status: "refused", taskId: "task-1", reason: "still_running" },
  };
  await using screen = await render(<Pane onClose={() => {}} />);
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("The last attempt is still stopping. Try again in a moment.");
  expect(state.refresh).not.toHaveBeenCalled();
});

it("offers no retry for work still going or on a server without it", async () => {
  resetRetry("waiting_input");
  await using screen = await render(<Pane onClose={() => {}} />);
  await expect.element(screen.getByText("Review work")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  state.row = { status: "failed", generation: undefined, unread: false };
  state.supportsRetry = false;
  await screen.rerender(<Pane onClose={() => {}} />);
  await expect.element(screen.getByText("Failed")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Retry" })).not.toBeInTheDocument();
});

it("uses the title carried from a history row when the current list no longer contains it", async () => {
  setup();
  state.noRows = true;
  const session = useNtpoBotSession();
  await using screen = await render(
    <NtpoBotTaskPane
      environmentId={EnvironmentId.make("env")}
      session={session}
      taskId={ChannelTaskId.make("task-1")}
      narrow
      onClose={() => {}}
      taskTitle="Older task"
    />,
  );
  await expect.element(screen.getByText("Older task")).toBeVisible();
  await expect.element(screen.getByText("Task thread")).not.toBeInTheDocument();
});

it("explains where to find actions for older work absent from the current list", async () => {
  setup();
  state.noRows = true;
  const session = useNtpoBotSession();
  const close = vi.fn();
  await using screen = await render(
    <NtpoBotTaskPane
      environmentId={EnvironmentId.make("env")}
      session={session}
      taskId={ChannelTaskId.make("task-1")}
      taskTitle="Older task"
      narrow
      onClose={close}
    />,
  );
  await expect.element(screen.getByText("Older task")).toBeVisible();
  await expect
    .element(screen.getByText("Status and actions for older work are in ntpo bot's Home."))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Pin", exact: true }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Mark done" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Back to Tasks" }));
  expect(close).toHaveBeenCalledOnce();
});

it("Open Home from an older task goes to the bot's chat with its Home named in history state", async () => {
  setup();
  state.noRows = true;
  const session = useNtpoBotSession();
  const close = vi.fn();
  await using screen = await render(
    <NtpoBotTaskPane
      environmentId={EnvironmentId.make("env")}
      session={session}
      taskId={ChannelTaskId.make("task-1")}
      taskTitle="Older task"
      narrow
      onClose={close}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Open Home" }));
  expect(close).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/env/bot-thread"));
  expect(screen.router?.state.location.state.ntpoBotOpenHome).toBe(
    ntpoBotHomeKey(EnvironmentId.make("env"), null),
  );
});

it("says in the header that a running task waits for your answer when its worker asks", async () => {
  setup();
  state.row = { status: "running", generation: undefined, unread: false };
  state.chips = new Map([
    [
      "task-1",
      {
        taskId: "task-1",
        taskVersion: 2,
        status: "running",
        openQuestionCount: 0,
        observed: {
          pullRequests: [],
          needsYou: [{ kind: "question", since: "2026-11-04T10:00:00.000Z" }],
        },
      },
    ],
  ]);
  await using screen = await render(<Pane onClose={() => {}} />);
  await expect.element(screen.getByText("Review work")).toBeVisible();
  await expect.element(screen.getByText("Waiting for your answer")).toBeVisible();
  expect(screen.getByText("Working", { exact: true }).query()).toBeNull();
});

it("while open or unsaved work sits in the chat behind it, Back to Tasks says so and is described by it", async () => {
  setup();
  state.noRows = true;
  const session = useNtpoBotSession();
  const text =
    "The chat behind this task has open or unsaved work. Leaving this task closes it and discards unsaved changes.";
  await using screen = await render(
    <>
      {}
      <NavigationHoldsPaused value>
        <HoldsNavigation />
      </NavigationHoldsPaused>
      <NtpoBotTaskPane
        environmentId={EnvironmentId.make("env")}
        session={session}
        taskId={ChannelTaskId.make("task-1")}
        taskTitle="Older task"
        narrow
        onClose={() => {}}
      />
    </>,
  );
  await expect
    .element(screen.getByRole("button", { name: "Back to Tasks" }))
    .toHaveAccessibleDescription(text);
  await expect.element(screen.getByRole("status")).toHaveTextContent(text);
});

it.each([
  { to: "another task of the same bot", member: false, box: "Message ntpo bot" },
  { to: "a member's task", member: true, box: "Message Research" },
])(
  "regression #3393: a draft and its file in a task's own message box are dropped, not sent, when $to opens in the pane",
  async ({ member, box }) => {
    setup();
    state.attachmentSupport = { maxUploadBytes: 1_000_000 };
    const research = decodeProfile({
      botId: "research",
      role: "member",
      name: "Research",
      avatar: null,
      purpose: "",
      defaultModelSelection: null,
      defaultProjectId: null,
      environmentId: "env",
      sessionThreadId: "thread-research",
      createdAt: "2026-11-04T10:00:00.000Z",
      updatedAt: "2026-11-04T10:00:00.000Z",
    });

    const pane = (profile: BotProfile | null, taskId: string) => (
      <NtpoBotMemberContext value={profile}>
        <Pane onClose={() => {}} taskId={taskId} />
      </NtpoBotMemberContext>
    );
    await using screen = await render(pane(null, "task-1"));
    await userEvent.type(screen.getByRole("textbox", { name: "Message ntpo bot" }), "ship it");
    const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("expected the file picker");
    await userEvent.upload(input, new File(["launch"], "checklist.txt", { type: "text/plain" }));
    await expect
      .element(screen.getByRole("list", { name: "Attachments" }))
      .toHaveTextContent("checklist.txt");
    await screen.rerender(pane(member ? research : null, "task-2"));
    const field = screen.getByRole("textbox", { name: box });
    await expect.element(field).toHaveValue("");
    await expect.element(screen.getByRole("list", { name: "Attachments" })).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Send", includeHidden: true }))
      .toBeDisabled();
    expect(state.released).toContainEqual(["checklist.txt"]);
    await userEvent.type(field, "{Enter}");
    expect(state.send).not.toHaveBeenCalled();
  },
);

it("shows the bot's completion criterion below the task title", async () => {
  state.doneMeans = "The release build passes and the documentation is published.";
  using _cleanup = {
    [Symbol.dispose]: () => {
      state.doneMeans = undefined;
    },
  };
  await using screen = await render(<Pane onClose={() => {}} />);
  await expect.element(screen.getByText("Done means", { exact: true })).toBeVisible();
  await expect.element(screen.getByText(state.doneMeans)).toBeVisible();
});

it("offers hour snooze only when the task's server supports it", async () => {
  state.supportsSnooze = false;
  state.snooze.mockClear();
  state.showMenu.mockResolvedValueOnce("hour");
  using _cleanup = {
    [Symbol.dispose]: () => {
      state.supportsSnooze = false;
    },
  };
  await using screen = await render(<Pane onClose={() => {}} />);
  expect(screen.getByRole("button", { name: "Snooze" }).query()).toBeNull();
  expect(state.snooze).not.toHaveBeenCalled();
  state.supportsSnooze = true;
  await screen.rerender(<Pane onClose={() => {}} />);
  await userEvent.click(screen.getByRole("button", { name: "Snooze" }));
  expect(state.snooze).toHaveBeenCalledWith({
    environmentId: "env",
    input: { taskId: "task-1", botId: "main", preset: "hour" },
  });
});
