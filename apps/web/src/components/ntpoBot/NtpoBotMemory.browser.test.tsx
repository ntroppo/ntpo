import {
  BotProfile,
  ChannelGatewayError,
  EnvironmentAuthorizationError,
  EnvironmentId,
  ntpoBotChangeNoteMessage,
  ntpoBotForgetNoteMessage,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  supported: true,
  data: null as unknown,
  failure: null as unknown,
  minute: "2026-11-07T12:00",
  listeners: new Set<() => void>(),
  pending: false,
  refresh: vi.fn(),
  requested: vi.fn(),
}));
vi.mock("~/hooks/useNowMinute", () => ({ useNowMinute: () => state.minute }));
vi.mock("~/state/entities", () => ({
  useServerConfigs: () =>
    new Map(
      ["env", "other"].map((id) => [
        id,
        { environment: { capabilities: { ntpoBotNotes: state.supported } } },
      ]),
    ),
}));
vi.mock("~/state/channels", () => ({
  channelEnvironment: {
    listBotNotes: (target: unknown) => {
      state.requested(target);
      return "notes";
    },
  },
}));
vi.mock("~/state/query", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    state.listeners.add(listener);
    return () => {
      state.listeners.delete(listener);
    };
  };
  return {
    useEnvironmentQuery: (atom: unknown) => {
      const data = useSyncExternalStore(subscribe, () => state.data);
      return {
        data: atom === null ? null : data,
        failure: atom === null ? null : state.failure,
        error: state.failure === null ? null : "failed",
        isPending: state.pending,
        isSuccess: state.data !== null,
        refresh: state.refresh,
      };
    },
  };
});
import { NtpoBotMemberContext } from "./ntpoBotMemberContext";
import { NtpoBotMemory } from "./NtpoBotMemory";
import { navigationBlocked } from "~/lib/navigationHolds";

const environmentId = EnvironmentId.make("env");
const decodeProfile = Schema.decodeSync(BotProfile);
const older = { index: 0, date: null, text: "Keep replies short" };
const newer = { index: 1, date: "2026-11-07", text: 'Reply in "Korean"' };

function setup(
  options: { data?: unknown; failure?: unknown; supported?: boolean; minute?: string } = {},
) {
  state.supported = options.supported ?? true;
  state.minute = options.minute ?? "2026-11-07T12:00";
  state.data =
    options.data === undefined
      ? { revision: "r1", notes: [newer, older], truncated: false }
      : options.data;
  state.failure = options.failure ?? null;
  state.pending = false;
  state.refresh.mockReset();
  state.requested.mockReset();
}

it("lists notes newest first with their date and says how ntpo bot uses them", async () => {
  setup();
  await using screen = await render(<NtpoBotMemory environmentId={environmentId} />);
  await expect
    .element(
      screen.getByText(
        "ntpo bot uses notes from its next conversation session. Notes are shared with Slack and iMessage.",
      ),
    )
    .toBeVisible();
  const items = [...screen.container.querySelectorAll("li")].map((item) => item.textContent);
  expect(items).toEqual([
    '2026-11-07Reply in "Korean"Ask to changeAsk to forget',
    "UndatedKeep replies shortAsk to changeAsk to forget",
  ]);
  expect(
    screen.getByText("Every bot on this computer shares these notes with ntpo bot.").query(),
  ).toBeNull();
});

it("says when there are no notes yet", async () => {
  setup({ data: { revision: null, notes: [], truncated: false } });
  await using screen = await render(<NtpoBotMemory environmentId={environmentId} />);
  await expect.element(screen.getByText("No notes yet")).toBeVisible();
});

