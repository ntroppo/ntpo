import { describe, expect, it } from "@effect/vitest";
import {
  BotId,
  ChannelGatewayError,
  EnvironmentAuthorizationError,
  ntpoBotChangeNoteMessage,
  ntpoBotForgetNoteMessage,
} from "@ntpo/contracts";
import {
  botNotesFailure,
  changeNoteDraft,
  forgetNoteDraft,
  NTPO_BOT_NOTES_TRUNCATED_COPY,
  ntpoBotNotesHeldBack,
  ntpoBotNoteSourceLabel,
  ntpoBotNotesRefreshKey,
  ntpoBotNotesView,
  noteDateLabel,
} from "./botNotes.ts";

const note = { index: 0, date: "2026-11-07", text: 'Reply in "Korean" (always)  ' };

describe("note drafts", () => {
  it("forget quotes the note exactly as the contract builds it", () => {
    expect(forgetNoteDraft(note)).toBe(ntpoBotForgetNoteMessage(note.text));
  });

  it("change quotes the original note untouched and trims only the new wording", () => {
    expect(changeNoteDraft(note, "  Reply in English  ")).toBe(
      ntpoBotChangeNoteMessage(note.text, "Reply in English"),
    );
  });

  it("change has nothing to send for blank or unchanged wording", () => {
    expect(changeNoteDraft(note, "   ")).toBeNull();
    expect(changeNoteDraft(note, note.text.trim())).toBeNull();
  });

  it("an undated note says so", () => {
    expect(noteDateLabel({ date: null })).toBe("Undated");
    expect(noteDateLabel({ date: "2026-11-07" })).toBe("2026-11-07");
  });
});

describe("noteDateLabel", () => {
  const asked = {
    date: "2026-11-07",
    source: {
      kind: "shown" as const,
      inputId: "in-1",
      channel: "ntpo" as const,
      botId: BotId.make("main"),
      from: "Juni",
      at: "2026-11-07T17:10:00.000Z",
    },
  };

  it("dates a note by when it was asked, in the viewer's time zone, across UTC midnight", () => {
    expect(noteDateLabel(asked, "Asia/Seoul")).toBe("2026-11-08");
    expect(noteDateLabel(asked, "UTC")).toBe("2026-11-07");
    expect(
      noteDateLabel(
        {
          ...asked,
          date: "2026-11-08",
          source: { ...asked.source, at: "2026-11-08T03:00:00.000Z" },
        },
        "America/Los_Angeles",
      ),
    ).toBe("2026-11-07");
  });

  it("matches the source label's day for the same note and time zone", () => {
    const now = Date.parse("2026-11-08T00:00:00.000Z");
    expect(ntpoBotNoteSourceLabel(asked.source, { now, timeZone: "Asia/Seoul" })).toContain(
      "Nov 8",
    );
    expect(noteDateLabel(asked, "Asia/Seoul")).toBe("2026-11-08");
  });

  it("keeps the line's own date without a request time, and says Undated without either", () => {
    expect(noteDateLabel({ date: "2026-11-07", source: { kind: "elsewhere" } }, "Asia/Seoul")).toBe(
      "2026-11-07",
    );
    expect(noteDateLabel({ date: "2025-03-04" }, "Asia/Seoul")).toBe("2025-03-04");
    expect(noteDateLabel({ date: null, source: { kind: "elsewhere" } }, "UTC")).toBe("Undated");
  });

  it("falls back to the line's date, then Undated, when the request time does not parse", () => {
    const garbled = { ...asked.source, at: "not a time" };
    expect(noteDateLabel({ date: "2026-11-07", source: garbled }, "Asia/Seoul")).toBe("2026-11-07");
    expect(noteDateLabel({ date: null, source: garbled }, "Asia/Seoul")).toBe("Undated");
  });
});

