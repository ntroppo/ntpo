import type { NtpoBotRow } from "@ntpo/client-runtime/ntpoBot";
import { EnvironmentId, ThreadId, TurnItemId } from "@ntpo/contracts";
import * as Base64 from "effect/encoding/Base64";
import { type ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";

import "~/index.css";

const state = vi.hoisted(() => ({ narrow: false, matched: 0, realTimeline: false }));

const artifactsQuery = vi.hoisted(() => ({ query: "artifacts" }));
vi.mock("../WorkspacePageHeader", () => ({
  WorkspacePageHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
}));
vi.mock("./NtpoBotModelPicker", () => ({ NtpoBotModelPicker: () => null }));
vi.mock("./NtpoBotAvatar", () => ({
  NtpoBotAvatar: () => null,
  NtpoBotMainAvatar: () => null,
  NtpoBotSessionAvatar: () => null,
}));

vi.mock("./NtpoBotTimeline", async (original) => {
  const { NtpoBotReplyFiles } = await import("./NtpoBotReplyFiles");
  const real = await original<typeof import("./NtpoBotTimeline")>();
  return {
    ...real,
    NtpoBotTimeline: (props: Parameters<typeof real.NtpoBotTimeline>[0]) =>
      state.realTimeline ? (
        <real.NtpoBotTimeline {...props} />
      ) : (
        <>
          <p>Earlier conversation</p>
          {props.rows.map((row) =>
            row.kind === "bot" ? <NtpoBotReplyFiles key={row.id} text={row.text} /> : null,
          )}
        </>
      ),
  };
});
vi.mock("@ntpo/client-runtime/ntpoBot", async (original) => {
  const real = await original<typeof import("@ntpo/client-runtime/ntpoBot")>();
  return {
    ...real,
    ntpoBotReplyFiles: (...args: Parameters<typeof real.ntpoBotReplyFiles>) => {
      state.matched += 1;
      return real.ntpoBotReplyFiles(...args);
    },
  };
});
vi.mock("~/hooks/useMediaQuery", () => ({ useMediaQuery: () => state.narrow }));
vi.mock("./NtpoBotStatusCard", () => ({ NtpoBotStatusCard: () => null }));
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
      listBotArtifacts: () => artifactsQuery,
      slackSettings: () => "slack",
    },
  };
});
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useServerConfigs: () =>
    new Map([["local", { environment: { capabilities: { ntpoBotLibrary: true } } }]]),
}));
const report = {
  relativePath: "reports/summary.md",
  size: 20,
  modifiedAt: "2026-11-07T10:00:00.000Z",
};

const settledListing = { _tag: "Success", waiting: false };
vi.mock("~/state/query", async (original) => ({
  ...(await original<typeof import("~/state/query")>()),
  useEnvironmentQuerySelector: () => settledListing,
  useEnvironmentQuery: (atom: unknown) => ({
    data:
      atom === null
        ? null
        : atom === artifactsQuery
          ? { artifacts: [report], truncated: false }
          : atom === "slack"
            ? []
            : { tasks: [] },
    failure: null,
    error: null,
    isPending: false,
    isSuccess: true,
    refresh: () => {},
  }),
}));
vi.mock("~/state/use-atom-command", async (original) => ({
  ...(await original<typeof import("~/state/use-atom-command")>()),
  useAtomCommand: () => async () => {
    const bytes = new TextEncoder().encode("# Weekly summary");
    return {
      _tag: "Success",
      value: {
        status: "chunk",
        relativePath: report.relativePath,
        mimeType: "text/markdown",
        size: bytes.length,
        offset: 0,
        bytesBase64: Base64.encode(bytes),
        version: "v1",
        done: true,
      },
    };
  },
}));

import { NtpoBotChatView } from "./NtpoBotChatView";

const environmentId = EnvironmentId.make("local");
const row: NtpoBotRow = {
  kind: "bot",
  id: "reply-1",
  text: "Saved it.",
  createdAt: "2026-11-07T10:00:00.000Z",
  tone: "reply",
  proactive: false,
  replyTo: null,
  options: [],
  firstInGroup: true,
  groupPosition: "single",
};