it("a member uses the older server’s shared notes view and unscoped list request", async () => {
  setup({ data: { revision: "r1", notes: [newer], truncated: true } });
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
    createdAt: "2026-11-07T00:00:00.000Z",
    updatedAt: "2026-11-07T00:00:00.000Z",
  });
  await using screen = await render(
    <NtpoBotMemberContext value={member}>
      <NtpoBotMemory environmentId={environmentId} />
    </NtpoBotMemberContext>,
  );
  await expect
    .element(screen.getByText("Every bot on this computer shares these notes with ntpo bot."))
    .toBeVisible();
  await expect.element(screen.getByText(/^memory.md is larger than 64 KB/)).toBeVisible();
  expect(state.requested).toHaveBeenCalledWith({ environmentId, input: {} });
});

it("Ask to forget drafts the quoted note and nothing else", async () => {
  setup();
  const onDraft = vi.fn();
  await using screen = await render(
    <NtpoBotMemory environmentId={environmentId} onDraft={onDraft} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Ask to forget" }).first());
  expect(onDraft).toHaveBeenCalledTimes(1);
  expect(onDraft).toHaveBeenCalledWith(ntpoBotForgetNoteMessage(newer.text));
});

it("a refused fill keeps the new wording for a successful retry", async () => {
  setup();
  const onDraft = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  await using screen = await render(
    <NtpoBotMemory environmentId={environmentId} onDraft={onDraft} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Ask to change" }).first());
  const field = screen.getByRole("textbox", { name: "New wording" });
  await expect.element(field).toHaveValue(newer.text);
  await expect.element(screen.getByRole("button", { name: "Fill message" })).toBeDisabled();
  await userEvent.clear(field);
  await userEvent.type(field, "Reply in English");
  await userEvent.click(screen.getByRole("button", { name: "Fill message" }));
  await expect.element(field).toHaveValue("Reply in English");
  await userEvent.click(screen.getByRole("button", { name: "Fill message" }));
  expect(onDraft).toHaveBeenCalledWith(ntpoBotChangeNoteMessage(newer.text, "Reply in English"));
  expect(screen.getByRole("textbox", { name: "New wording" }).query()).toBeNull();
});

it("new wording being written holds back a New bot open until it is cancelled", async () => {
  setup();
  await using screen = await render(
    <NtpoBotMemory environmentId={environmentId} onDraft={() => true} />,
  );
  expect(navigationBlocked()).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Ask to change" }).first());
  await expect.element(screen.getByRole("textbox", { name: "New wording" })).toBeVisible();
  expect(navigationBlocked()).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(navigationBlocked()).toBe(false);
});

it("notes reading alike but for spacing are held back, since a request names a note by its words", async () => {
  const first = { index: 0, date: "2026-11-01", text: "Use pnpm" };
  const second = { index: 1, date: "2026-11-02", text: "Use  pnpm" };
  setup({ data: { revision: "r1", notes: [second, first], truncated: false } });
  const onDraft = vi.fn();
  await using screen = await render(
    <NtpoBotMemory environmentId={environmentId} onDraft={onDraft} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Ask to forget" }).nth(1));
  await expect
    .element(
      screen.getByText(
        "More than one note reads “Use pnpm”, so ntpo bot can't tell which one you mean.",
      ),
    )
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Copy note" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Discard" }));
  await userEvent.click(screen.getByRole("button", { name: "Ask to change" }).first());
  await userEvent.fill(screen.getByRole("textbox", { name: "New wording" }), "Use vp");
  await expect.element(screen.getByRole("button", { name: "Copy new wording" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Fill message" }).query()).toBeNull();
  expect(onDraft).not.toHaveBeenCalled();
});

it("a list cut to the newest part of memory.md holds back every note's request", async () => {
  setup({ data: { revision: "r1", notes: [newer, older], truncated: true } });
  const onDraft = vi.fn();
  await using screen = await render(
    <NtpoBotMemory environmentId={environmentId} onDraft={onDraft} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Ask to forget" }).nth(1));
  await expect
    .element(
      screen.getByText(
        "This list shows only the newest part of memory.md, so another note may also read “Keep replies short” and ntpo bot can't tell which one you mean.",
      ),
    )
    .toBeVisible();
  expect(onDraft).not.toHaveBeenCalled();
});

it("cannot ask while the chat cannot send", async () => {
  setup();
  await using screen = await render(<NtpoBotMemory environmentId={environmentId} />);
  await expect
    .element(screen.getByRole("button", { name: "Ask to forget" }).first())
    .toBeDisabled();
  await expect
    .element(screen.getByRole("button", { name: "Ask to change" }).first())
    .toBeDisabled();
});

it("a new list drops an open change so new wording never lands on another note", async () => {
  setup();
  await using screen = await render(
    <NtpoBotMemory environmentId={environmentId} onDraft={() => true} />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Ask to change" }).nth(1));
  await expect
    .element(screen.getByRole("textbox", { name: "New wording" }))
    .toHaveValue(older.text);
  state.data = { revision: "r2", notes: [{ ...newer, index: 0 }], truncated: false };
  await screen.rerender(<NtpoBotMemory environmentId={environmentId} onDraft={() => true} />);
  await expect.element(screen.getByText(newer.text)).toBeVisible();
  expect(screen.getByRole("textbox", { name: "New wording" }).query()).toBeNull();
});

it("an older server is not asked for notes", async () => {
  setup({ supported: false });
  await using screen = await render(<NtpoBotMemory environmentId={environmentId} />);
  await expect.element(screen.getByText("Notes need a newer ntpo server.")).toBeVisible();
  expect(state.requested).not.toHaveBeenCalled();
});

it.each([
  {
    name: "missing memory read",
    failure: new EnvironmentAuthorizationError({ message: "no", requiredScope: "memory:read" }),
    copy: "This device can't read ntpo bot's notes.",
    retry: false,
  },
  {
    name: "not ntpo bot's home",
    failure: new ChannelGatewayError({ reason: "not_home" }),
    copy: "ntpo bot's notes are on its home computer.",
    retry: false,
  },
  {
    name: "other failure",
    failure: new Error("socket"),
    copy: "Couldn't load ntpo bot's notes.",
    retry: true,
  },
])("shows why notes cannot load: $name", async ({ failure, copy, retry }) => {
  setup({ data: null, failure });
  await using screen = await render(<NtpoBotMemory environmentId={environmentId} />);
  await expect.element(screen.getByText(copy)).toBeVisible();
  const again = screen.getByRole("button", { name: "Try again" });
  if (!retry) {
    expect(again.query()).toBeNull();
    return;
  }
  state.refresh.mockClear();
  state.refresh.mockImplementationOnce(() => {
    state.failure = null;
    state.data = {
      revision: "recovered",
      notes: [{ ...older, text: "Recovered note" }],
      truncated: false,
    };
    for (const listener of state.listeners) listener();
  });
  await userEvent.click(again);
  expect(state.refresh).toHaveBeenCalledTimes(1);
  await expect.element(screen.getByText("Recovered note")).toBeVisible();
});

it("asks again when opened and whenever the bot answers or a task moves on", async () => {
  setup();
  await using screen = await render(<NtpoBotMemory environmentId={environmentId} refreshKey="a" />);
  expect(state.refresh).toHaveBeenCalledTimes(1);
  await screen.rerender(<NtpoBotMemory environmentId={environmentId} refreshKey="a" />);
  expect(state.refresh).toHaveBeenCalledTimes(1);
  await screen.rerender(<NtpoBotMemory environmentId={environmentId} refreshKey="b" />);
  expect(state.refresh).toHaveBeenCalledTimes(2);
});
const sourced = (index: number, text: string, extra: Record<string, unknown> = {}) => ({
  index,
  date: "2026-11-07",
  text,
  ...extra,
});

it("says where each note was asked for", async () => {
  setup({
    data: {
      revision: "r1",
      notes: [
        sourced(2, "Reply in Korean", {
          source: {
            kind: "shown",
            inputId: "i",
            channel: "slack",
            botId: "main",
            from: "Juni",
            at: "2026-11-07T10:00:00.000Z",
          },
        }),
        sourced(1, "Keep it short", { source: { kind: "elsewhere" } }),
        { index: 0, date: null, text: "Written by hand" },
      ],
      truncated: false,
    },
  });
  await using screen = await render(<NtpoBotMemory environmentId={environmentId} />);
  const rows = [...screen.container.querySelectorAll("li")].map((row) => row.textContent ?? "");
  expect(rows[0]).toMatch(/Slack, Juni, Nov [78]/);
  expect(rows[1]).toContain("Asked in another conversation");
  expect(rows[2]).not.toContain("Asked in");
});

it("dates a source against the real current instant, so a new local year adds no year", async () => {
  const at = "2026-12-31T19:30:00.000Z";
  setup({
    minute: "2026-12-31T20:00",
    data: {
      revision: "r1",
      notes: [
        sourced(0, "Reply in Korean", {
          source: {
            kind: "shown",
            inputId: "i",
            channel: "slack",
            botId: "main",
            from: "Juni",
            at,
          },
        }),
      ],
      truncated: false,
    },
  });
  await using screen = await render(<NtpoBotMemory environmentId={environmentId} />);
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(
    Date.parse(at),
  );
  await expect.element(screen.getByText(`Slack, Juni, ${day}`, { exact: true })).toBeVisible();
});

it("keeps replaced notes visible and read-only", async () => {
  setup({
    data: {
      revision: "r1",
      notes: [
        sourced(1, "Reply in English", { replaces: "Reply in Korean" }),
        sourced(0, "Reply in Korean", { replacedBy: 1 }),
      ],
      truncated: false,
    },
  });
  await using screen = await render(
    <NtpoBotMemory environmentId={environmentId} onDraft={() => true} />,
  );
  await expect.element(screen.getByText("Replaces: “Reply in Korean”")).toBeVisible();
  await expect.element(screen.getByText("Replaced by: “Reply in English”")).toBeVisible();
  expect(screen.getByRole("button", { name: "Ask to forget" }).all()).toHaveLength(1);
  expect(
    screen.getByRole("list", { name: "Replaced notes" }).element().querySelector("button"),
  ).toBeNull();
});
it("a correction that arrives while a change is open drops the change and moves the old note to replaced notes", async () => {
  setup({ data: { revision: "r1", notes: [sourced(0, "Reply in Korean")], truncated: false } });
  await using screen = await render(
    <NtpoBotMemory environmentId={environmentId} onDraft={() => true} refreshKey="a" />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Ask to change" }));
  await expect.element(screen.getByRole("textbox", { name: "New wording" })).toBeVisible();
  state.data = {
    revision: "r2",
    notes: [
      sourced(1, "Reply in English", { replaces: "Reply in Korean" }),
      sourced(0, "Reply in Korean", { replacedBy: 1 }),
    ],
    truncated: false,
  };
  await screen.rerender(
    <NtpoBotMemory environmentId={environmentId} onDraft={() => true} refreshKey="b" />,
  );
  expect(screen.getByRole("textbox", { name: "New wording" }).query()).toBeNull();
  await expect
    .element(
      screen
        .getByRole("list", { name: "Replaced notes" })
        .getByText("Reply in Korean", { exact: true }),
    )
    .toBeVisible();
  expect(screen.getByRole("button", { name: "Ask to forget" }).all()).toHaveLength(1);
});

it.each([
  { name: "with notes", notes: [sourced(0, "Reply in Korean")], body: "Reply in Korean" },
  {
    name: "with no complete note",
    notes: [],
    body: "No complete note fits in the newest 64 KB of memory.md.",
  },
])("explains a partial list $name", async ({ notes, body }) => {
  setup({ data: { revision: "r1", notes, truncated: true } });
  await using screen = await render(<NtpoBotMemory environmentId={environmentId} />);
  await expect
    .element(
      screen.getByText(
        "memory.md is larger than 64 KB, so this list shows only complete notes from its newest 64 KB. The rest of the file is unchanged.",
      ),
    )
    .toBeVisible();
  await expect.element(screen.getByText(body)).toBeVisible();
  expect(screen.getByText("No notes yet").query()).toBeNull();
});

it("says when every note has been replaced", async () => {
  setup({
    data: { revision: "r1", notes: [sourced(0, "Old rule", { replacedBy: 5 })], truncated: false },
  });
  await using screen = await render(<NtpoBotMemory environmentId={environmentId} />);
  await expect.element(screen.getByText("No current notes.")).toBeVisible();

  await expect.element(screen.getByText("Replaced by a later note")).toBeVisible();
});

it("refreshes external changes on reopen and reads again for each bot and environment", async () => {
  setup();
  const profile = decodeProfile({
    botId: "lab",
    role: "member",
    name: "Lab",
    avatar: null,
    purpose: "",
    defaultModelSelection: null,
    defaultProjectId: null,
    environmentId: "env",
    sessionThreadId: "lab-thread",
    createdAt: "2026-11-07T00:00:00.000Z",
    updatedAt: "2026-11-07T00:00:00.000Z",
  });
  const onDraft = vi.fn(() => true);
  const view = (env = environmentId, member: BotProfile | null = null) => (
    <NtpoBotMemberContext value={member}>
      <NtpoBotMemory environmentId={env} onDraft={onDraft} />
    </NtpoBotMemberContext>
  );
  await using screen = await render(view());
  expect(state.refresh).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "Ask to change" }).first());
  await userEvent.fill(
    screen.getByRole("textbox", { name: "New wording" }),
    "draft for first snapshot",
  );
  await screen.rerender(<div />);
  const published = {
    revision: "r2",
    notes: [{ ...newer, text: "external note" }],
    truncated: false,
  };
  state.refresh.mockImplementation(() => {
    state.data = published;
    for (const listener of state.listeners) listener();
  });
  await screen.rerender(view());
  await expect.element(screen.getByText("external note")).toBeVisible();
  expect(state.refresh).toHaveBeenCalledTimes(2);
  await screen.rerender(view(environmentId, profile));
  expect(state.refresh).toHaveBeenCalledTimes(3);
  await screen.rerender(view(EnvironmentId.make("other"), profile));
  expect(state.refresh).toHaveBeenCalledTimes(4);
  expect(state.requested).toHaveBeenCalledWith({ environmentId: "other", input: {} });
  expect(screen.getByRole("textbox", { name: "New wording" }).query()).toBeNull();
  expect(onDraft).not.toHaveBeenCalled();
});

it("cannot fill an earlier wording while the next answer's note snapshot is pending", async () => {
  setup();
  const onDraft = vi.fn(() => true);
  const view = (key: string) => (
    <NtpoBotMemory environmentId={environmentId} refreshKey={key} onDraft={onDraft} />
  );
  await using screen = await render(view("answer-1"));
  await userEvent.click(screen.getByRole("button", { name: "Ask to change" }).first());
  await userEvent.fill(
    screen.getByRole("textbox", { name: "New wording" }),
    "Belongs to the first note",
  );
  state.pending = true;
  await screen.rerender(view("answer-2"));
  await expect.element(screen.getByRole("button", { name: "Fill message" })).toBeDisabled();
  state.pending = false;
  state.data = {
    revision: "answer-2",
    notes: [{ ...newer, text: "New instructions" }],
    truncated: false,
  };
  await screen.rerender(view("answer-2"));
  await expect.element(screen.getByText("New instructions")).toBeVisible();
  expect(screen.getByRole("button", { name: "Fill message" }).query()).toBeNull();
  expect(onDraft).not.toHaveBeenCalled();
});
