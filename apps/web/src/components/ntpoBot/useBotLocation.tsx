import {
  findProjectByPath,
  inferProjectTitleFromPath,
  isScratchProject,
} from "@ntpo/client-runtime/state/projects";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import { BotHomeChange } from "./BotHomeChange";
import {
  compareNtpoBotHomeClaims,
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProjectId,
} from "@ntpo/contracts";
import { useState } from "react";
import { newProjectId } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { useProjects } from "~/state/entities";
import { useEnvironments, type EnvironmentPresentation } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { CreationComputer } from "../CreationComputer";
import { FolderIcon } from "../solar";
import { CreationFolder } from "../CreationFolder";
import { ChoiceSelect } from "../ui/choice-select";

type Target = { environmentId: EnvironmentId; projectId?: ProjectId; path?: string };
function unavailable(env: EnvironmentPresentation, plain: boolean, ko: boolean) {
  const config = env.serverConfig;
  const capabilities = config?.environment.capabilities;
  if (env.connection.phase !== "connected") return ko ? "연결 끊김" : "Disconnected";
  if (
    !capabilities?.ntpoBotProject ||
    !capabilities.ntpoBotMembers ||
    (!plain && !capabilities.ntpoBotTemplates)
  )
    return ko ? "서버 업데이트 필요" : "Update server";
  return null;
}

