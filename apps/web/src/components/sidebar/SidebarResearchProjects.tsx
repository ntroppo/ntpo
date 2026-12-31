import { useParams } from "@tanstack/react-router";
import { useEffect, useContext, type ReactNode } from "react";
import { RegistryContext } from "@effect/atom-react";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { randomUUID } from "~/lib/utils";
import { environmentResearchClient, researchPermissionsAtom } from "~/research/environmentClient";
import { readPosition, writePosition } from "~/research/shell/readingPosition";
import { useReviews, reloadReviews } from "~/research/workbench/directory";
import { openReport } from "~/research/workbench/openReport";
import { linkedRun } from "~/research/home/mergeOrbits";
import { rowMenu, copyAction } from "~/workspaceContextMenu";
import { studyMenu } from "~/research/home/studyMenu";
import { useStudyAlerts } from "~/research/home/StudyAlerts";
import { studyTask, type StudyTask } from "~/research/home/homeTasks";
import { studyInfo } from "~/research/study/studyNavigation";
import { reportKey, useReportKey } from "~/research/shell/reportTabs";
import { useShownThreadRouteTarget } from "~/hooks/useShownThreadRouteTarget";
import { useComposerDraftStore } from "~/composerDraftStore";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { useAtomSet } from "@effect/atom-react";
import type { EnvironmentProject, EnvironmentThreadShell } from "@ntpo/client-runtime/state/models";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { cn } from "~/lib/utils";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { homeProjectKey, projectDraft } from "~/research/home/homeProject";
import {
  lastCheckedLabel,
  STUDY_RETRY_LIMIT,
  useHomeStudies,
  studyStatus,
  type HomeStudy,
} from "~/research/home/useHomeStudies";
import { useOpenStudy } from "~/research/home/useOpenStudy";
import { useResearchLocale, useResearchText } from "~/research/i18n";
import { useScratchSources, ProjectShortcuts } from "./ProjectShortcuts";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { useEnvironmentIdentities } from "~/state/environments";
import {
  canOpenTerminalWorkspaces,
  useTerminalWorkspaceLauncher,
} from "../fleet/terminalWorkspaceRequest";
import {
  Columns2Icon,
  FileTextIcon,
  LinkIcon,
  ListChecksIcon,
  ServerIcon,
  FolderPlusIcon,
  PlusIcon,
  RefreshCwIcon,
} from "../solar";
import { Button } from "../ui/button";
import { useSidebar } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useUiStateStore } from "~/uiStateStore";
import {
  conversationsOpenKey,
  listsProject,
  type ProjectConversations,
} from "./projectConversations";
import { SidebarProjectSummary } from "./SidebarProjectSummary";
import { SidebarTool } from "./SidebarTool";
import { useRemoveResearchProject } from "./useRemoveResearchProject";
import { projectFolderHints } from "~/research/home/projectFolderHint";

type ConversationSummary = Pick<
  ProjectConversations<unknown>,
  "rows" | "shownSettled" | "yours" | "working" | "unread"
>;

const viewKey = (id: string) => "sidebar:review:" + id;
type Props =
  | { studiesOnly: true }
  | {
      studiesOnly?: false;
      groups: readonly { projectKey: string; memberProjects: readonly EnvironmentProject[] }[];
      scope: readonly string[];
      onScope: (keys: readonly string[]) => void;
      onAdd: () => void;
      onProjectSettings?: ((project: EnvironmentProject) => void) | undefined;
      /** Picks which projects the list shows. */
      filter?: ReactNode;
      /** What each project's conversations ask of the reader, by `environmentId:projectId`. */
      conversations: ReadonlyMap<string, ConversationSummary>;
      renderConversations: (project: EnvironmentProject) => ReactNode;
      onMarkAllRead?: (() => void) | undefined;
    };

