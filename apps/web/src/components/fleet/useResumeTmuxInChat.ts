import { scopeProjectRef, scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  CommandId,
  type DesktopBridge,
  type DesktopTmuxPane,
  type EnvironmentId,
} from "@ntpo/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { toastManager } from "~/components/ui/toast";
import {
  resolvePreferredProjectForServer,
  useOpenServerChat,
  type QuickChatDriver,
} from "~/hooks/useOpenServerChat";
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
import { useDeviceTasks } from "./deviceTasks";
import {
  buildSshHandoffPrompt,
  canSafelyCloseTmuxPane,
  matchProjectForTmuxCwd,
  pickResumedThreadForPane,
  tmuxAgentDriver,
  tmuxCwdLabel,
} from "./tmuxChatTakeover";

const IMPORT_WINDOW_DAYS = 30;
const IMPORTED_THREAD_TIMEOUT_MS = 4_000;

/** Continues the agent of a tmux pane as a chat on the server the pane runs on. */
export function useResumeTmuxInChat({
  environmentId,
  sshAlias,
  linked,
  ko,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly sshAlias: string | null;
  readonly linked: boolean;
  readonly ko: boolean;
}) {
  const navigate = useNavigate();
  const { openServerChat } = useOpenServerChat();
  const primary = usePrimaryEnvironmentId();
  const { refresh } = useDeviceTasks();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const importThreads = useAtomCommand(agentSessionImport, { reportFailure: false });
  const [resumingKey, setResumingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canContinue = (environmentId !== null && linked) || (sshAlias !== null && primary !== null);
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

  async function closeOldPane(
    close: NonNullable<DesktopBridge["closeTmuxPane"]>,
    alias: string,
    pane: DesktopTmuxPane,
  ) {
    const failed = ko ? "기존 tmux 창을 닫지 못했어요" : "Could not close old tmux pane";
    try {
      const result = await close({ alias, pane: pane.key });
      if (result.kind === "closed") {
        void refresh(alias);
        toastManager.add({
          type: "success",
          title: ko ? "기존 tmux 창을 닫았어요" : "Closed old tmux pane",
        });
        return;
      }
      const stale = ko ? "창이 이미 바뀌었거나 닫혔어요." : "The pane already changed or closed.";
      const manual = ko ? "터미널에서 직접 닫아 주세요." : "Please close it in the terminal.";
      toastManager.add({
        type: "error",
        title: failed,
        description: result.code === "stale" ? stale : manual,
      });
    } catch {
      toastManager.add({ type: "error", title: failed });
    }
  }

  /** Reports the takeover, and offers to close the old pane only when nothing runs in it. */
  function announceTakeover(pane: DesktopTmuxPane) {
    const title = ko ? "채팅으로 이어받았어요" : "Continued in chat";
    const closeFn = window.desktopBridge?.closeTmuxPane;
    if (canSafelyCloseTmuxPane(pane) && sshAlias !== null && closeFn !== undefined) {
      const toastId = toastManager.add({
        type: "success",
        title,
        timeout: 0,
        description: ko
          ? `기존 tmux 창(${pane.name})을 닫을까요? 차트, 결과 파일, 실험 기록은 ntpo에서 이어서 쓸 수 있어요.`
          : `Close the old tmux pane (${pane.name})? Charts, result files, and experiment logs continue in ntpo.`,
        actionProps: {
          children: ko ? "기존 tmux 창 닫기" : "Close old tmux pane",
          onClick: () => {
            toastManager.close(toastId);
            void closeOldPane(closeFn, sshAlias, pane);
          },
        },
      });
      return;
    }
    const active =
      pane.agentState === "working" ||
      pane.agentState === "running" ||
      pane.agentState === "needs_approval";
    const stillActive = ko
      ? "기존 tmux 창이 아직 작업 중이에요. 완료 후 닫아 주세요."
      : "The old tmux pane is still active. Close it when finished.";
    const available = ko
      ? "이제 차트, 결과 파일, 실험 기록을 함께 쓸 수 있어요."
      : "Charts, result files, and experiment logs are available here.";
    toastManager.add({ type: "success", title, description: active ? stillActive : available });
  }

  async function resumeOnServer(
    target: EnvironmentId,
    pane: DesktopTmuxPane,
    driver: QuickChatDriver,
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
    const projectRef = project && scopeProjectRef(target, project.id);
    if (project && projectRef) {
      const threadsAtom = environmentThreadShells.threadShellsForProjectRefsAtom([projectRef]);
      const beforeIds = new Set<string>(appAtomRegistry.get(threadsAtom).map(({ id }) => id));
      const imported = await importThreads({
        environmentId: target,
        input: {
          projectId: projectRef.projectId,
          expectedWorkspaceRoot: project.workspaceRoot,
          includePi: false,
          windowDays: IMPORT_WINDOW_DAYS,
        },
      });
      const providers = appAtomRegistry.get(serverEnvironment.providersValueAtom(target)) ?? [];
      const matchingInstanceIds = new Set<string>(
        providers
          .filter((provider) => provider.driver === driver)
          .map((provider) => provider.instanceId),
      );
      if (imported._tag === "Success" && imported.value.importedCount > 0) {
        await waitForAtomValue({
          registry: appAtomRegistry,
          atom: threadsAtom,
          predicate: (threads) => threads.some((thread) => !beforeIds.has(thread.id)),
          timeoutMs: IMPORTED_THREAD_TIMEOUT_MS,
        });
      }
      const thread = pickResumedThreadForPane(appAtomRegistry.get(threadsAtom), {
        driver,
        matchingInstanceIds,
        beforeIds,
      });
      if (thread !== null) {
        const ref = scopeThreadRef(target, thread.id);
        setWorkspaceView(scopedThreadKey(ref), "chat");
        void navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(ref),
        });
        announceTakeover(pane);
        return true;
      }
    }

    // Another project's transcripts are not this session's, so nothing is imported there.
    const chatRef = projectRef ?? resolvePreferredProjectForServer(readProjects(), target);
    const opened = await openServerChat({
      environmentId: target,
      driver,
      ...(chatRef ? { projectRef: chatRef } : {}),
    });
    if (!opened) {
      setError(openFailed);
      return false;
    }
    toastManager.add({
      type: "info",
      title: ko ? "새 대화로 열었어요" : "Opened a new chat",
      description: projectRef
        ? ko
          ? "가져올 기존 대화 기록이 없어 이 폴더에서 새 대화를 시작했어요."
          : "No previous transcript was found, so a new chat opened in this folder."
        : ko
          ? "이 세션의 폴더를 확인하지 못해 새 대화를 열었어요."
          : "Could not match this session's folder, so a new chat opened.",
    });
    return true;
  }

  async function resumeOverSsh(pane: DesktopTmuxPane, driver: QuickChatDriver): Promise<boolean> {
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
    try {
      return await (environmentId !== null && linked
        ? resumeOnServer(environmentId, pane, driver)
        : resumeOverSsh(pane, driver));
    } catch {
      setError(openFailed);
      return false;
    } finally {
      setResumingKey(null);
    }
  }

  return { canContinue, resumingKey, error, resumePane };
}
