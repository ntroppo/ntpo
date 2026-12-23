import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { ntpoBotSupportUnknown } from "@ntpo/client-runtime/ntpoBot";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import type { ChannelBotRef, EnvironmentId } from "@ntpo/contracts";
import { Atom } from "effect/reactivity";
import { useEffect, useRef } from "react";
import { create } from "zustand";

import { useGlobalAgentStore } from "~/globalAgentStore";
import { useThreadShell } from "~/state/entities";
import { environmentServerConfigsAtom } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { stackedThreadToast, toastManager } from "../ui/toast";
import type { NtpoBotChannelPort } from "./ntpoBotChannelPort";
import { ntpoBotGovernedAtom } from "./ntpoBotGoverned";
import { useNtpoBotEnabled } from "./useNtpoBotSession";

const useCounts = create<{
  counts: ReadonlyMap<EnvironmentId, number>;
  status: ReadonlyMap<
    EnvironmentId,
    { generation: number; port: NtpoBotChannelPort; count: number | undefined }
  >;
}>(() => ({ counts: new Map(), status: new Map() }));
const observers = new Map<
  EnvironmentId,
  {
    port: NtpoBotChannelPort;
    generation: number;
    supportsStatus: boolean;
    users: number;
    chipRevision?: string;
    refresh: () => void;
    dispose: () => void;
  }
>();

export async function readNtpoBotWaiting(input: {
  readonly port: NtpoBotChannelPort;
  readonly environmentId: EnvironmentId;
  readonly supportsStatus: boolean;
  readonly alive: () => boolean;
}): Promise<{ readonly count: number; readonly bot: ChannelBotRef | null } | null> {
  const { port, environmentId } = input;
  if (input.supportsStatus) {
    const status = await port.getBotStatus(environmentId);
    return { count: status.waitingCount, bot: status.bot };
  }
  const taskIds = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await port.listTasks(environmentId, {
      status: ["waiting_input"],
      limit: 100,
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const task of page.tasks) {
      if (task.status === "waiting_input") taskIds.add(task.taskId);
    }
    cursor = page.nextCursor;
    if (cursor !== undefined) {
      if (cursors.has(cursor)) throw new Error("Repeated task cursor");
      cursors.add(cursor);
    }
    if (!input.alive()) return null;
  } while (cursor !== undefined);
  return { count: taskIds.size, bot: null };
}

export function rememberNtpoBotFromStatus(bot: ChannelBotRef, seenAtRequest: ChannelBotRef | null) {
  const known = useGlobalAgentStore.getState().botRef;
  if (known !== seenAtRequest) return;
  if (
    known?.environmentId !== bot.environmentId ||
    known.threadId !== bot.threadId ||
    known.projectId !== bot.projectId
  )
    useGlobalAgentStore.getState().setBotRef(bot);
}

export function useNtpoBotWaitingCount() {
  const { enabled, environment, generation, port } = useNtpoBotEnabled();
  const environmentId = environment?.environmentId ?? null;
  const connected = environment?.connected === true;
  const supportsStatus = environment?.supportsBotStatus === true;

  const configUnknown = ntpoBotSupportUnknown(environment);
  const count = useCounts((state) =>
    environmentId === null ? undefined : state.counts.get(environmentId),
  );
  useRefreshOnBotVisit(environmentId);
  useEffect(() => {
    if (
      !enabled ||
      !connected ||
      !port ||
      environmentId === null ||
      generation === 0 ||
      configUnknown
    )
      return;
    let observer = observers.get(environmentId);
    if (
      observer &&
      (observer.port !== port ||
        observer.generation !== generation ||
        observer.supportsStatus !== supportsStatus)
    ) {
      observer.dispose();
      observers.delete(environmentId);
      observer = undefined;
    }
    if (!observer) {
      let alive = true;
      let pending = false;
      let refreshAgain = false;
      const refresh = () => {
        if (!alive) return;
        if (pending) {
          refreshAgain = true;
          return;
        }
        pending = true;
        const readWaiting = async () => {
          const seenAtRequest = useGlobalAgentStore.getState().botRef;
          const result = await readNtpoBotWaiting({
            port,
            environmentId,
            supportsStatus,
            alive: () => alive,
          });
          if (result === null || !alive) return;
          if (result.bot !== null) rememberNtpoBotFromStatus(result.bot, seenAtRequest);
          useCounts.setState((state) => ({
            counts: new Map(state.counts).set(environmentId, result.count),
            status: supportsStatus
              ? new Map(state.status).set(environmentId, { generation, port, count: result.count })
              : state.status,
          }));
        };
        void readWaiting()
          .catch(() => {
            if (!alive || !supportsStatus) return;
            useCounts.setState((state) => ({
              status: new Map(state.status).set(environmentId, {
                generation,
                port,
                count: undefined,
              }),
            }));
          })
          .finally(() => {
            pending = false;
            if (refreshAgain && alive) {
              refreshAgain = false;
              refresh();
            }
          });
      };
      const interval = window.setInterval(refresh, 60_000);
      window.addEventListener("focus", refresh);
      observer = {
        port,
        generation,
        supportsStatus,
        users: 0,
        refresh,
        dispose: () => {
          alive = false;
          useCounts.setState((state) => {
            const status = new Map(state.status);
            const prior = status.get(environmentId);
            if (prior?.port === port && prior.generation === generation)
              status.delete(environmentId);
            return { status };
          });
          window.clearInterval(interval);
          window.removeEventListener("focus", refresh);
        },
      };
      observers.set(environmentId, observer);
      refresh();
    }
    const shared = observer;
    shared.users++;
    return () => {
      shared.users--;
      if (shared.users === 0 && observers.get(environmentId) === shared) {
        shared.dispose();
        observers.delete(environmentId);
      }
    };
  }, [enabled, connected, environmentId, port, generation, supportsStatus, configUnknown]);
  return enabled && connected ? count : undefined;
}

