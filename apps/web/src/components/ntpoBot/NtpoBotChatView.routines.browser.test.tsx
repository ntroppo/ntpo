import type { NtpoBotRow } from "@ntpo/client-runtime/ntpoBot";
import {
  EnvironmentId,
  OrchestrationV2TurnItemJson,
  ThreadId,
  type OrchestrationV2ProjectedTurnItem,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { type ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { turnItem } from "./NtpoBotChatView.sync.fixtures";

import "~/index.css";

const probe = vi.hoisted(() => ({ routines: 0, strips: 0, answers: new Map<unknown, unknown>() }));
vi.mock("../WorkspacePageHeader", () => ({
  WorkspacePageHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
}));
vi.mock("./NtpoBotModelPicker", () => ({ NtpoBotModelPicker: () => null }));
vi.mock("./NtpoBotAvatar", () => ({
  NtpoBotAvatar: () => null,
  NtpoBotMainAvatar: () => null,
  NtpoBotSessionAvatar: () => null,
}));
vi.mock("../settings/MemorySettings", () => ({ MemorySettingsEntry: () => null }));
vi.mock("./NtpoBotTaskChip", () => ({ NtpoBotTaskChip: () => null }));
vi.mock("./NtpoBotStatusCard", () => ({ NtpoBotStatusCard: () => null }));

vi.mock("~/hooks/useMediaQuery", () => ({ useMediaQuery: () => false }));

vi.mock("~/timestampFormat", async (original) => ({
  ...(await original<typeof import("~/timestampFormat")>()),
  timestampLocale: "en-US",
}));
vi.mock("./useBotRoster", () => ({
  useBotThreads: () => ({
    rows: [],
    supported: true,
    loaded: true,
    failed: false,
    turnsWaiting: [],
    chips: new Map(),
    refresh: () => {},
  }),
}));
vi.mock("./NtpoBotRoutines", async (original) => {
  const real = await original<typeof import("./NtpoBotRoutines")>();
  return {
    ...real,
    NtpoBotRoutines: (props: Parameters<typeof real.NtpoBotRoutines>[0]) => {
      probe.routines += 1;
      return <real.NtpoBotRoutines {...props} />;
    },
  };
});
vi.mock("./NtpoBotRoutineRuns", async (original) => {
  const real = await original<typeof import("./NtpoBotRoutineRuns")>();
  return {
    ...real,
    NtpoBotRoutineRuns: (props: Parameters<typeof real.NtpoBotRoutineRuns>[0]) => {
      probe.strips += 1;
      return <real.NtpoBotRoutineRuns {...props} />;
    },
  };
});
vi.mock("~/state/server", async (original) => {
  const real = await original<typeof import("~/state/server")>();
  return {
    ...real,
    serverEnvironment: { ...real.serverEnvironment, scheduledTasksLive: () => "routines" },
  };
});
vi.mock("~/state/channels", async (original) => {
  const real = await original<typeof import("~/state/channels")>();
  return {
    ...real,
    channelEnvironment: {
      ...real.channelEnvironment,
      listBotNotes: () => "notes",
      listBotArtifacts: () => "artifacts",
      slackSettings: () => "slack",
      getInput: (key: { input: { inputId: string } }) => `input:${key.input.inputId}`,
    },
  };
});
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useServerConfigs: () => new Map(),
}));
vi.mock("~/state/use-atom-command", async (original) => ({
  ...(await original<typeof import("~/state/use-atom-command")>()),
  useAtomCommand: () => async () => ({ _tag: "Success", value: {} }),
}));
vi.mock("~/state/query", async (original) => {
  const { routine } = await import("./NtpoBotChatView.routines.fixtures");
  const answerFor = (atom: unknown) => ({
    data:
      atom === null
        ? null
        : atom === "routines"
          ? { tasks: [routine] }
          : atom === "input:in-1"
            ? { reply: { text: "Morning digest: all green." } }
            : atom === "artifacts"
              ? { artifacts: [], truncated: false }
              : atom === "slack"
                ? []
                : { tasks: [] },
    failure: null,
    error: null,
    isPending: false,
    isSuccess: true,
    refresh: () => {},
  });
  return {
    ...(await original<typeof import("~/state/query")>()),
    useEnvironmentQuerySelector: () => ({ _tag: "Success", waiting: false }),
    useEnvironmentQuery: (atom: unknown) => {
      if (!probe.answers.has(atom)) probe.answers.set(atom, answerFor(atom));
      return probe.answers.get(atom);
    },
  };
});

