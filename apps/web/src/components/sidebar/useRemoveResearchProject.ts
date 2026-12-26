import { useRef, useState } from "react";
import { scopeProjectRef, scopeThreadRef } from "@ntpo/client-runtime/environment";
import type { EnvironmentProject, EnvironmentThreadShell } from "@ntpo/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, type EnvironmentId } from "@ntpo/contracts";
import { useComposerDraftStore } from "~/composerDraftStore";
import { releaseProjectDraftUploads } from "~/lib/composerDraftUploads";
import { readLocalApi } from "~/localApi";
import { homeProjectKey } from "~/research/home/homeProject";
import { waitForProjectRemoval } from "~/state/entities";
import { readUnloadedThreadCount } from "~/state/olderSettledShelf";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentsWithScope } from "~/state/session";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { stackedThreadToast, toastManager } from "../ui/toast";

type RemoveOptions = {
  readonly host: string;
  readonly multipleHosts: boolean;
  readonly onRemoved?: () => void;
};

function confirmationMessage(
  ko: boolean,
  project: EnvironmentProject,
  threadCount: number,
  { host, multipleHosts }: RemoveOptions,
) {
  const history = ko
    ? threadCount > 0
      ? `이 프로젝트의 대화 ${threadCount}개와 보관된 대화 기록이 함께 지워져요.`
      : "보관된 대화 기록이 함께 지워져요."
    : threadCount > 0
      ? `This permanently clears ${threadCount} conversation${threadCount === 1 ? "" : "s"} and any archived history in this project.`
      : "This permanently clears any archived conversation history in this project.";
  return [
    ko ? `"${project.title}" 프로젝트를 삭제할까요?` : `Delete project "${project.title}"?`,
    ...(project.workspaceRoot ? [`${ko ? "경로" : "Path"}: ${project.workspaceRoot}`] : []),
    ...(multipleHosts ? [`${ko ? "기기" : "Machine"}: ${host}`] : []),
    history,
    ko
      ? "실제 폴더와 파일은 삭제되지 않고, ntpo 목록에서만 제거돼요."
      : "Your files on disk are not deleted. Only this ntpo project entry is removed.",
  ].join("\n");
}

export function useRemoveResearchProject({
  ko,
  projects,
  threads,
}: {
  readonly ko: boolean;
  readonly projects: readonly EnvironmentProject[];
  readonly threads: readonly EnvironmentThreadShell[];
}) {
  const removableIds = useEnvironmentsWithScope(projects, AuthOrchestrationOperateScope);
  const deleteProject = useOrchestrationCommand(projectEnvironment.delete, {
    reportFailure: false,
  });
  const [removingProjectKey, setRemovingProjectKey] = useState<string | null>(null);
  // An open menu keeps the state of the render it came from, so the guard needs a live value.
  const pendingRef = useRef(false);
  const canRemove = (environmentId: EnvironmentId) => removableIds.has(environmentId);

  const showFailure = (project: EnvironmentProject, description: string) =>
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: ko
          ? `"${project.title}" 프로젝트를 삭제하지 못했어요.`
          : `Could not delete "${project.title}".`,
        description,
      }),
    );

  const confirmAndRemove = async (project: EnvironmentProject, options: RemoveOptions) => {
    const projectThreads = threads.filter(
      (thread) => thread.environmentId === project.environmentId && thread.projectId === project.id,
    );
    const threadCount = projectThreads.length + readUnloadedThreadCount([project], projectThreads);
    const confirmed = await readLocalApi()?.dialogs.confirm(
      confirmationMessage(ko, project, threadCount, options),
      { variant: "destructive" },
    );
    if (!confirmed) return false;

    setRemovingProjectKey(homeProjectKey(project));
    const result = await deleteProject({
      environmentId: project.environmentId,
      input: { projectId: project.id, force: true },
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        showFailure(
          project,
          error instanceof Error && error.message
            ? error.message
            : ko
              ? "잠시 후 다시 시도해 주세요."
              : "Try again in a moment.",
        );
      }
      return false;
    }

    const projectRef = scopeProjectRef(project.environmentId, project.id);
    await waitForProjectRemoval(projectRef);
    releaseProjectDraftUploads(
      projectRef,
      projectThreads.map((thread) => scopeThreadRef(thread.environmentId, thread.id)),
    );
    const draftStore = useComposerDraftStore.getState();
    const projectDraft = draftStore.getDraftThreadByProjectRef(projectRef);
    if (projectDraft) draftStore.clearDraftThread(projectDraft.draftId);
    draftStore.clearProjectDraftThreadId(projectRef);
    options.onRemoved?.();
    toastManager.add({
      type: "success",
      title: ko ? `"${project.title}" 프로젝트를 삭제했어요.` : `Deleted "${project.title}".`,
    });
    return true;
  };

  const removeProject = async (
    project: EnvironmentProject,
    options: RemoveOptions,
  ): Promise<boolean> => {
    if (project.isScratch || pendingRef.current) return false;
    if (!canRemove(project.environmentId)) {
      showFailure(
        project,
        ko
          ? "이 연결에는 프로젝트를 삭제할 권한이 없어요. 권한이 있는 링크로 다시 연결해 주세요."
          : "This connection cannot delete projects. Reconnect with a link that has permission.",
      );
      return false;
    }
    pendingRef.current = true;
    try {
      return await confirmAndRemove(project, options);
    } finally {
      pendingRef.current = false;
      setRemovingProjectKey(null);
    }
  };

  return { canRemove, removing: removingProjectKey !== null, removeProject };
}
