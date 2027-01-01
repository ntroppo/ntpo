import { scopeProjectRef, scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  CommandId,
  type DesktopTmuxPane,
  type EnvironmentId,
  type ThreadId,
} from "@ntpo/contracts";
import type { EnvironmentThreadShell } from "@ntpo/client-runtime/state/shell";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { toastManager } from "~/components/ui/toast";
import { useOpenServerChat } from "~/hooks/useOpenServerChat";
import { newProjectId } from "~/lib/utils";
import { setWorkspaceView } from "~/research/shell/workspaceView";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { agentSessionImport } from "~/state/agentSessions";
import { readProjects, waitForProject } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope } from "~/state/session";
import { environmentThreadShells } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { waitForAtomValue } from "~/state/waitForAtomValue";
import { buildThreadRouteParams } from "~/threadRoutes";
import { readablePanes, useDeviceTasks } from "./deviceTasks";
import {
  buildSshHandoffPrompt,
  listResumedThreadCandidates,
  matchProjectForTmuxCwd,
  tmuxAgentDriver,
  tmuxCwdLabel,
  tmuxPaneRef,
  type TmuxContinueMode,
  type TmuxTakeoverDriver,
} from "./tmuxChatTakeover";
import { openTmuxTakeoverGuide } from "./TmuxTakeoverDialog";

const IMPORT_WINDOW_DAYS = 30;
const IMPORTED_THREAD_TIMEOUT_MS = 4_000;

/** Imported conversations of a pane's folder, when nothing says which one the pane runs. */
export interface PendingTakeoverChoice {
  readonly pane: DesktopTmuxPane;
  readonly environmentId: EnvironmentId;
  readonly candidates: ReadonlyArray<EnvironmentThreadShell>;
}

