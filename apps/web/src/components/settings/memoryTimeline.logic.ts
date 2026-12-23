import { PROVIDER_DISPLAY_NAMES, ProviderDriverKind, type MemoryItem } from "@ntpo/contracts";

export type ActiveMemory = Extract<MemoryItem, { status: "active" }>;

const DAY_MS = 86_400_000;

/** When a row belongs in the records; null for a memory on hold, which has no time. */
export function memoryRecordTime(item: MemoryItem): string | null {
  if (item.status === "active") return item.revision.createdAtUtc;
  return item.status === "forgotten" ? item.tombstone.deletedAtUtc : null;
}

function localDay(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** "Today", "Yesterday", or the date, with the year when it is not this one. */
export function memoryDayLabel(
  iso: string,
  locale: string,
  words: { readonly today: string; readonly yesterday: string },
  now = Date.now(),
): string {
  const time = Date.parse(iso);
  if (localDay(time) === localDay(now)) return words.today;
  if (localDay(time) === localDay(now - DAY_MS)) return words.yesterday;
  const sameYear = new Date(time).getFullYear() === new Date(now).getFullYear();
  return new Date(time).toLocaleDateString(locale, {
    ...(sameYear ? {} : { year: "numeric" as const }),
    month: "long",
    day: "numeric",
  });
}

/** Neighbouring rows of one local day; the memories on hold come first under a null day. */
export function groupMemoryDays(items: ReadonlyArray<MemoryItem>) {
  const groups: { readonly at: string | null; readonly items: MemoryItem[] }[] = [];
  for (const item of items) {
    const at = memoryRecordTime(item);
    const last = groups.at(-1);
    const same =
      last !== undefined &&
      (at === null || last.at === null
        ? at === last.at
        : localDay(Date.parse(at)) === localDay(Date.parse(last.at)));
    if (same) last.items.push(item);
    else groups.push({ at, items: [item] });
  }
  return groups;
}

export type MemorySource =
  | { readonly kind: "person" }
  | { readonly kind: "agent" }
  | { readonly kind: "conversation" }
  | { readonly kind: "summary" | "import"; readonly provider: string };

const IMPORT_NAMES = new Map([
  ["codex", "Codex"],
  ["claude", "Claude"],
  ["omo", "OMO"],
  ["aside", "Aside"],
]);

export function memorySource(item: ActiveMemory): MemorySource {
  const { importSource, provider, sourceThread } = item.revision.provenance;
  if (importSource)
    return {
      kind: "import",
      provider: IMPORT_NAMES.get(importSource.format) ?? importSource.format,
    };
  if (sourceThread && provider)
    return {
      kind: "summary",
      provider: PROVIDER_DISPLAY_NAMES[ProviderDriverKind.make(provider)] ?? provider,
    };
  const origins = new Set(item.payload.evidence.map((evidence) => evidence.origin));
  if (origins.has("user")) return { kind: "person" };
  if (origins.has("import")) return { kind: "import", provider: "" };
  return origins.has("thread") ? { kind: "conversation" } : { kind: "agent" };
}

/** The first line names a memory; the rest shows once it is opened. */
export function splitMemoryText(text: string) {
  const trimmed = text.trim();
  const end = trimmed.indexOf("\n");
  return end === -1
    ? { title: trimmed, rest: "" }
    : { title: trimmed.slice(0, end).trimEnd(), rest: trimmed.slice(end + 1).trim() };
}