describe("botNotesFailure", () => {
  it("a missing memory:read grant cannot be retried", () => {
    expect(
      botNotesFailure(
        new EnvironmentAuthorizationError({
          message: "no",
          requiredScope: "memory:read",
        }),
        "Ntpoy",
      ),
    ).toEqual({ message: "This device can't read Ntpoy's notes.", retry: false });
  });

  it("a server that is not NTPO Bot's home points there", () => {
    expect(botNotesFailure(new ChannelGatewayError({ reason: "not_home" }), "Ntpoy")).toEqual({
      message: "Ntpoy's notes are on its home computer.",
      retry: false,
    });
  });

  it("anything else can be retried", () => {
    expect(botNotesFailure(new Error("socket closed"), "Ntpoy")).toEqual({
      message: "Couldn't load Ntpoy's notes.",
      retry: true,
    });
  });
});

describe("ntpoBotNotesRefreshKey", () => {
  const user = { kind: "user", id: "u1", text: "Please forget this note" } as const;
  const bot = { kind: "bot", id: "b1", text: "On it." } as const;
  const card = (revision: number) =>
    ({ kind: "task", id: "t1", card: { key: "task-1", revision } }) as const;

  it("a new bot answer changes the key and a new user message does not", () => {
    const before = ntpoBotNotesRefreshKey([user]);
    expect(ntpoBotNotesRefreshKey([user, { ...user, id: "u2" }])).toBe(before);
    expect(ntpoBotNotesRefreshKey([user, bot])).not.toBe(before);
  });

  it("the same answer growing changes the key", () => {
    expect(ntpoBotNotesRefreshKey([bot])).not.toBe(
      ntpoBotNotesRefreshKey([{ ...bot, text: "On it. Done." }]),
    );
  });

  it("a task card's new revision changes the key and the same revision does not", () => {
    const running = ntpoBotNotesRefreshKey([user, bot, card(1)]);
    expect(ntpoBotNotesRefreshKey([user, bot, card(1)])).toBe(running);
    expect(ntpoBotNotesRefreshKey([user, bot, card(2)])).not.toBe(running);
  });
});
describe("ntpoBotNoteSourceLabel", () => {
  const shown = (
    channel: "ntpo" | "slack" | "imessage" | "mcp",
    at = "2026-11-07T10:00:00.000Z",
    from = "Juni",
  ) => ({
    kind: "shown" as const,
    inputId: "in-1",
    channel,
    botId: BotId.make("main"),
    from,
    at,
  });
  const now = Date.parse("2026-11-07T12:00:00.000Z");

  it("names the channel, the person and the day", () => {
    expect(ntpoBotNoteSourceLabel(shown("slack"), { now, timeZone: "UTC" })).toBe(
      "Slack, Juni, Nov 7",
    );
    expect(ntpoBotNoteSourceLabel(shown("ntpo"), { now, timeZone: "UTC" })).toBe(
      "ntpo, Juni, Nov 7",
    );
    expect(ntpoBotNoteSourceLabel(shown("imessage"), { now, timeZone: "UTC" })).toBe(
      "iMessage, Juni, Nov 7",
    );
    expect(ntpoBotNoteSourceLabel(shown("mcp"), { now, timeZone: "UTC" })).toBe(
      "an agent, Juni, Nov 7",
    );
    expect(ntpoBotNoteSourceLabel(shown("slack", undefined, "  "), { now, timeZone: "UTC" })).toBe(
      "Slack, Nov 7",
    );
  });

  it("says another conversation when the details are not this viewer's, and nothing for a hand-written line", () => {
    expect(ntpoBotNoteSourceLabel({ kind: "elsewhere" }, { now })).toBe(
      "Asked in another conversation",
    );
    expect(ntpoBotNoteSourceLabel(undefined, { now })).toBeNull();
  });

  it("reads the day in the viewer's time zone", () => {
    const late = shown("slack", "2026-11-07T23:30:00.000Z");
    expect(ntpoBotNoteSourceLabel(late, { now, timeZone: "UTC" })).toBe("Slack, Juni, Nov 7");
    expect(ntpoBotNoteSourceLabel(late, { now, timeZone: "Asia/Seoul" })).toBe(
      "Slack, Juni, Nov 8",
    );
  });

  it("adds the year only when it is not this year in that time zone", () => {
    const newYear = Date.parse("2026-01-01T03:00:00.000Z");
    const eve = shown("slack", "2025-12-31T20:00:00.000Z");
    expect(ntpoBotNoteSourceLabel(eve, { now: newYear, timeZone: "UTC" })).toBe(
      "Slack, Juni, Dec 31, 2025",
    );
    expect(ntpoBotNoteSourceLabel(eve, { now: newYear, timeZone: "Asia/Seoul" })).toBe(
      "Slack, Juni, Jan 1",
    );
  });
});

