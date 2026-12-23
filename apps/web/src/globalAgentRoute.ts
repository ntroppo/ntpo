import type { EnvironmentId, ThreadId } from "@ntpo/contracts";

import type { DraftId } from "./composerDraftStore";
import type { GlobalAgentRef } from "./globalAgentStore";
import type { ThreadRouteTarget } from "./threadRoutes";

export const GLOBAL_AGENT_TITLE = "Global agent";

export const NTPO_BOT_PATH = "/bot";

type NtpoBotThreadRef = { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };

export function isGlobalAgentThread(
  thread: { readonly environmentId: string; readonly id: string },
  ref: GlobalAgentRef | null,
): boolean {
  return ref !== null && thread.environmentId === ref.environmentId && thread.id === ref.threadId;
}

export function excludeGlobalAgentThreads<
  T extends { readonly environmentId: string; readonly id: string },
>(threads: readonly T[], ref: GlobalAgentRef | null, botRef: NtpoBotThreadRef | null = null): T[] {
  return threads.filter(
    (thread) => !isGlobalAgentThread(thread, ref) && !isNtpoBotThread(thread, botRef),
  );
}

export function isGlobalAgentRoute(
  pathname: string,
  target: ThreadRouteTarget | null,
  ref: GlobalAgentRef | null,
): boolean {
  if (ref === null || pathname === "/" || target === null) return false;
  if (target.kind === "draft") return target.draftId === ref.draftId;
  return (
    target.threadRef.environmentId === ref.environmentId &&
    target.threadRef.threadId === ref.threadId
  );
}

export type GlobalAgentLegacyRoute =
  | { readonly kind: "thread"; readonly environmentId: EnvironmentId; readonly threadId: ThreadId }
  | { readonly kind: "draft"; readonly draftId: DraftId };

export function legacyGlobalAgentRoute(
  ref: GlobalAgentRef | null,
  shell: {
    readonly archivedAt: string | null;
    readonly deletedAt?: string | null | undefined;
  } | null,
  draftUnpromoted: boolean,
): GlobalAgentLegacyRoute | null {
  if (ref === null) return null;
  if (shell !== null && shell.archivedAt === null && shell.deletedAt == null) {
    return { kind: "thread", environmentId: ref.environmentId, threadId: ref.threadId };
  }
  if (shell === null && draftUnpromoted) return { kind: "draft", draftId: ref.draftId };
  return null;
}

export function isNtpoBotThread(
  thread: { readonly environmentId: string; readonly id: string },
  botRef: NtpoBotThreadRef | null,
): boolean {
  return (
    botRef !== null &&
    thread.environmentId === botRef.environmentId &&
    thread.id === botRef.threadId
  );
}

export function isNtpoBotRoute(
  pathname: string,
  target: ThreadRouteTarget | null,
  botRef: NtpoBotThreadRef | null,
): boolean {
  if (pathname === NTPO_BOT_PATH) return true;
  if (botRef === null || target === null || target.kind !== "server") return false;
  return (
    target.threadRef.environmentId === botRef.environmentId &&
    target.threadRef.threadId === botRef.threadId
  );
}