const NOT_GOVERNED = Atom.make(false);

export function useNtpoBotSidebarWaiting() {
  const legacy = useNtpoBotWaitingCount();
  const { enabled, environment, generation, port } = useNtpoBotEnabled();
  const configs = useAtomValue(environmentServerConfigsAtom);
  const environmentId = environment?.environmentId ?? null;
  const capabilities =
    environmentId === null ? undefined : configs.get(environmentId)?.environment.capabilities;
  const governed = useAtomValue(
    environmentId === null ? NOT_GOVERNED : ntpoBotGovernedAtom(environmentId),
  );
  const status = useCounts((values) =>
    environmentId === null ? undefined : values.status.get(environmentId),
  );
  if (!governed) return { environmentId, governed, count: legacy, state: "ready" as const };
  if (
    !enabled ||
    environment?.connected !== true ||
    capabilities?.ntpoBotStatus !== true ||
    capabilities.ntpoBotWaitingRead !== true ||
    capabilities.threadVisitedTracking !== true
  )
    return { environmentId, governed, count: undefined, state: "unavailable" as const };
  if (status === undefined || status.generation !== generation || status.port !== port)
    return { environmentId, governed, count: undefined, state: "pending" as const };
  return {
    environmentId,
    governed,
    count: status.count,
    state: status.count === undefined ? ("unavailable" as const) : ("ready" as const),
  };
}

export function refreshNtpoBotWaitingCount(environmentId: EnvironmentId, chipRevision: string) {
  const observer = observers.get(environmentId);
  if (!observer || observer.chipRevision === chipRevision) return;
  observer.chipRevision = chipRevision;
  observer.refresh();
}

function useBotThreadRef() {
  const botRef = useGlobalAgentStore((state) => state.botRef);
  return botRef === null ? null : scopeThreadRef(botRef.environmentId, botRef.threadId);
}

function useRefreshOnBotVisit(environmentId: EnvironmentId | null) {
  const botVisitedAt = useThreadShell(useBotThreadRef())?.lastVisitedAt ?? null;
  const seen = useRef(botVisitedAt);
  useEffect(() => {
    if (seen.current === botVisitedAt) return;
    seen.current = botVisitedAt;
    if (environmentId !== null) observers.get(environmentId)?.refresh();
  }, [botVisitedAt, environmentId]);
}

export function useMarkNtpoBotRead(botName = "ntpo bot"): (() => Promise<void>) | null {
  const botThreadRef = useBotThreadRef();
  const { environment } = useNtpoBotEnabled();
  const statusEnvironmentId = environment?.environmentId ?? null;
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const visit = useAtomCommand(threadEnvironment.visit, { reportFailure: false });
  const capabilities =
    botThreadRef === null
      ? undefined
      : serverConfigs.get(botThreadRef.environmentId)?.environment.capabilities;
  const supported =
    capabilities?.ntpoBotWaitingRead === true && capabilities.threadVisitedTracking === true;
  const markRead = async () => {
    if (botThreadRef === null) return;
    const result = await visit({
      environmentId: botThreadRef.environmentId,
      input: { threadId: botThreadRef.threadId, visitedAt: new Date().toISOString() },
    });
    if (result._tag === "Success") {
      if (statusEnvironmentId !== null) observers.get(statusEnvironmentId)?.refresh();
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: `Failed to mark ${botName} tasks as read`,
        description: error instanceof Error ? error.message : "An error occurred.",
      }),
    );
  };
  return supported ? markRead : null;
}