export function useBotLocation(
  initial: EnvironmentId,
  plain: boolean,
  enabled: boolean,
  locked: boolean,
) {
  const ko = useResearchLocale() === "ko";
  const { environments } = useEnvironments();
  const [target, setTarget] = useState<Target>({ environmentId: initial });
  const { environmentId, path, projectId } = target;
  const env = environments.find((e) => e.environmentId === environmentId);
  const claims = environments.flatMap((e) => e.serverConfig?.settings.ntpoBotHome ?? []);
  const home = claims.sort(compareNtpoBotHomeClaims).at(-1)?.environmentId;
  const needsMove = home !== undefined && home !== environmentId;
  const syncing =
    home === environmentId &&
    env?.serverConfig?.settings.ntpoBotHome?.environmentId !== environmentId;
  const machines = environments.map((e) => {
    const issue = unavailable(e, plain, ko);
    const prefix = e.entry.target._tag === "SshConnectionTarget" ? "SSH · " : "";
    const label = prefix + e.label + (issue ? " · " + issue : "");
    return { value: e.environmentId, label, disabled: !!issue };
  });
  const machine = machines.find((m) => m.value === environmentId);
  const scratch = env?.serverConfig?.scratchWorkspaceRoot;
  const local = useProjects().filter((p) => p.environmentId === environmentId);
  const projects = local.filter((p) => p.archivedAt == null && !isScratchProject(p, scratch));
  const project = projectId
    ? projects.find((p) => p.id === projectId)
    : path
      ? findProjectByPath(projects, path)
      : undefined;
  const unavailableProject = !!projectId && !project;
  const pickFolder = (next: string) => {
    const existing = findProjectByPath(local, next);
    if (isScratchProject(existing ?? { workspaceRoot: next }, scratch)) {
      setTarget({ environmentId });
    } else if (existing) {
      setTarget({ environmentId, projectId: existing.id });
    } else {
      setTarget({ environmentId, path: next });
    }
  };
  const canRegister = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const register = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const ready =
    !enabled ||
    (!needsMove &&
      !syncing &&
      !!machine &&
      !machine.disabled &&
      !unavailableProject &&
      (!path || !!project || canRegister));
  const resolve = async (): Promise<ProjectId | undefined> => {
    if (!ready)
      throw new Error(ko ? "작업 위치를 다시 선택해 주세요." : "Choose a working folder again.");
    if (!path || project) return project?.id;
    const id = newProjectId();
    const result = await register({
      environmentId,
      input: {
        projectId: id,
        title: inferProjectTitleFromPath(path),
        workspaceRoot: path,
        createWorkspaceRootIfMissing: false,
        defaultModelSelection: null,
      },
    });
    if (result._tag !== "Success") throw squashAtomCommandFailure(result);
    return id;
  };
  const folder = ko ? "작업 폴더" : "Working folder";
  const selectedPath = project?.workspaceRoot ?? path ?? scratch;
  const options = [
    ...(unavailableProject
      ? [
          {
            value: "project:" + projectId,
            label: ko ? "사용할 수 없는 프로젝트" : "Unavailable project",
            disabled: true,
          },
        ]
      : []),
    { value: "default", label: ko ? "기본 폴더" : "Default folder" },
    ...projects.map((p) => ({
      value: path && project?.id === p.id ? "custom" : "project:" + p.id,
      label: p.title + " · " + p.workspaceRoot,
    })),
    ...(path && !project ? [{ value: "custom", label: inferProjectTitleFromPath(path) }] : []),
  ];
  const fields = enabled ? (
    <>
      <div className="grid gap-3 border-t border-border pt-3">
        <CreationComputer
          value={environmentId}
          machines={machines}
          disabled={locked}
          onChange={(id) => setTarget({ environmentId: id })}
        />
        {!machine && (
          <p role="alert" className="text-sm">
            {ko
              ? "선택한 컴퓨터가 목록에서 사라졌어요. 작업할 컴퓨터를 다시 선택해 주세요."
              : "This computer is unavailable. Choose another computer."}
          </p>
        )}
        {machines.length === 1 && machine && !machine.disabled && (
          <p className="text-end text-xs text-muted-foreground">
            {ko
              ? "설정 → 연결에서 SSH 서버를 추가할 수 있어요."
              : "Add an SSH server in Settings → Connections."}
          </p>
        )}
      </div>
      {machine && !machine.disabled && (
        <div className="grid gap-2 text-sm">
          <span className="flex items-center gap-2 text-muted-foreground">
            <FolderIcon className="size-4" aria-hidden />
            {folder}
          </span>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <ChoiceSelect
              aria-label={folder}
              options={options}
              value={projectId ? "project:" + projectId : path ? "custom" : "default"}
              disabled={locked || options.length === 1}
              onValueChange={(value) => {
                if (value === "default") setTarget({ environmentId });
                else {
                  const selected = projects.find((p) => "project:" + p.id === value);
                  if (selected) setTarget({ environmentId, projectId: selected.id });
                }
              }}
            />
            <CreationFolder
              key={environmentId}
              environmentId={environmentId}
              machine={machine.label}
              initialPath={project?.workspaceRoot ?? path}
              disabled={locked}
              onPick={pickFolder}
            />
          </div>
          {unavailableProject ? (
            <p role="alert">
              {ko
                ? "선택한 프로젝트를 더 이상 사용할 수 없어요. 폴더를 다시 선택해 주세요."
                : "This project is no longer available. Choose another folder."}
            </p>
          ) : (
            <>
              <bdi
                aria-live="polite"
                dir="ltr"
                className="max-h-24 overflow-auto select-text rounded-md bg-muted/40 px-3 py-2 text-sm leading-relaxed wrap-anywhere text-foreground"
              >
                {selectedPath ??
                  (ko
                    ? "이 컴퓨터의 기본 봇 폴더를 사용해요."
                    : "Uses this computer’s default bot folder.")}
              </bdi>
              {path &&
                !project &&
                (canRegister ? (
                  <p className="text-sm text-muted-foreground">
                    {ko
                      ? "봇을 만들 때 이 폴더를 프로젝트 목록에도 추가해요."
                      : "Creating the bot will also add this folder to Projects."}
                  </p>
                ) : (
                  <p role="alert">
                    {ko ? "프로젝트를 추가할 권한이 없어요." : "No permission to add a project."}
                  </p>
                ))}
            </>
          )}
        </div>
      )}
      {needsMove && machine && !machine.disabled && (
        <BotHomeChange
          key={home + ":" + environmentId}
          locked={locked}
          environmentId={environmentId}
          from={machines.find((m) => m.value === home)?.label ?? home}
          to={machine.label}
        />
      )}
      {syncing && (
        <p role="status" className="text-sm">
          {ko ? "홈 설정 동기화 중…" : "Syncing bot home…"}
        </p>
      )}
    </>
  ) : null;
  return { environmentId, fields, resolve, ready };
}
