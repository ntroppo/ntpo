// @effect-diagnostics-next-line nodeBuiltinImport:off -- opaque membership identifiers and a uniform, human-readable comparison code.
import * as NodeCrypto from "node:crypto";
import {
  AuthSessionId,
  AuthSettingsWriteScope,
  PersonalSnapshot,
  PersonalSyncInput,
  PersonalSyncResult,
} from "@ntpo/contracts";
import { writeFileStringAtomically } from "@ntpo/shared/atomicWrite";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import type { AuthenticatedSession } from "./auth/EnvironmentAuth.ts";
import { DESKTOP_BOOTSTRAP_SUBJECT } from "./auth/PairingGrantStore.ts";

type Caller = Pick<
  AuthenticatedSession,
  "sessionId" | "subject" | "principalKind" | "method" | "penBinding" | "scopes"
>;
const Member = Schema.Struct({
  session: AuthSessionId,
  id: Schema.String,
  label: Schema.String,
  code: Schema.String,
  expiresAt: Schema.Number,
});
const Store = Schema.NullOr(
  Schema.Struct({
    snapshot: PersonalSnapshot,
    devices: Schema.Array(Member).check(Schema.isMaxLength(32)),
  }),
);
type Store = typeof Store.Type;
const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Store));
const encode = Schema.encodeEffect(Schema.fromJsonString(Store));
const decodeInput = Schema.decodeUnknownEffect(PersonalSyncInput);
const serial = Semaphore.makeUnsafe(1);
const ttl = 5 * 60 * 1000;

function change(
  store: Store,
  caller: Caller,
  input: PersonalSyncInput,
  now: number,
): { next: Store; result: PersonalSyncResult } {
  const owner = caller.subject === DESKTOP_BOOTSTRAP_SUBJECT;
  const session = caller.sessionId;
  const denied = { next: store, result: { state: "denied" } } as const;
  let next = store;
  if (input.action === "start") {
    if (!owner) return denied;
    next ??= {
      snapshot: {
        group: NodeCrypto.randomUUID(),
        revision: 1,
        aliases: [...new Set(input.aliases)],
        settings: input.settings,
      },
      devices: [],
    };
  }
  if (!next) return { next: null, result: { state: "off" } };
  if ("group" in input && next.snapshot.group !== input.group) return denied;
  if (input.action === "stop") return owner ? { next: null, result: { state: "off" } } : denied;
  const live = next.devices.filter((d) => !d.expiresAt || d.expiresAt > now);
  if (live.length !== next.devices.length) next = { ...next, devices: live };
  if (input.action === "approve" || input.action === "remove") {
    if (!owner) return denied;
    const target = live.find((d) => d.id === input.id);
    if (!target) return denied;
    next = {
      ...next,
      devices:
        input.action === "remove"
          ? live.filter((d) => d !== target)
          : live.map((d) => (d === target ? { ...d, code: "", expiresAt: 0 } : d)),
    };
  }
  if (input.action === "leave") {
    if (owner) return denied;
    return {
      next: { ...next, devices: live.filter((d) => d.session !== session) },
      result: { state: "unlinked" },
    };
  }
  if (!owner) {
    let member = live.find((d) => d.session === session);
    if (!member && input.action === "request") {
      if (live.length >= 32) return denied;
      const code = NodeCrypto.randomInt(100000, 1000000).toString();
      if (live.some((d) => d.code === code)) return denied;
      member = {
        session,
        label: input.label,
        id: NodeCrypto.randomUUID(),
        code,
        expiresAt: now + ttl,
      };
      next = { ...next, devices: [...live, member] };
    }
    if (!member) return { next, result: { state: "unlinked" } };
    if (member.expiresAt)
      return { next, result: { state: "pending", code: member.code, expiresAt: member.expiresAt } };
  }
  // A stale writer must first reconcile against the latest document, including deletions.
  const current = next.snapshot;
  const applied = input.action === "exchange" && input.revision === current.revision;
  if (applied) {
    const aliases = new Set(current.aliases);
    for (const name of input.remove) aliases.delete(name);
    for (const name of input.add) aliases.add(name);
    if (aliases.size > 512) return denied;
    next = {
      ...next,
      snapshot: {
        ...current,
        aliases: [...aliases],
        settings: { ...current.settings, ...input.settings },
        revision: current.revision + 1,
      },
    };
  }
  const result: PersonalSyncResult = {
    state: "linked",
    snapshot: next.snapshot,
    applied,
    ...(owner
      ? {
          devices: next.devices.map(({ id, label, code, expiresAt }) => ({
            id,
            label,
            code,
            expiresAt,
          })),
        }
      : {}),
  };
  return { next, result };
}

// Separate from ServerSettings: neither the settings feed nor ordinary paired clients get a copy.
export function personalSync(
  config: { mode: "desktop" | "web"; stateDir: string },
  session: Caller,
  input: PersonalSyncInput,
) {
  if (
    config.mode !== "desktop" ||
    session.principalKind !== "person" ||
    session.penBinding ||
    !session.scopes.includes(AuthSettingsWriteScope) ||
    (session.subject !== DESKTOP_BOOTSTRAP_SUBJECT &&
      (session.subject !== "one-time-token" || session.method === "browser-session-cookie"))
  ) {
    return Effect.succeed<PersonalSyncResult>({ state: "denied" });
  }
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const filePath = path.join(config.stateDir, "personal-sync-v1.json");
    const safeInput = yield* decodeInput(input);
    const store = yield* fs.readFileString(filePath).pipe(
      Effect.flatMap(decode),
      Effect.catchIf(
        (error) => error._tag === "PlatformError" && error.reason._tag === "NotFound",
        () => Effect.succeed(null),
      ),
    );
    const { next, result } = change(store, session, safeInput, yield* Clock.currentTimeMillis);
    if (next !== store) {
      const contents = yield* encode(next);
      yield* writeFileStringAtomically({ filePath, contents, replaceSymlink: true });
    }
    return result;
  }).pipe(
    serial.withPermits(1),
    Effect.orElseSucceed((): PersonalSyncResult => ({ state: "unavailable" })),
  );
}
