import { runAtomCommand } from "@ntpo/client-runtime/state/runtime";
import {
  EnvironmentId,
  PersonalSnapshot,
  type PersonalSyncInput,
  type PersonalSyncResult,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { isElectron } from "~/env";
import {
  getLocalStorageItem,
  setLocalStorageItem,
  removeLocalStorageItem,
  writeLocalStorageValue,
} from "~/hooks/useLocalStorage";
import {
  ensureClientSettingsHydrated,
  getClientSettings,
  isClientSettingsHydrated,
  persistClientSettingsPatch,
  splitPatch,
} from "~/hooks/useSettings";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readPrimaryEnvironmentId, readEnvironment } from "./environments";
import {
  activeAddress,
  selectPersonalData,
  applySnapshot,
  planExchange,
} from "./personalSync.logic";
import { registeredAliasesKey, aliasesSchema } from "./registeredSshHosts";
import { serverEnvironment } from "./server";

import { readPreparedConnection } from "./session";
const key = "ntpo:personal-sync:v1";
const Link = Schema.Struct({
  local: EnvironmentId,
  target: EnvironmentId,
  address: Schema.String,
  base: Schema.NullOr(PersonalSnapshot),
});
type Link = typeof Link.Type;
type Action =
  | { action: "start" }
  | { action: "request"; target: EnvironmentId }
  | { action: "refresh" }
  | { action: "disconnect" }
  | { action: "approve" | "remove"; id: string; group: string };
export type PersonalStatus = {
  target: EnvironmentId | null;
  result: PersonalSyncResult;
  busy: boolean;
};
let status: PersonalStatus = { target: null, result: { state: "off" }, busy: false };
const subscribers = new Set<() => void>();
export function subscribePersonalSync(callback: () => void) {
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
  };
}
export const readPersonalSync = () => status;
function publish(next: PersonalStatus) {
  status = next;
  for (const subscriber of subscribers) subscriber();
}
function address(local: EnvironmentId, target: EnvironmentId) {
  const here = readEnvironment(local);
  const there = readEnvironment(target);
  if (
    local !== readPrimaryEnvironmentId() ||
    here?.entry.target._tag !== "PrimaryConnectionTarget" ||
    here.connection.phase !== "connected" ||
    there?.connection.phase !== "connected"
  )
    return null;
  if (readPreparedConnection(local)?.target._tag !== "PrimaryConnectionTarget") return null;
  return target === local ? "local" : activeAddress(there.entry, readPreparedConnection(target));
}
function check(link: Link) {
  if (address(link.local, link.target) !== link.address)
    throw new Error("Device route unavailable");
}
async function call(link: Link, input: PersonalSyncInput) {
  check(link);
  const reply = await runAtomCommand(
    appAtomRegistry,
    serverEnvironment.personalSync,
    { environmentId: link.target, input },
    { reportFailure: false },
  );
  check(link);
  if (reply._tag !== "Success") throw new Error("Could not reach personal device");
  return reply.value;
}
const aliases = () => getLocalStorageItem(registeredAliasesKey, aliasesSchema) ?? [];
function capture(local: EnvironmentId) {
  const settings = appAtomRegistry.get(serverEnvironment.settingsValueAtom(local));
  if (!settings || !isClientSettingsHydrated()) throw new Error("Device preferences not ready");
  return selectPersonalData({ ...getClientSettings(), ...settings }, aliases());
}
async function pull(link: Link, sent: ReturnType<typeof capture>, snapshot: PersonalSnapshot) {
  check(link);
  const current = aliases();
  const patch = applySnapshot(sent, { ...capture(link.local), aliases: [...current] }, snapshot);
  if (JSON.stringify(patch.aliases) !== JSON.stringify(current)) {
    writeLocalStorageValue(registeredAliasesKey, patch.aliases, [], aliasesSchema);
    if (JSON.stringify(aliases()) !== JSON.stringify(patch.aliases))
      throw new Error("Device preferences not saved");
  }
  const { serverPatch, clientPatch } = splitPatch(patch.settings);
  const writes: Promise<unknown>[] = [];
  if (Object.keys(clientPatch).length) writes.push(persistClientSettingsPatch(clientPatch));
  if (Object.keys(serverPatch).length)
    writes.push(
      runAtomCommand(
        appAtomRegistry,
        serverEnvironment.updateSettings,
        { environmentId: link.local, input: { patch: serverPatch } },
        { reportFailure: false },
      ).then((reply) => {
        if (reply._tag !== "Success") throw new Error("Device settings not saved");
      }),
    );
  await Promise.all(writes);
  if (link.base?.revision !== snapshot.revision)
    setLocalStorageItem(key, { ...link, base: snapshot }, Link);
}