function view(
  threadId = "bot",
  rows: ReadonlyArray<NtpoBotRow> = [row],
  source?: Parameters<typeof NtpoBotChatView>[0]["source"],
) {
  return (
    <div style={{ width: 1200 }}>
      {}
      <NtpoBotChatView
        availability={{ kind: "ready", bot: { environmentId, threadId: ThreadId.make(threadId) } }}
        canOperate
        rows={rows}
        source={source}
        onSend={() => {}}
        onRetryInput={() => {}}
        legacyAgentRoute={null}
        attachmentSupport={{ maxUploadBytes: 1_000_000 }}
      />
    </div>
  );
}

it("announces a reply while a file is open without repeating it on close", async () => {
  state.narrow = false;
  state.realTimeline = true;
  try {
    const baselineIds = new Set([row.id]);
    const source = (ids: string[]) => ({
      identity: "local:bot",
      baselineIds,
      sourceIds: new Set(ids.map((id) => TurnItemId.make(id))),
      committedSends: new Map<string, string>(),
    });
    await using screen = await render(view("bot", [row], source([row.id])));
    await openLibraryFile(screen);
    await expect.element(screen.getByRole("heading", { name: "Weekly summary" })).toBeVisible();
    const fresh = { ...row, id: "new", text: "New reply" };
    await screen.rerender(view("bot", [row, fresh], source([row.id, fresh.id])));
    const status = screen.container.querySelector<HTMLElement>("[data-ntpo-bot-reply-status]");
    if (!status) throw new Error("missing bot status");
    expect(status.textContent).toMatch(/ntpo bot replied\.|New reply from ntpo bot\./);
    expect(status.closest(".hidden, [hidden], [aria-hidden=true], [inert]")).toBeNull();
    const spoken = status.textContent;
    await userEvent.click(screen.getByRole("button", { name: "Close summary.md" }));
    expect(status.textContent).toBe(spoken);
  } finally {
    state.realTimeline = false;
  }
});

async function openLibraryFile(screen: Awaited<ReturnType<typeof render>>) {
  await userEvent.click(screen.getByRole("button", { name: "ntpo bot home" }));

  await userEvent.click(page.getByRole("tab", { name: "Library" }));
  await userEvent.click(page.getByRole("button", { name: /summary\.md/ }));
}

it("a Library file opens in place of the conversation with the composer kept, and Close returns to the row", async () => {
  state.narrow = false;
  await using screen = await render(view());
  await openLibraryFile(screen);
  await expect.element(screen.getByRole("heading", { name: "Weekly summary" })).toBeVisible();
  await expect.element(screen.getByText("Earlier conversation")).not.toBeVisible();

  await expect
    .element(screen.getByRole("textbox", { name: "Message ntpo bot" }))
    .toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close summary.md" }));
  await expect.element(screen.getByText("Earlier conversation")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /summary\.md/ })).toHaveFocus();
});

it("on a narrow screen the sheet closes for the file, and Close returns to the composer", async () => {
  state.narrow = true;
  await using screen = await render(view());
  await openLibraryFile(screen);
  await expect.element(page.getByRole("tab", { name: "Library" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("heading", { name: "Weekly summary" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByText("Earlier conversation")).toBeVisible();
  await expect.element(screen.getByRole("textbox", { name: "Message ntpo bot" })).toHaveFocus();
});

it("switching to another bot closes the open file instead of showing it over that bot's chat", async () => {
  state.narrow = false;
  await using screen = await render(view());
  await openLibraryFile(screen);
  await expect.element(screen.getByRole("heading", { name: "Weekly summary" })).toBeVisible();
  await screen.rerender(view("other-bot"));
  await expect.element(screen.getByText("Earlier conversation")).toBeVisible();
  await screen.rerender(view());
  await expect.element(screen.getByText("Earlier conversation")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Weekly summary" }).query()).toBeNull();
});

it("rendering the chat again does not match its replies against the Library again", async () => {
  state.narrow = false;
  state.matched = 0;
  const rows = [{ ...row, text: "Saved `reports/summary.md`." }];
  await using screen = await render(view("bot", rows));
  await expect.element(screen.getByRole("button", { name: "Open summary.md" })).toBeVisible();
  const matched = state.matched;
  expect(matched).toBeGreaterThan(0);
  await screen.rerender(view("bot", rows));
  await screen.rerender(view("bot", rows));
  await screen.rerender(view("bot", rows));
  expect(state.matched).toBe(matched);
});