import { NtpoBotChatView } from "./NtpoBotChatView";

function setup() {
  probe.routines = 0;
  probe.strips = 0;
  probe.answers.clear();
}

const environmentId = EnvironmentId.make("local");
const threadId = ThreadId.make("bot");
const at = "2026-11-14T09:00:00.000Z";
const decodeItem = Schema.decodeUnknownSync(OrchestrationV2TurnItemJson);
const bot = (id: string, text: string): Extract<NtpoBotRow, { kind: "bot" }> => ({
  kind: "bot",
  id,
  text,
  createdAt: at,
  tone: "reply",
  proactive: false,
  replyTo: null,
  options: [],
  firstInGroup: true,
  groupPosition: "single",
});
function item(id: string, text: string, ordinal: number, inReplyTo?: string) {
  const decoded = decodeItem({
    ...turnItem(threadId, id, "assistant", text, ordinal),
    startedAt: at,
    completedAt: at,
    updatedAt: at,
    channel: {
      conversationId: "conv",
      originKind: "ntpo",
      kind: "receipt",
      ...(inReplyTo === undefined ? {} : { inReplyToInputId: inReplyTo }),
    },
  });
  return {
    position: ordinal,
    visibility: "local",
    sourceThreadId: threadId,
    sourceItemId: decoded.id,
    item: decoded,
  } satisfies OrchestrationV2ProjectedTurnItem;
}
const earlier = bot("earlier", "Earlier message");
const reply = bot("reply-1", "Morning digest: all green.");

function view(
  rows: ReadonlyArray<NtpoBotRow>,
  items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
) {
  return (
    <div style={{ width: 1200, height: 700, display: "flex" }}>
      <NtpoBotChatView
        availability={{ kind: "ready", bot: { environmentId, threadId } }}
        canOperate
        rows={rows}
        visibleTurnItems={items}
        rowsForTask={() => rows}
        onSend={() => {}}
        onRetryInput={() => {}}
        legacyAgentRoute={null}
      />
    </div>
  );
}
const dot = () => page.getByRole("button", { name: "Run on Nov 14, 9:00 AM, completed" });
const popup = () => page.getByRole("dialog");

it("a chat update does not redraw a routine row when no popover is open", async () => {
  setup();
  const first = bot("first", "Streamed first");
  const second = bot("second", "Streamed second");
  await using screen = await render(view([earlier], []));
  await userEvent.click(screen.getByRole("button", { name: "ntpo bot home" }));
  await expect.element(dot()).toBeVisible();

  await screen.rerender(view([earlier, first], [item("first", first.text, 1)]));
  await expect.element(screen.getByText("Streamed first")).toBeVisible();
  const settled = { ...probe };
  await screen.rerender(
    view([earlier, first, second], [item("first", first.text, 1), item("second", second.text, 2)]),
  );
  await expect.element(screen.getByText("Streamed second")).toBeVisible();
  expect(probe).toEqual(settled);
});

it("an open run gains Show in chat when its reply arrives in the chat", async () => {
  setup();
  await using screen = await render(view([earlier], []));
  await userEvent.click(screen.getByRole("button", { name: "ntpo bot home" }));
  await userEvent.click(dot());
  await expect.element(popup()).toMatchTextContent("Morning digest: all green.");
  const offer = () => popup().getByRole("button", { name: "Show in chat" });
  expect(offer().query()).toBeNull();
  await screen.rerender(view([earlier, reply], [item("reply-1", reply.text, 1, "in-1")]));
  await expect.element(offer()).toBeVisible();
  await userEvent.click(offer());
  await expect.element(popup()).not.toBeInTheDocument();
  expect(document.activeElement?.getAttribute("data-bot-row")).toBe("reply-1");
});
