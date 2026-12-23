import {
  defaultInstanceIdForDriver,
  HandoffError,
  PROVIDER_DISPLAY_NAMES,
  type ProviderDriverKind,
  type ServerProvider,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

function humanizeSlug(slug: string): string {
  return slug
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function resolveProviderInstanceDisplayName(
  snapshot: Pick<ServerProvider, "instanceId" | "driver" | "displayName">,
): string {
  const trimmedSnapshotName = snapshot.displayName?.trim();
  const kindLabel = PROVIDER_DISPLAY_NAMES[snapshot.driver] ?? humanizeSlug(snapshot.driver);
  return trimmedSnapshotName && trimmedSnapshotName !== kindLabel
    ? trimmedSnapshotName
    : snapshot.instanceId !== defaultInstanceIdForDriver(snapshot.driver)
      ? humanizeSlug(snapshot.instanceId) || trimmedSnapshotName || kindLabel
      : trimmedSnapshotName || kindLabel;
}

export function providerInstanceInitials(label: string): string {
  // Punctuation separates words so "Codex (hub)" reads CH, not C(. An apostrophe
  // inside a word stays ("Theo's Codex" is TC); a quoting one does not
  // ("Codex 'hub'" is CH). A single camel-case word splits at its humps, so
  // "ClaudeProx" is CP, but "ClaudeProx Work" keeps its own words and is CW.
  const toWords = (text: string) =>
    text
      .split(/\s+/u)
      .map((word) => word.replace(/^['’]+|['’]+$/gu, ""))
      .filter(Boolean);
  let words = toWords(label.replace(/[^\P{P}'’]+/gu, " "));
  if (words.length === 1) words = toWords((words[0] ?? "").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2"));
  if (words.length === 0) return "";
  if (words.length === 1) return Array.from(words[0]!).slice(0, 2).join("").toUpperCase();
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toUpperCase() ?? "")
    .join("");
}

export function normalizeProviderAccentColor(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return /^#[0-9a-fA-F]{6}$/u.test(trimmed) ? trimmed : undefined;
}

export function providerAccentForegroundColor(accentColor: string) {
  const linearChannel = (offset: number) => {
    const value = Number.parseInt(accentColor.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * linearChannel(1) + 0.7152 * linearChannel(3) + 0.0722 * linearChannel(5);
  const blackContrast = (luminance + 0.05) / 0.05;
  const whiteContrast = 1.05 / (luminance + 0.05);
  return blackContrast >= whiteContrast ? "#000000" : "#ffffff";
}

export function shouldShowInstanceBadge(
  entry: {
    readonly driverKind: ProviderDriverKind;
    readonly accentColor?: string | undefined;
    readonly enabled: boolean;
  },
  entries: Iterable<{
    readonly driverKind: ProviderDriverKind;
    readonly enabled: boolean;
  }>,
): boolean {
  if (normalizeProviderAccentColor(entry.accentColor)) return true;
  let sharedProviderCount = 0;
  for (const candidate of entries) {
    if (candidate.driverKind !== entry.driverKind) continue;
    // Historical threads still need to distinguish accounts that are all disabled.
    if (entry.enabled && !candidate.enabled) continue;
    if (++sharedProviderCount > 1) return true;
  }
  return false;
}

const isHandoffError = Schema.is(HandoffError);

/**
 * When a pending handoff expires, in the reader's own time to the minute. Near a change of the
 * zone's UTC offset (any size: clocks fall back 30 minutes on Lord Howe, two hours at Troll) the
 * same wall time can mean two instants, so the label then names the zone. An expiry is always
 * ahead of its request, and current tz data changes no offset by more than two hours, so three
 * hours either side catch every repeated time. Locale and zone default to the reader's; tests pin
 * them.
 */
export function handoffExpiryLabel(
  expiresAt: DateTime.Utc,
  options: { readonly locale?: string; readonly timeZone?: string } = {},
): string {
  const at = DateTime.toEpochMillis(expiresAt);
  const zone = options.timeZone === undefined ? {} : { timeZone: options.timeZone };
  const offsets = new Intl.DateTimeFormat("en-US", { ...zone, timeZoneName: "longOffset" });
  const offset = (ms: number) =>
    offsets.formatToParts(ms).find((part) => part.type === "timeZoneName")?.value;
  const changes = [at - 3 * 3_600_000, at + 3 * 3_600_000].some((ms) => offset(ms) !== offset(at));
  const clock = new Intl.DateTimeFormat(options.locale, {
    hour: "numeric",
    minute: "2-digit",
    ...zone,
    ...(changes ? { timeZoneName: "short" } : {}),
  });
  return `Expires ${clock.format(at)}`;
}

/**
 * What a person is told when their answer to a handoff fails. An approved provider change that
 * failed, or may have landed, says which, so nobody approves a half-applied change again; a
 * conflict the server explained, such as another thread holding an app, says what is in the way.
 */
export function handoffRespondErrorMessage(error: unknown): string {
  return isHandoffError(error) &&
    (error.outcome !== undefined || (error.reason === "conflict" && error.detail !== undefined))
    ? error.message
    : "Could not update this handoff. It may already be resolved or expired.";
}
