import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import {
  isNtpoBotConversationThreadId,
  type ChannelBotRef,
  type EnvironmentId,
  type ScopedThreadRef,
  type ThreadId,
} from "@ntpo/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import { type DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { isNtpoBotThread } from "../../globalAgentRoute";
import { useGlobalAgentStore } from "../../globalAgentStore";
import { useQuietThreadShell } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { resolveThreadRouteTarget } from "../../threadRoutes";

const StoredThreadRef = Schema.Struct({
  environmentId: Schema.NonEmptyString,
  threadId: Schema.NonEmptyString,
});

const HomeReturnThread = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("server"), ...StoredThreadRef.fields }),
  // `sentTo` is the thread a send is creating; only its listed shell proves the send landed.
  Schema.Struct({
    kind: Schema.Literal("draft"),
    draftId: Schema.NonEmptyString,
    sentTo: Schema.optionalKey(StoredThreadRef),
  }),
]);
export type HomeReturnThread = typeof HomeReturnThread.Type;

const STORAGE_KEY = "ntpo:home-return-thread:v1";
const decodeStored = Schema.decodeUnknownOption(Schema.fromJsonString(HomeReturnThread));
const encodeStored = Schema.encodeSync(Schema.fromJsonString(HomeReturnThread));

// Each window remembers its own; storage seeds the next launch, and losing it costs only that.
let remembered: HomeReturnThread | null = null;
const listeners = new Set<() => void>();

function readStored(): HomeReturnThread | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === null ? null : Option.getOrNull(decodeStored(raw));
  } catch {
    return null;
  }
}

const TAB_KEY = "ntpo:workspace-tabs:v1";
export function workspaceKey(tab: HomeReturnThread) {
  return tab.kind === "draft"
    ? "draft:" + tab.draftId
    : JSON.stringify([tab.environmentId, tab.threadId]);
}
const tabSchema = Schema.Array(Schema.Struct({ target: HomeReturnThread, pinned: Schema.Boolean }));
const decodeTabs = Schema.decodeUnknownOption(Schema.fromJsonString(tabSchema));
const encodeTabs = Schema.encodeSync(Schema.fromJsonString(tabSchema));
type Tab = (typeof tabSchema.Type)[number];
type Shelf = { open: readonly Tab[]; closed: readonly HomeReturnThread[] };
let shelf: Shelf = { open: [], closed: [] };

function restoreTabs(): readonly Tab[] {
  try {
    const raw = window.localStorage.getItem(TAB_KEY);
    if (!raw) return [];
    const tabs = Option.getOrNull(decodeTabs(raw)) ?? [];
    const bot = useGlobalAgentStore.getState().botRef;
    const seen = new Set<string>();
    return tabs.filter(({ target }) => {
      const key = workspaceKey(target);
      if (
        seen.has(key) ||
        isBotTarget(target, bot) ||
        (target.kind === "server" && isNtpoBotConversationThreadId(target.threadId as ThreadId))
      )
        return false;
      seen.add(key);
      return true;
    });
  } catch {
    return [];
  }
}

function publish(open: readonly Tab[], closed = shelf.closed) {
  shelf = { open, closed };
  try {
    if (open.length === 0) window.localStorage.removeItem(TAB_KEY);
    else window.localStorage.setItem(TAB_KEY, encodeTabs(open));
  } catch {
    // The window still owns its in-memory tabs when storage is unavailable.
  }
  for (const listener of listeners) listener();
}

export function useOpenWorkspaces() {
  return useSyncExternalStore(subscribe, () => shelf);
}

export function pinWorkspace(target: HomeReturnThread) {
  const match = shelf.open.find((tab) => sameTarget(tab.target, target));
  if (!match) return;
  const others = shelf.open.filter((tab) => tab !== match);
  const index = others.filter((tab) => tab.pinned).length;
  publish(others.toSpliced(index, 0, { target: match.target, pinned: !match.pinned }));
}

