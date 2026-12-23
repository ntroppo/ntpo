import {
  type ChannelBotNote,
  type ChannelBotNoteScope,
  type ChannelBotNoteSource,
  type ChannelKind,
  ntpoBotChangeNoteMessage,
  ntpoBotForgetNoteMessage,
} from "@ntpo/contracts";

export const NTPO_BOT_NOTES_COPY =
  "ntpo bot uses notes from its next conversation session. Notes are shared with Slack and iMessage.";
export const NTPO_BOT_NOTES_SHARED_COPY =
  "Every bot on this computer shares these notes with ntpo bot.";

export const forgetNoteDraft = (note: ChannelBotNote, scope?: ChannelBotNoteScope) =>
  ntpoBotForgetNoteMessage(note.text, scope);

export function changeNoteDraft(
  note: ChannelBotNote,
  newText: string,
  scope?: ChannelBotNoteScope,
): string | null {
  const wording = newText.trim();
  return wording === "" || wording === note.text.trim()
    ? null
    : ntpoBotChangeNoteMessage(note.text, wording, scope);
}

export type NtpoBotNoteHeldBack = "alike" | "truncated";

const noteWords = (text: string) => text.replace(/\s+/gu, " ").trim();

export function ntpoBotNotesHeldBack(result: {
  readonly notes: ReadonlyArray<ChannelBotNote>;
  readonly truncated: boolean;
}): ReadonlyMap<number, NtpoBotNoteHeldBack> {
  const current = result.notes.filter((note) => note.replacedBy === undefined);
  const count = new Map<string, number>();
  for (const note of current) {
    const words = noteWords(note.text);
    count.set(words, (count.get(words) ?? 0) + 1);
  }
  const held = new Map<number, NtpoBotNoteHeldBack>();
  for (const note of current) {
    if ((count.get(noteWords(note.text)) ?? 0) > 1) held.set(note.index, "alike");
    else if (result.truncated) held.set(note.index, "truncated");
  }
  return held;
}

export const ntpoBotNoteHeldBackCopy = (
  reason: NtpoBotNoteHeldBack,
  text: string,
  botName = "ntpo bot",
) =>
  reason === "alike"
    ? `More than one note reads “${text}”, so ${botName} can't tell which one you mean.`
    : `This list shows only the newest part of memory.md, so another note may also read “${text}” and ${botName} can't tell which one you mean.`;

const localDay = (epochMs: number, timeZone: string | undefined) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).formatToParts(epochMs);
  const part = (type: "year" | "month" | "day") =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};

export function noteDateLabel(
  note: { readonly date: string | null; readonly source?: ChannelBotNoteSource | undefined },
  timeZone?: string,
): string {
  if (note.source?.kind === "shown") {
    const at = Date.parse(note.source.at);
    if (Number.isFinite(at)) return localDay(at, timeZone);
  }
  return note.date ?? "Undated";
}

const tagOf = (error: unknown) =>
  typeof error === "object" && error !== null && "_tag" in error ? error._tag : undefined;

export function botNotesFailure(
  error: unknown,
  botName = "ntpo bot",
): { message: string; retry: boolean } {
  if (tagOf(error) === "EnvironmentAuthorizationError")
    return { message: `This device can't read ${botName}'s notes.`, retry: false };
  if (
    tagOf(error) === "ChannelGatewayError" &&
    typeof error === "object" &&
    error !== null &&
    "reason" in error &&
    error.reason === "not_home"
  )
    return { message: `${botName}'s notes are on its home computer.`, retry: false };
  return { message: `Couldn't load ${botName}'s notes.`, retry: true };
}

interface NotesRefreshRow {
  readonly kind: string;
  readonly id: string;
  readonly text?: string;
  readonly card?: { readonly key: string; readonly revision: number };
}

export function ntpoBotNotesRefreshKey(rows: ReadonlyArray<NotesRefreshRow>): string {
  let answer = "";
  const tasks: string[] = [];
  for (const row of rows) {
    if (row.kind === "bot") answer = `${row.id}:${row.text?.length ?? 0}`;
    else if (row.kind === "task" && row.card) tasks.push(`${row.card.key}:${row.card.revision}`);
  }
  return [answer, ...tasks].join("|");
}

export const NTPO_BOT_NOTES_TRUNCATED_COPY =
  "memory.md is larger than 64 KB, so this list shows only complete notes from its newest 64 KB. The rest of the file is unchanged.";

const CHANNEL_LABELS = {
  ntpo: "ntpo",
  slack: "Slack",
  imessage: "iMessage",
  mcp: "an agent",
} as const satisfies Record<ChannelKind, string>;

const yearIn = (epochMs: number, timeZone: string | undefined) =>
  new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone }).format(epochMs);

export function ntpoBotNoteSourceLabel(
  source: ChannelBotNoteSource | undefined,
  options: { readonly now: number; readonly timeZone?: string },
): string | null {
  if (source === undefined) return null;
  if (source.kind === "elsewhere") return "Asked in another conversation";
  const at = Date.parse(source.at);
  const { timeZone } = options;
  const day = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(yearIn(at, timeZone) === yearIn(options.now, timeZone) ? {} : { year: "numeric" }),
    timeZone,
  }).format(at);
  return [CHANNEL_LABELS[source.channel], source.from.trim(), day].filter(Boolean).join(", ");
}

export function ntpoBotNotesView(result: {
  readonly notes: ReadonlyArray<ChannelBotNote>;
  readonly truncated: boolean;
}) {
  const current = result.notes.filter((note) => note.replacedBy === undefined);
  const replaced = result.notes.filter((note) => note.replacedBy !== undefined);
  const byIndex = new Map(result.notes.map((note) => [note.index, note.text]));
  const empty: "none" | "no_current" | "none_in_window" | null =
    result.notes.length === 0
      ? result.truncated
        ? "none_in_window"
        : "none"
      : current.length === 0
        ? "no_current"
        : null;
  return {
    current,
    replaced,
    empty,
    replacingText: (note: ChannelBotNote) =>
      note.replacedBy === undefined ? null : (byIndex.get(note.replacedBy) ?? null),
  };
}