describe("ntpoBotNotesView", () => {
  const a = { index: 0, date: "2026-11-05", text: "Reply in Korean", replacedBy: 1 };
  const b = { index: 1, date: "2026-11-07", text: "Reply in English", replaces: "Reply in Korean" };
  const c = { index: 2, date: null, text: "Keep it short" };

  it("splits current notes from replaced ones and finds what replaced each", () => {
    const view = ntpoBotNotesView({ notes: [c, b, a], truncated: false });
    expect(view.current).toEqual([c, b]);
    expect(view.replaced).toEqual([a]);
    expect(view.replacingText(a)).toBe("Reply in English");
    expect(view.replacingText({ ...a, replacedBy: 9 })).toBeNull();
    expect(view.empty).toBeNull();
  });

  it("tells an empty file from an all-replaced list from a window with no complete note", () => {
    expect(ntpoBotNotesView({ notes: [], truncated: false }).empty).toBe("none");
    expect(ntpoBotNotesView({ notes: [a], truncated: false }).empty).toBe("no_current");
    expect(ntpoBotNotesView({ notes: [], truncated: true }).empty).toBe("none_in_window");
  });

  it("explains a partial list without claiming what the bot reads", () => {
    expect(NTPO_BOT_NOTES_TRUNCATED_COPY).toBe(
      "memory.md is larger than 64 KB, so this list shows only complete notes from its newest 64 KB. The rest of the file is unchanged.",
    );
  });
});

describe("ntpoBotNotesHeldBack", () => {
  const note = (index: number, text: string, more: { replacedBy?: number } = {}) => ({
    index,
    date: null,
    text,
    ...more,
  });

  it("holds back current notes whose words another current note shares, spacing collapsed", () => {
    const notes = [
      note(3, "Use pnpm"),
      note(2, "Use vp"),
      note(1, " Use  pnpm"),
      note(0, "Use pnpm", { replacedBy: 2 }),
    ];
    expect([...ntpoBotNotesHeldBack({ notes, truncated: false })]).toEqual([
      [3, "alike"],
      [1, "alike"],
    ]);
  });

  it("a note whose same words were replaced is the one current note to ask about", () => {
    const notes = [note(1, "Use pnpm"), note(0, "Use pnpm", { replacedBy: 1 })];
    expect(ntpoBotNotesHeldBack({ notes, truncated: false }).size).toBe(0);
  });

  it("holds back every current note of a list cut to the newest part of the file", () => {
    const notes = [note(2, "Use vp"), note(1, "Use pnpm"), note(0, "Use  pnpm", { replacedBy: 2 })];
    expect([...ntpoBotNotesHeldBack({ notes, truncated: true })]).toEqual([
      [2, "truncated"],
      [1, "truncated"],
    ]);
    const alike = [note(1, "Use pnpm"), note(0, "Use pnpm")];
    expect([...ntpoBotNotesHeldBack({ notes: alike, truncated: true }).values()]).toEqual([
      "alike",
      "alike",
    ]);
  });
});