export function moveWorkspace(target: HomeReturnThread, to: HomeReturnThread) {
  const from = shelf.open.findIndex((tab) => sameTarget(tab.target, target));
  const index = shelf.open.findIndex((tab) => sameTarget(tab.target, to));
  const source = shelf.open[from];
  if (!source || source.pinned !== shelf.open[index]?.pinned || from === index) return;
  publish(shelf.open.toSpliced(from, 1).toSpliced(index, 0, source));
}

export function closeWorkspaces(targets: readonly HomeReturnThread[]) {
  const keys = new Set(targets.map(workspaceKey));
  const closing = (tab: Tab) => keys.has(workspaceKey(tab.target));
  const open = shelf.open.filter((tab) => !closing(tab));
  const removed = shelf.open.filter(closing).map((tab) => tab.target);
  if (!removed.length) return;
  if (removed.some((target) => sameTarget(remembered, target)))
    saveResume(open.at(-1)?.target ?? null);
  publish(open, [...removed.reverse(), ...shelf.closed].slice(0, 16));
}

function remember(next: HomeReturnThread | null) {
  const bot = useGlobalAgentStore.getState().botRef;
  const replaces = (target: HomeReturnThread) =>
    next?.kind === "server" &&
    target.kind === "draft" &&
    target.sentTo?.environmentId === next.environmentId &&
    target.sentTo.threadId === next.threadId;
  let open = shelf.open.filter(({ target }) => !isBotTarget(target, bot));
  if (next) {
    const existing = open.findIndex(({ target }) => sameTarget(target, next) || replaces(target));
    const current = open[existing];
    if (current) {
      open = open
        .with(existing, { target: next, pinned: current.pinned })
        .filter(
          ({ target }, i) => i === existing || (!replaces(target) && !sameTarget(target, next)),
        );
    } else {
      open.push({ target: next, pinned: false });
    }
  }
  saveResume(next);
  publish(
    open,
    shelf.closed.filter(
      (tab) => !isBotTarget(tab, bot) && !replaces(tab) && !(next && sameTarget(tab, next)),
    ),
  );
}

function saveResume(next: HomeReturnThread | null) {
  remembered = next;
  try {
    if (next === null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, encodeStored(next));
  } catch {
    // Blocked or full storage: this window still remembers.
  }
}

const serverTarget = (ref: ScopedThreadRef): HomeReturnThread => ({
  kind: "server",
  environmentId: ref.environmentId,
  threadId: ref.threadId,
});

type RouteParams = Partial<Record<"environmentId" | "threadId" | "draftId", string | undefined>>;

/** Resume chat excludes ntpo bot conversations, which the bot opens. */
export function isHomeThreadRoute(params: RouteParams, botRef: ChannelBotRef | null): boolean {
  const target = resolveThreadRouteTarget(params);
  if (target?.kind !== "server") return target !== null;
  const { environmentId, threadId } = target.threadRef;
  return (
    !isNtpoBotConversationThreadId(threadId) &&
    !isNtpoBotThread({ environmentId, id: threadId }, botRef)
  );
}

function homeReturnThreadAt(params: RouteParams): HomeReturnThread | null {
  if (!isHomeThreadRoute(params, useGlobalAgentStore.getState().botRef)) return null;
  const target = resolveThreadRouteTarget(params);
  if (target?.kind === "server") return serverTarget(target.threadRef);
  if (target?.kind !== "draft") return null;
  const session = useComposerDraftStore.getState().getDraftSession(target.draftId);
  if (session === null) return null;
  return { kind: "draft", draftId: target.draftId };
}

function sameTarget(left: HomeReturnThread | null, right: HomeReturnThread) {
  if (left === null || left.kind !== right.kind) return false;
  return left.kind === "draft"
    ? right.kind === "draft" && left.draftId === right.draftId
    : right.kind === "server" &&
        left.environmentId === right.environmentId &&
        left.threadId === right.threadId;
}

const isBotTarget = (target: HomeReturnThread | null, botRef: ChannelBotRef | null) =>
  target?.kind === "server" &&
  isNtpoBotThread({ environmentId: target.environmentId, id: target.threadId }, botRef);

