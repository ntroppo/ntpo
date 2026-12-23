import type { NtpoBotRow } from "@ntpo/client-runtime/ntpoBot";
import {
  ChannelInputId,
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

const state = vi.hoisted(() => ({ narrow: false, offered: [] as boolean[] }));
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
vi.mock("./NtpoBotFileViewer", () => ({ NtpoBotFileViewer: () => <p>Open file</p> }));
vi.mock("~/hooks/useMediaQuery", () => ({ useMediaQuery: () => state.narrow }));

vi.mock("./NtpoBotWorkPanel", async () => {
  const { useContext } = await import("react");
  const { NtpoBotRunInChat } = await import("./ntpoBotRunRow");
  function NtpoBotWorkPanel(props: {
    onOpenFile: (file: { relativePath: string; size: number; modifiedAt: string }) => void;
  }) {
    const showRunInChat = useContext(NtpoBotRunInChat);
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            const show = showRunInChat?.("in-1");
            state.offered.push(show !== undefined);
            show?.();
          }}
        >
          Show run
        </button>
        <button
          type="button"
          onClick={() =>
            props.onOpenFile({
              relativePath: "notes.md",
              size: 1,
              modifiedAt: "2026-11-14T09:00:00Z",
            })
          }
        >
          Open notes
        </button>
      </div>
    );
  }
  return { NtpoBotWorkPanel };
});

import { NtpoBotChatView } from "./NtpoBotChatView";
import { NtpoBotChatHidden } from "./ntpoBotLayout";

function setup(narrow: boolean) {
  state.narrow = narrow;
  state.offered = [];
}

const threadId = ThreadId.make("bot");
const at = "2026-11-14T09:00:00.000Z";
const decodeItem = Schema.decodeUnknownSync(OrchestrationV2TurnItemJson);
const replyItem = decodeItem({
  ...turnItem(threadId, "reply-1", "assistant", "Morning digest: all green.", 0),
  startedAt: at,
  completedAt: at,
  updatedAt: at,
  channel: {
    conversationId: "conv",
    originKind: "ntpo",
    kind: "result",
    inReplyToInputId: ChannelInputId.make("in-1"),
  },
});
const visibleTurnItems: OrchestrationV2ProjectedTurnItem[] = [
  {
    position: 0,
    visibility: "local",
    sourceThreadId: threadId,
    sourceItemId: replyItem.id,
    item: replyItem,
  },
];
const replyRow: NtpoBotRow = {
  kind: "bot",
  id: "reply-1",
  text: "Morning digest: all green.",
  createdAt: at,
  tone: "result",
  proactive: false,
  replyTo: null,
  options: [],
  firstInGroup: true,
  groupPosition: "single",
};
const earlier: NtpoBotRow = { ...replyRow, id: "earlier", text: "Earlier message" };

function view(hidden = false) {
  return (
    <div style={{ width: 1200, height: 700, display: "flex" }}>
      <NtpoBotChatHidden value={hidden}>
        <NtpoBotChatView
          availability={{
            kind: "ready",
            bot: { environmentId: EnvironmentId.make("local"), threadId },
          }}
          canOperate
          rows={[earlier, replyRow]}
          visibleTurnItems={visibleTurnItems}
          onSend={() => {}}
          onRetryInput={() => {}}
          legacyAgentRoute={null}
        />
      </NtpoBotChatHidden>
    </div>
  );
}
const focusedRow = () => document.activeElement?.getAttribute("data-bot-row");

it("Show in chat focuses the run's reply beside the chat at once, and is not offered while a file or a task covers the chat", async () => {
  setup(false);
  await using screen = await render(view());
  await userEvent.click(screen.getByRole("button", { name: "ntpo bot home" }));
  await userEvent.click(screen.getByRole("button", { name: "Show run" }));
  expect(state.offered).toEqual([true]);
  expect(focusedRow()).toBe("reply-1");

  await expect.element(screen.getByRole("button", { name: "Show run" })).toBeVisible();
  await screen.rerender(view(true));
  await userEvent.click(screen.getByRole("button", { name: "Show run" }));
  await screen.rerender(view());
  await userEvent.click(screen.getByRole("button", { name: "Open notes" }));
  await expect.element(screen.getByText("Open file")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Show run" }));
  expect(state.offered).toEqual([true, false, false]);
});

it("Show in chat from the sheet closes it and lands on the reply instead of the Home chip", async () => {
  setup(true);
  await using screen = await render(view());
  await userEvent.click(screen.getByRole("button", { name: "ntpo bot home" }));
  await userEvent.click(page.getByRole("button", { name: "Show run" }));
  expect(state.offered).toEqual([true]);
  await expect.element(page.getByRole("button", { name: "Show run" })).not.toBeInTheDocument();
  await vi.waitFor(() => expect(focusedRow()).toBe("reply-1"));
});