/** Continues the agent of a tmux pane as a chat on the server the pane runs on. */
export function useResumeTmuxInChat({
  environmentId,
  sshAlias,
  serverLabel,
  linked,
  ko,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly sshAlias: string | null;
  readonly serverLabel?: string | null | undefined;
  readonly linked: boolean;
  readonly ko: boolean;
}) {
  const navigate = useNavigate();
  const { openServerChat } = useOpenServerChat();
  const { devices } = useDeviceTasks();
  const primary = usePrimaryEnvironmentId();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const importThreads = useAtomCommand(agentSessionImport, { reportFailure: false });
  const [resumingKey, setResumingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingChoice, setPendingChoice] = useState<PendingTakeoverChoice | null>(null);

  const server = linked ? environmentId : null;
  const continueMode: TmuxContinueMode = server !== null ? "server" : "ssh";
  const canContinue = server !== null || (sshAlias !== null && primary !== null);
  const openFailed = ko
    ? "대화를 열지 못했어요. 서버 연결을 확인하고 다시 시도해 주세요."
    : "Could not open the chat. Check the server connection and try again.";

  /** The project whose folder is the pane's folder, or null when there is none to use. */
  async function projectForPane(target: EnvironmentId, pane: DesktopTmuxPane) {
    if (!pane.cwd?.startsWith("/")) return null;
    const match = matchProjectForTmuxCwd(readProjects(), target, pane.cwd);
    if (match) return match;
    const nextId = newProjectId();
    const created = await createProject({
      environmentId: target,
      input: {
        projectId: nextId,
        commandId: CommandId.make(`tmux-takeover:project:${nextId}`),
        title: tmuxCwdLabel(pane.cwd, "") ?? pane.name,
        workspaceRoot: pane.cwd,
        createWorkspaceRootIfMissing: false,
        defaultModelSelection: null,
      },
    });
    return created._tag === "Success" ? waitForProject(scopeProjectRef(target, nextId)) : null;
  }

  function openThread(target: EnvironmentId, threadId: ThreadId, pane: DesktopTmuxPane) {
    const ref = scopeThreadRef(target, threadId);
    setWorkspaceView(scopedThreadKey(ref), "chat");
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
    const siblingCount =
      sshAlias !== null
        ? (readablePanes(devices.get(sshAlias)) ?? []).filter(
            (candidate) =>
              !candidate.dead && !candidate.jobState && candidate.session === pane.session,
          ).length
        : 0;
    const shownModal = openTmuxTakeoverGuide({
      pane,
      sshAlias,
      serverLabel: serverLabel ?? sshAlias ?? String(target),
      ko,
      hasSiblingPanes: siblingCount > 1,
    });
    if (!shownModal) {
      toastManager.add({
        type: "success",
        title: ko ? "채팅으로 이어받았어요" : "Continued in chat",
        description: ko
          ? "차트, 결과 파일, 실험 기록을 ntpo에서 이어서 쓸 수 있어요."
          : "Charts, result files, and experiment logs are available here.",
      });
    }
  }

  async function resumeOnServer(
    target: EnvironmentId,
    pane: DesktopTmuxPane,
    driver: TmuxTakeoverDriver,
  ): Promise<boolean> {
    if (!readEnvironmentScope(target, AuthOrchestrationOperateScope)) {
      setError(
        ko
          ? "이 서버에서 대화를 시작할 권한이 없어요. 연결 권한을 확인해 주세요."
          : "You do not have permission to start chats on this server. Check the connection's access.",
      );
      return false;
    }

    const project = await projectForPane(target, pane);
    if (project === null) {
      setError(
        ko
          ? "이 세션의 작업 폴더를 확인하지 못해 대화를 이어받을 수 없어요. 터미널로 직접 확인해 주세요."
          : "Could not match this session's folder. Open it in the terminal instead.",
      );
      return false;
    }
    const projectRef = scopeProjectRef(target, project.id);
    const threadsAtom = environmentThreadShells.threadShellsForProjectRefsAtom([projectRef]);
    const beforeIds = new Set<string>(appAtomRegistry.get(threadsAtom).map(({ id }) => id));
    const isAdded = (thread: EnvironmentThreadShell) => !beforeIds.has(thread.id);
    const paneRef = tmuxPaneRef(pane, driver);
    const imported = await importThreads({
      environmentId: target,
      input: {
        projectId: projectRef.projectId,
        expectedWorkspaceRoot: project.workspaceRoot,
        includePi: false,
        windowDays: IMPORT_WINDOW_DAYS,
        ...(paneRef === null ? {} : { pane: paneRef }),
      },
    });
    const paneThreadIds = imported._tag === "Success" ? imported.value.paneThreadIds : undefined;
    // Until every imported thread has synced, the ones already here can look like the only match.
    const synced =
      imported._tag === "Success" &&
      (await waitForAtomValue({
        registry: appAtomRegistry,
        atom: threadsAtom,
        predicate: (threads) =>
          threads.filter(isAdded).length >= imported.value.importedCount &&
          (paneThreadIds ?? []).every((id) => threads.some((thread) => thread.id === id)),
        timeoutMs: IMPORTED_THREAD_TIMEOUT_MS,
      }));
    // The list leaves out long-settled threads, so the pane's own thread opens by its ID alone.
    const [paneThreadId, otherPaneThreadId] = paneThreadIds ?? [];
    if (paneThreadId !== undefined && otherPaneThreadId === undefined) {
      openThread(target, paneThreadId, pane);
      return true;
    }
    const shown = appAtomRegistry.get(threadsAtom);
    // Older servers cannot tell which conversations the pane can have open.
    const paneThreads =
      paneThreadIds === undefined
        ? shown
        : shown.filter((thread) => paneThreadIds.includes(thread.id));
    if (!synced && (paneThreadIds === undefined || paneThreads.length === 0)) {
      setError(
        ko
          ? "대화 기록을 불러오지 못했어요. 서버 연결을 확인하거나 터미널로 열어 주세요."
          : "Could not load session history. Check the server connection or open a terminal.",
      );
      return false;
    }

    const providers = appAtomRegistry.get(serverEnvironment.providersValueAtom(target)) ?? [];
    const candidates = listResumedThreadCandidates(paneThreads, {
      driver,
      matchingInstanceIds: new Set<string>(
        providers
          .filter((provider) => provider.driver === driver)
          .map((provider) => provider.instanceId),
      ),
      beforeIds,
    });
    // The server already narrowed the pane's threads, so being new does not decide between them.
    const added = paneThreadIds === undefined ? candidates.filter(isAdded) : [];
    const [only] = added.length === 1 ? added : candidates.length === 1 ? candidates : [];
    if (only !== undefined) {
      openThread(target, only.id, pane);
      return true;
    }
    if (candidates.length > 0) {
      setPendingChoice({ pane, environmentId: target, candidates });
      return false;
    }

    const opened = await openServerChat({ environmentId: target, driver, projectRef });
    if (!opened) {
      setError(openFailed);
      return false;
    }
    toastManager.add({
      type: "info",
      title: ko ? "새 대화로 열었어요" : "Opened a new chat",
      description: ko
        ? "이 tmux 창의 대화 기록을 찾지 못해 같은 폴더에서 새 대화를 시작했어요."
        : "This tmux window's conversation was not found, so a new chat opened in the same folder.",
    });
    return true;
  }

  async function resumeOverSsh(
    pane: DesktopTmuxPane,
    driver: TmuxTakeoverDriver,
  ): Promise<boolean> {
    const opened =
      sshAlias !== null &&
      primary !== null &&
      (await openServerChat({
        environmentId: primary,
        driver,
        initialPrompt: buildSshHandoffPrompt({ alias: sshAlias, pane, ko }),
      }));
    if (!opened) setError(openFailed);
    return opened;
  }

  async function resumePane(pane: DesktopTmuxPane): Promise<boolean> {
    const driver = tmuxAgentDriver(pane);
    if (driver === null || resumingKey !== null) return false;
    setResumingKey(pane.key);
    setError(null);
    setPendingChoice(null);
    try {
      return await (server !== null
        ? resumeOnServer(server, pane, driver)
        : resumeOverSsh(pane, driver));
    } catch {
      setError(openFailed);
      return false;
    } finally {
      setResumingKey(null);
    }
  }

  /** Opens the conversation the person picked from `pendingChoice`. */
  function selectCandidate(thread: EnvironmentThreadShell) {
    if (pendingChoice === null) return;
    setPendingChoice(null);
    openThread(pendingChoice.environmentId, thread.id, pendingChoice.pane);
  }

  return {
    canContinue,
    continueMode,
    resumingKey,
    error,
    pendingChoice,
    resumePane,
    selectCandidate,
    clearChoice: () => setPendingChoice(null),
  };
}