/**
 * Remembers the last thread or draft for Home. A draft notes the thread its send is creating
 * until a failed send restores it. ntpo can learn its main bot's thread after opening it, so
 * the replaced target is kept to return to.
 */
export function startHomeReturnMemory(): {
  readonly record: (params: RouteParams) => void;
  readonly stop: () => void;
} {
  shelf = { open: restoreTabs(), closed: [] };
  const stored = readStored();
  remember(isBotTarget(stored, useGlobalAgentStore.getState().botRef) ? null : stored);
  let replaced: HomeReturnThread | null = null;
  const settle = (target: HomeReturnThread | null): HomeReturnThread | null => {
    if (target?.kind !== "draft") return target;
    const session = useComposerDraftStore.getState().getDraftSession(target.draftId as DraftId);
    if (session === null) return target;
    const sentTo = session.promotedTo
      ? { environmentId: session.promotedTo.environmentId, threadId: session.promotedTo.threadId }
      : undefined;
    if (
      sentTo?.environmentId === target.sentTo?.environmentId &&
      sentTo?.threadId === target.sentTo?.threadId
    ) {
      return target;
    }
    return sentTo
      ? { kind: "draft", draftId: target.draftId, sentTo }
      : { kind: "draft", draftId: target.draftId };
  };
  const followSentDrafts = () => {
    replaced = settle(replaced);
    const next = settle(remembered);
    if (next !== remembered) remember(next);
  };
  followSentDrafts();
  const unsubscribeDrafts = useComposerDraftStore.subscribe(followSentDrafts);
  const unsubscribeBot = useGlobalAgentStore.subscribe((state) => {
    if (!isBotTarget(remembered, state.botRef)) return;
    remember(replaced);
    replaced = null;
  });
  return {
    record: (params) => {
      const next = homeReturnThreadAt(params);
      if (next === null || sameTarget(remembered, next)) return;
      replaced = remembered;
      remember(next);
      followSentDrafts();
    },
    stop: () => {
      unsubscribeDrafts();
      unsubscribeBot();
      remembered = null;
      shelf = { open: [], closed: [] };
      for (const listener of listeners) listener();
    },
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getRemembered = () => remembered;

export type HomeRailDestination =
  | { readonly kind: "thread"; readonly environmentId: EnvironmentId; readonly threadId: ThreadId }
  | { readonly kind: "draft"; readonly draftId: DraftId }
  | { readonly kind: "landing" };

const LANDING: HomeRailDestination = { kind: "landing" };

/**
 * Home offers Resume chat while the remembered thread or draft can still open.
 * A thread missing from the shell list may be an older settled one. Its own route
 * resolves it without loading thread details on Home.
 */
export function useHomeRailDestination(): HomeRailDestination {
  const target = useSyncExternalStore(subscribe, getRemembered);
  const draftId = target?.kind === "draft" ? (target.draftId as DraftId) : null;
  const draft = useComposerDraftStore((store) =>
    draftId === null ? null : store.getDraftSession(draftId),
  );
  const sentTo = target?.kind === "draft" && draft === null ? target.sentTo : undefined;
  const storedRef = target?.kind === "server" ? target : sentTo;
  const threadRef =
    storedRef === undefined
      ? null
      : scopeThreadRef(storedRef.environmentId as EnvironmentId, storedRef.threadId as ThreadId);
  const shell = useQuietThreadShell(threadRef);
  const { isReady, environments } = useEnvironments();

  const environmentId = threadRef?.environmentId ?? draft?.environmentId ?? null;
  if (environmentId === null) return LANDING;
  if (isReady && !environments.some((entry) => entry.environmentId === environmentId)) {
    return LANDING;
  }
  if (draftId !== null && draft !== null) return { kind: "draft", draftId };
  if (threadRef === null || shell?.archivedAt != null || shell?.deletedAt != null) return LANDING;
  if (sentTo !== undefined && shell === null) return LANDING;
  return { kind: "thread", ...threadRef };
}