async function synchronize(action: Action): Promise<PersonalSyncResult> {
  let link = getLocalStorageItem(key, Link);
  if (action.action === "disconnect" && link) {
    if (link.target !== link.local) {
      removeLocalStorageItem(key);
      return call(link, { action: "leave" }).catch(() => ({ state: "unavailable" as const }));
    }
    if (!link.base) throw new Error("Group unavailable");
    const result = await call(link, { action: "stop", group: link.base.group });
    if (result.state === "off" || result.state === "unlinked") removeLocalStorageItem(key);
    return result;
  }
  if (action.action === "start" || action.action === "request") {
    if (link) throw new Error("Already paired");
    const local = readPrimaryEnvironmentId();
    if (!local) throw new Error("Primary unavailable");
    const target = action.action === "start" ? local : action.target;
    const route = address(local, target);
    if (!route || (action.action === "request" && local === target))
      throw new Error("Not a personal device");
    link = { local, target, address: route, base: null };
  } else if (!link) return { state: "off" };
  check(link);
  await ensureClientSettingsHydrated();
  check(link);
  const sent = capture(link.local);
  let result: PersonalSyncResult;
  if (action.action === "start") {
    result = await call(link, { action: "start", ...sent });
  } else if (action.action === "request") {
    const label = (readEnvironment(link.local)?.label || "Desktop")
      .replace(/[^\p{L}\p{N}_. ()-]/gu, "-")
      .slice(0, 64);
    result = await call(link, { action: "request", label });
    if (result.state === "pending") setLocalStorageItem(key, link, Link);
  } else if (action.action === "remove" || action.action === "approve") {
    if (link.target !== link.local || link.base?.group !== action.group)
      throw new Error("No active group");
    result = await call(link, action);
  } else result = await call(link, { action: "status" });
  if (result.state === "unlinked" || result.state === "off") {
    removeLocalStorageItem(key);
    return result;
  }
  if (result.state !== "linked") return result;
  if (!link.base) setLocalStorageItem(key, link, Link);
  const delta = planExchange(link.base, sent, result.snapshot);
  if (delta) {
    result = await call(link, delta);
    if (result.state !== "linked" || !result.applied) return result;
  }
  await pull(link, sent, result.snapshot);
  return result;
}

let timer: number | undefined;
export async function managePersonalSync(action: Action) {
  if (!isElectron || window.reviewBridge?.offline || status.busy) return;
  window.clearTimeout(timer);
  publish({ ...status, busy: true });
  let result: PersonalSyncResult = { state: "unavailable" };
  let target: EnvironmentId | null = null;
  try {
    // All app windows share storage. One writer at a time, reading the baseline inside the lock.
    result = await navigator.locks.request(key, () => synchronize(action));
  } catch {
    // Avoid logging connection details, preferences or verification codes.
  } finally {
    try {
      target = getLocalStorageItem(key, Link)?.target ?? null;
    } catch {
      result = { state: "unavailable" };
    }
    publish({ target, result, busy: false });
    if (target)
      timer = window.setTimeout(
        refresh,
        result.state === "pending" || target === readPrimaryEnvironmentId() ? 3500 : 8000,
      );
  }
}
function refresh() {
  void managePersonalSync({ action: "refresh" });
}
export function startPersonalSync() {
  window.addEventListener("online", refresh);
  window.addEventListener("storage", (event) => {
    if (event.key === key) refresh();
  });
  refresh();
}
