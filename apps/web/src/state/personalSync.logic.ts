import {
  PersonalAlias,
  PersonalPreferences,
  type PersonalSnapshot,
  type PersonalSyncInput,
} from "@ntpo/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  desktopLocalBackendId,
  isLearned,
  type PreparedConnection,
  type EnvironmentPresentation,
} from "@ntpo/client-runtime/connection";

export const isPersonalAlias = Schema.is(PersonalAlias);
const decodeSettings = Schema.decodeUnknownSync(PersonalPreferences);
export function selectPersonalData(settings: unknown, aliases: readonly string[]) {
  return {
    settings: decodeSettings(settings),
    aliases: [...new Set(aliases.filter(isPersonalAlias))],
  };
}
export type PersonalData = ReturnType<typeof selectPersonalData>;

// Never send a document if the connection can silently fail over to an SSH, relay, or proxy route.
export function personalAddress(entry: EnvironmentPresentation["entry"]) {
  if (
    !entry.enabled ||
    desktopLocalBackendId(entry.target) !== null ||
    entry.target._tag !== "BearerConnectionTarget" ||
    entry.alternateRoutes?.some(
      (route) =>
        route.target._tag !== "BearerConnectionTarget" ||
        !isLearned(route) ||
        route.target.environmentId !== entry.target.environmentId,
    )
  )
    return null;
  const profile = Option.getOrNull(entry.profile);
  if (
    profile?._tag !== "BearerConnectionProfile" ||
    profile.authorization ||
    profile.learned ||
    profile.environmentId !== entry.target.environmentId ||
    profile.connectionId !== entry.target.connectionId
  )
    return null;
  const http = URL.parse(profile.httpBaseUrl);
  const ws = URL.parse(profile.wsBaseUrl);
  if (
    !http ||
    !ws ||
    http.protocol !== "https:" ||
    ws.protocol !== "wss:" ||
    http.host !== ws.host ||
    http.username ||
    http.password ||
    ws.username ||
    ws.password
  )
    return null;
  if (http.search || http.hash || ws.search || ws.hash) return null;
  return JSON.stringify([http.href, ws.href, entry.target.connectionId]);
}

// Inspect the actual socket too. Learned endpoints never qualify as the active route.
export function activeAddress(
  entry: EnvironmentPresentation["entry"],
  active: PreparedConnection | null,
) {
  const pin = personalAddress(entry);
  if (
    !pin ||
    !active ||
    active.target._tag !== "BearerConnectionTarget" ||
    entry.target._tag !== "BearerConnectionTarget" ||
    active.environmentId !== entry.target.environmentId ||
    active.target.connectionId !== entry.target.connectionId
  )
    return null;
  const base = URL.parse(active.httpBaseUrl);
  const socket = URL.parse(active.socketUrl);
  const profile = Option.getOrNull(entry.profile);
  if (
    profile?._tag !== "BearerConnectionProfile" ||
    !base ||
    !socket ||
    base.href !== URL.parse(profile.httpBaseUrl)?.href ||
    socket.origin !== URL.parse(profile.wsBaseUrl)?.origin
  )
    return null;
  return pin;
}
export function changedPreferences(
  before: PersonalPreferences,
  after: PersonalPreferences,
): PersonalPreferences {
  return Object.fromEntries(
    Object.entries(after).filter(
      ([key, value]) => before[key as keyof PersonalPreferences] !== value,
    ),
  );
}

export function planExchange(
  base: PersonalSnapshot | null,
  local: PersonalData,
  remote: PersonalSnapshot,
) {
  if (base && (base.group !== remote.group || base.revision > remote.revision))
    throw new Error("Personal group changed");
  // On first join preserve both SSH selections and use the hub's preferences. Afterwards send
  // only local changes, so an offline laptop cannot resurrect aliases removed elsewhere.
  const previous = new Set(base?.aliases);
  const mine = new Set(local.aliases);
  const theirs = new Set(remote.aliases);
  const add = local.aliases.filter((a) => !previous.has(a) && !theirs.has(a));
  const remove = remote.aliases.filter((a) => previous.has(a) && !mine.has(a));
  const localPatch = base ? changedPreferences(base.settings, local.settings) : {};
  const settings = changedPreferences(remote.settings, localPatch);
  if (!add.length && !remove.length && !Object.keys(settings).length) return null;
  return {
    action: "exchange",
    group: remote.group,
    revision: remote.revision,
    settings,
    add,
    remove,
  } satisfies PersonalSyncInput;
}

// A keystroke or alias registration made while an RPC is outstanding wins over its reply.
export function applySnapshot(sent: PersonalData, now: PersonalData, remote: PersonalSnapshot) {
  const mine = new Set(now.aliases);
  const received = new Set(remote.aliases);
  const changed = changedPreferences(sent.settings, now.settings);
  const aliases = now.aliases.filter(
    (a) => !isPersonalAlias(a) || received.has(a) || !sent.aliases.includes(a),
  );
  for (const alias of remote.aliases)
    if (!mine.has(alias) && !sent.aliases.includes(alias)) aliases.push(alias);
  return {
    aliases,
    settings: changedPreferences(now.settings, { ...remote.settings, ...changed }),
  };
}