function useCurrentReport(threads: readonly EnvironmentThreadShell[]) {
  const { shownTarget } = useShownThreadRouteTarget();
  const draft = useComposerDraftStore((store) =>
    shownTarget?.kind === "draft" ? store.getDraftSession(shownTarget.draftId) : null,
  );
  const ref =
    shownTarget?.kind === "server"
      ? shownTarget.threadRef
      : draft
        ? (draft.promotedTo ?? scopeThreadRef(draft.environmentId, draft.threadId))
        : null;
  const projectId =
    draft?.projectId ??
    (ref
      ? threads.find(
          (thread) => thread.environmentId === ref.environmentId && thread.id === ref.threadId,
        )?.projectId
      : undefined);
  return useReportKey(ref, projectId);
}

/** The project row that conversation rows name as their parent for arrow keys. */
export const projectRowKey = (key: string) => `project:${key}`;

export function SidebarResearchProjects(props: Props) {
  const ko = useResearchLocale() === "ko";
  const text = useResearchText();
  const projects = useProjects();
  const hosts = useEnvironmentIdentities();
  const { lastComplete, entries, refresh, loading, failures, retry } = useHomeStudies(projects);
  const select = useAtomSet(projectDraft);
  const navigate = useNavigate();
  const open = useOpenStudy(useNewThreadHandler());
  const { isMobile, setOpenMobile } = useSidebar();

  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const unified = !!window.reviewBridge;
  const terminals = canOpenTerminalWorkspaces();
  const workspaces = useTerminalWorkspaceLauncher();
  const registry = useContext(RegistryContext);
  const reviews = useReviews().filter((r) => unified && !r.project.archived);
  const { projectId: reviewId } = useParams({ strict: false });

  const showReview = (projectId: string, archive = false) =>
    void run(async () => {
      await navigate({
        to: "/review/$projectId",
        params: { projectId },
        search: archive ? { intent: "archive" } : {},
      });
      return true;
    });
  const archiveLabel = ko ? "보관" : "Archive";
  const reviewLabel = ko ? "검토 열기" : "Open review";
  const title =
    props.studiesOnly && !unified ? (ko ? "작업" : "Tasks") : ko ? "프로젝트" : "Projects";
  const start = ko ? "새 작업" : "New task";
  const studies = new Map<string, HomeStudy[]>();
  for (const row of entries) {
    if (
      studyInfo(row.state).archived &&
      !["running", "queued", "unknown", "cancel_requested"].includes(studyStatus(row.state))
    )
      continue;
    const projectKey = homeProjectKey(row.project);
    const list = studies.get(projectKey) ?? [];
    list.push(row);
    studies.set(projectKey, list);
  }
  const [editing, edit] = useState<string | null>(null);
  const threads = useQuietThreadShells();
  const { canRemove, removing, removeProject } = useRemoveResearchProject({
    ko,
    projects,
    threads,
  });
  const current = useCurrentReport(threads);
  const sources = useScratchSources(ko, projects, threads, studies);
  const labels = new Map(hosts.map((host) => [host.environmentId, host.label]));
  const scopes = new Map(
    props.studiesOnly
      ? []
      : props.groups.flatMap((group) =>
          group.memberProjects.map((p) => [homeProjectKey(p), group.projectKey] as const),
        ),
  );
  const visible = projects.filter((p) => {
    const key = homeProjectKey(p);
    if (props.studiesOnly) return p.archivedAt == null && studies.has(key);
    if (props.scope.length > 0 && !props.scope.includes(scopes.get(key) ?? "")) return false;
    return (
      listsProject(p, props.conversations.get(key)) || (p.archivedAt == null && studies.has(key))
    );
  });
  const openByKey = useUiStateStore((store) => store.projectExpandedById);
  const setProjectOpen = useUiStateStore((store) => store.setProjectExpanded);
  const isOpen = (key: string) => openByKey[conversationsOpenKey(key)] === true;
  const folderHints = projectFolderHints(
    visible
      .filter((p) => !p.isScratch)
      .map((p) => ({ id: homeProjectKey(p), title: p.title, workspaceRoot: p.workspaceRoot })),
  );
  const candidates = visible.flatMap((project) =>
    (studies.get(homeProjectKey(project)) ?? []).map((row) => ({
      row,
      projectId: project.id,
      execution: { environmentId: project.environmentId, studyId: row.state.study?.studyId ?? "" },
    })),
  );
  const paired = new Map<HomeStudy, (typeof reviews)[number]>();
  const standalone = reviews.filter((review) => {
    const match = linkedRun(review.project, candidates);
    if (!match || paired.has(match.row)) return true;
    paired.set(match.row, review);
    return false;
  });
  const activePair = candidates.find(
    ({ row, execution }) =>
      current === reportKey(row.project.environmentId, row.project.id, execution.studyId),
  );
  const pairedId = activePair && paired.get(activePair.row)?.project.id;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Remember the destination after route changes, including launches from Home and restored tabs.
  useEffect(() => {
    if (!unified) return;
    if (reviewId) writePosition(viewKey(reviewId), "review");
    else if (pairedId) writePosition(viewKey(pairedId), "board");
  }, [unified, reviewId, pairedId]);
  const archiveStudy = (row: HomeStudy) =>
    void run(async () => {
      const study = row.state.study;
      const env = row.project.environmentId;
      if (!study || !registry.get(researchPermissionsAtom(env)).studyEntryAdd) return false;
      const result = await environmentResearchClient(registry, env).studyEntryAdd({
        studyId: study.studyId,
        projectId: row.project.id,
        entryId: randomUUID(),
        kind: "archive",
        text: archiveLabel,
      });
      if (result.ok) refresh();
      return result.ok;
    });
  // From every project, so filtering down to one never hides which machine it is on.
  const multipleHosts = projects.some((p) => p.environmentId !== projects[0]?.environmentId);
  const run = async (action: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      if (!(await action())) setFailed(true);
      else if (isMobile) setOpenMobile(false);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };
  useStudyAlerts(entries, loading, refresh, (row, id, question) => {
    if (!row) {
      void navigate({ to: "/" });
      return;
    }
    const review =
      question && row.state.questions.find((q) => q.id === question)?.kind === "next_step";
    void run(() => open(row, id, question ? (review ? "evidence" : "decisions") : undefined));
  });
  const begin = (project?: EnvironmentProject) =>
    void run(async () => {
      if (project) select(project.isScratch ? "scratch" : homeProjectKey(project));
      await navigate({ to: "/", hash: "research-question" });
      requestAnimationFrame(() => {
        const design = document.getElementById("design-study");
        if (design?.getAttribute("aria-pressed") === "false") design.click();
        document.getElementById("research-question")?.focus();
      });
      return true;
    });
  const statusLabel = (state: Exclude<StudyTask["status"], "empty">) => {
    if (state === "review") return ko ? "결과 검토" : "Review results";
    if (state === "plan") return ko ? "계획 승인" : "Approve plan";
    if (state === "decision") return ko ? "결정 대기" : "Decision pending";
    if (state === "queued" || state === "unknown" || state === "cancel_requested")
      return text.studyRunStatus[state];
    return text.studyStatus[state];
  };
  const listed = visible.length + (unified ? standalone.length : 0);
  return (
    <section aria-label={title} className="mx-2 min-w-0 py-1">
      <div className="group/tools flex items-center gap-0.5">
        <h2 className="flex min-h-7 items-center gap-2 px-2">
          <span className="text-sm font-medium text-sidebar-muted-foreground">{title}</span>
          <span
            aria-hidden
            className="text-xs font-normal tabular-nums text-sidebar-muted-foreground"
          >
            {listed || null}
          </span>
        </h2>
        <div className="flex-1" />
        <div className="flex items-center gap-0.5 pointer-fine:opacity-0 group-hover/tools:opacity-100 group-focus-within/tools:opacity-100">
          {projects.length > 0 && (
            <SidebarTool
              label={ko ? "작업 새로고침" : "Refresh tasks"}
              disabled={loading}
              onClick={() => {
                refresh();
                void reloadReviews().catch(() => setFailed(true));
              }}
            >
              <RefreshCwIcon />
            </SidebarTool>
          )}
          {!props.studiesOnly && props.onMarkAllRead && (
            <SidebarTool
              label={ko ? "모두 읽음으로 표시" : "Mark all as read"}
              onClick={props.onMarkAllRead}
            >
              <ListChecksIcon />
            </SidebarTool>
          )}
          {!unified && !props.studiesOnly && projects.length > 0 && (
            <SidebarTool label={ko ? "프로젝트 추가" : "Add project"} onClick={props.onAdd}>
              <FolderPlusIcon />
            </SidebarTool>
          )}
        </div>
        {!props.studiesOnly && props.filter}
        {unified ? (
          <Menu>
            <MenuTrigger
              aria-label={ko ? "연구 추가" : "Add research"}
              render={<Button size="icon-xs" variant="ghost" disabled={busy} />}
            >
              <PlusIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={() => void openReport(navigate)}>
                {ko ? "보고서 열기" : "Open report"}
              </MenuItem>
              <MenuItem onClick={() => begin()}>{ko ? "새 연구 설계" : "Design a study"}</MenuItem>
              {!props.studiesOnly && (
                <MenuItem onClick={props.onAdd}>{ko ? "프로젝트 추가" : "Add project"}</MenuItem>
              )}
            </MenuPopup>
          </Menu>
        ) : (
          <SidebarTool label={start} onClick={() => begin()} disabled={busy}>
            <PlusIcon />
          </SidebarTool>
        )}
      </div>
      <div className="space-y-0.5 pt-1">
        {standalone.map(({ project, review }) => (
          <button
            key={project.id}
            type="button"
            aria-current={reviewId === project.id ? "page" : undefined}
            data-review="directory-row"
            className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-sidebar-row-hover aria-[current=page]:bg-sidebar-row-selected"
            onClick={() => showReview(project.id)}
            {...rowMenu(project.name, [
              { label: reviewLabel, icon: "file-text", run: () => showReview(project.id) },
              { label: archiveLabel, icon: "archive", run: () => showReview(project.id, true) },
              copyAction(ko ? "제목 복사" : "Copy title", project.name),
            ])}
          >
            <FileTextIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{project.name}</span>
            {review > 0 && (
              <span className="shrink-0 text-xs text-sidebar-muted-foreground tabular-nums">
                {(ko ? "할 일 " : "To do ") + review}
              </span>
            )}
          </button>
        ))}
        {visible.map((project) => {
          const key = homeProjectKey(project);
          const folder = folderHints.get(key);
          const options = project.isScratch ? undefined : sources.get(project.environmentId);
          const rows = studies.get(key) ?? [];
          const scope = scopes.get(key);
          const active = !props.studiesOnly && scope !== undefined && props.scope.includes(scope);
          const name = project.isScratch
            ? ko
              ? "프로젝트 없음"
              : "Without project"
            : project.title;
          const host = labels.get(project.environmentId) ?? project.environmentId;
          const held = props.studiesOnly ? undefined : props.conversations.get(key);
          const expanded = props.studiesOnly || isOpen(key);
          const setOpen = (next: boolean) => setProjectOpen(conversationsOpenKey(key), next);
          const tasks = rows.map((row) => studyTask(row, host));
          const summary = (
            <SidebarProjectSummary
              project={project}
              name={name}
              folder={folder}
              host={host}
              showHost={multipleHosts}
              filtered={active}
              ko={ko}
              open={props.studiesOnly ? undefined : expanded}
              yours={(held?.yours ?? 0) + tasks.filter((task) => task.group === "action").length}
              working={!!held?.working || tasks.some((task) => task.group === "live")}
              unread={!!held?.unread}
            />
          );
          return (
            <div key={key}>
              <div
                className="group/project relative flex items-center"
                {...rowMenu(name, [
                  {
                    label: start,
                    icon: "message-square-plus",
                    disabled: busy,
                    run: () => begin(project),
                  },
                  !props.studiesOnly &&
                    scope !== undefined && {
                      label: active
                        ? ko
                          ? "전체 프로젝트 보기"
                          : "Show all projects"
                        : ko
                          ? "이 프로젝트만 보기"
                          : "Show only this project",
                      icon: "folder",
                      run: () => props.onScope(active ? [] : [scope]),
                    },
                  !!options?.length && {
                    icon: "folder",
                    label: ko ? "프로젝트에 정리" : "Organize in project",
                    run: () => {
                      setOpen(true);
                      edit(key);
                    },
                  },
                  copyAction(ko ? "프로젝트 이름 복사" : "Copy project name", name),
                  !project.isScratch &&
                    !!project.workspaceRoot &&
                    copyAction(ko ? "폴더 경로 복사" : "Copy folder path", project.workspaceRoot),
                  !project.isScratch &&
                    !props.studiesOnly &&
                    props.onProjectSettings !== undefined && {
                      label: ko ? "프로젝트 설정" : "Project settings",
                      icon: "settings",
                      run: () => props.onProjectSettings?.(project),
                    },
                  !project.isScratch && {
                    label: ko ? "프로젝트 삭제" : "Delete project",
                    icon: "trash",
                    destructive: true,
                    separatorBefore: true,
                    disabled: busy || removing || !canRemove(project.environmentId),
                    run: () =>
                      void removeProject(project, {
                        host,
                        multipleHosts,
                        onRemoved: () => {
                          if (
                            !props.studiesOnly &&
                            scope !== undefined &&
                            props.scope.includes(scope)
                          ) {
                            props.onScope(props.scope.filter((entry) => entry !== scope));
                          }
                        },
                      }),
                  },
                ])}
              >
                {!props.studiesOnly ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          size="sm"
                          variant="ghost"
                          className="min-w-0 flex-1 justify-start"
                          data-sidebar-row={projectRowKey(key)}
                          aria-expanded={expanded}
                          onClick={() => setOpen(!expanded)}
                        >
                          {summary}
                        </Button>
                      }
                    />
                    <TooltipPopup side="right">
                      {name} · {host}
                    </TooltipPopup>
                  </Tooltip>
                ) : (
                  <div className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-sm">
                    {summary}
                  </div>
                )}
                {!props.studiesOnly && !project.isScratch && (!unified || terminals) && (
                  <div className="flex items-center pointer-fine:absolute pointer-fine:right-0 pointer-fine:opacity-0 group-hover/project:static group-hover/project:opacity-100 group-focus-within/project:static group-focus-within/project:opacity-100">
                    {terminals && (
                      <SidebarTool
                        label={ko ? `${name} 워크스페이스 열기` : `Open ${name} workspace`}
                        onClick={() => {
                          workspaces.openForProject({ id: key, name: project.title });
                          if (isMobile) setOpenMobile(false);
                        }}
                      >
                        <Columns2Icon />
                      </SidebarTool>
                    )}
                    {!unified && (
                      <SidebarTool
                        label={name + " · " + start}
                        disabled={busy}
                        onClick={() => begin(project)}
                      >
                        <PlusIcon />
                      </SidebarTool>
                    )}
                  </div>
                )}
              </div>
              {expanded && !!options?.length && (
                <ProjectShortcuts
                  project={project}
                  sources={options}
                  ko={ko}
                  editing={editing === key}
                  edit={(show) => edit(show ? key : null)}
                  openStudy={open}
                  run={run}
                />
              )}
              {(expanded ? rows : []).map((row) => {
                const task = studyTask(row, host);
                const id = row.state.study?.studyId;
                const review = paired.get(row);
                const linked = review?.project.id;
                const selected =
                  (linked && reviewId === linked) ||
                  (!!id && current === reportKey(project.environmentId, project.id, id));
                const detail = [
                  review?.review ? (ko ? "검토 필요" : "Needs review") : null,
                  task.status === "empty" ? null : statusLabel(task.status),
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <Tooltip key={id ?? key}>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          data-sidebar-row={props.studiesOnly ? undefined : `study:${key}:${id}`}
                          data-sidebar-parent={props.studiesOnly ? undefined : projectRowKey(key)}
                          aria-current={selected ? "page" : undefined}
                          className={cn(
                            "flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md pr-2.5 pl-8 text-left text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default",
                            selected
                              ? "bg-sidebar-row-selected font-medium text-sidebar-foreground"
                              : "text-sidebar-foreground/90 hover:bg-sidebar-row-hover",
                          )}
                          disabled={busy}
                          {...studyMenu(
                            row,
                            ko,
                            (id, panel) => void run(() => open(row, id, panel)),
                            unified
                              ? {
                                  ...(linked ? { review: () => showReview(linked) } : {}),
                                  archive: () =>
                                    linked ? showReview(linked, true) : archiveStudy(row),
                                  archiveLabel: linked
                                    ? ko
                                      ? "보고서 보관"
                                      : "Archive report"
                                    : archiveLabel,
                                }
                              : undefined,
                          )}
                          onClick={() =>
                            linked && readPosition(viewKey(linked)) === "review"
                              ? showReview(linked)
                              : void run(() => open(row))
                          }
                        >
                          {unified &&
                            (linked ? (
                              <LinkIcon
                                aria-hidden
                                className="size-3.5 shrink-0 text-muted-foreground"
                              />
                            ) : (
                              <ServerIcon
                                aria-hidden
                                className="size-3.5 shrink-0 text-muted-foreground"
                              />
                            ))}
                          <span className="min-w-0 flex-1 truncate">{task.title}</span>
                          {review?.review || task.group === "action" || task.group === "live" ? (
                            <>
                              <span className="sr-only">{detail}</span>
                              <span
                                aria-hidden
                                className="shrink-0 text-xs text-sidebar-muted-foreground"
                              >
                                {task.group === "live" && !review?.review
                                  ? ko
                                    ? "실행 중"
                                    : "Running"
                                  : ko
                                    ? "할 일"
                                    : "To do"}
                              </span>
                            </>
                          ) : (
                            !!detail && <span className="sr-only">{detail}</span>
                          )}
                        </button>
                      }
                    />
                    <TooltipPopup side="right">
                      <span className="block max-w-72 wrap-anywhere">{task.title}</span>
                      <span className="mt-1 block max-w-72 wrap-anywhere text-xs">
                        {[detail, name, host].filter(Boolean).join(" · ")}
                      </span>
                    </TooltipPopup>
                  </Tooltip>
                );
              })}
              {!props.studiesOnly && expanded && props.renderConversations(project)}
            </div>
          );
        })}
        {!listed && !loading && (!props.studiesOnly || !unified) && (
          <Button
            size="sm"
            variant="ghost-muted"
            className="w-full justify-start"
            onClick={props.studiesOnly ? () => begin() : props.onAdd}
            disabled={busy}
          >
            {props.studiesOnly ? <FileTextIcon /> : <PlusIcon />}
            {props.studiesOnly
              ? ko
                ? "새 작업 작성"
                : "Describe a task"
              : ko
                ? "첫 프로젝트 추가"
                : "Add your first project"}
          </Button>
        )}
        {failures > 0 && (
          <p role="status" className="px-2 text-xs text-muted-foreground">
            {retry
              ? ko
                ? `일부 작업을 다시 불러오고 있어요 (${retry.attempt}/${STUDY_RETRY_LIMIT})`
                : `Loading some tasks again (${retry.attempt}/${STUDY_RETRY_LIMIT})`
              : ko
                ? "일부 작업을 불러오지 못했어요."
                : "Some tasks could not be loaded."}
            {lastComplete && (
              <span className="block text-xs text-muted-foreground">
                {lastCheckedLabel(lastComplete, ko)}
              </span>
            )}
          </p>
        )}
      </div>
      {failed && (
        <p role="alert" className="px-2 text-xs">
          {ko ? "요청한 작업을 완료하지 못했어요." : "Could not open the task."}
        </p>
      )}
    </section>
  );
}
