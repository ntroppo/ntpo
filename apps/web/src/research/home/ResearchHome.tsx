import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { useHomeModel } from "./useHomeModel";
import { PastResearch } from "./PastResearch";
import { startInChat } from "~/hooks/useStartChatNew";
import { HomeOverview, HomeTaskSection } from "./HomeOverview";
import { studyTask, visibleTasks, onHome, type TaskFilter } from "./homeTasks";
import { StudyComparison } from "./StudyComparison";
import { ChatVisibilityItem, HomeLayout, readLayout } from "./HomeLayout";
import { studyDraft, initialSetup } from "../study/setupDraft";
import { studyKey } from "../study/studyNavigation";
import { scopedThreadKey, scopeProjectRef, scopeThreadRef } from "@ntpo/client-runtime/environment";

import { emptyQuestion, lastTarget, questionDraft, questionKey } from "./questionDraft";
import { draftFailed } from "../localDraft";
import { RegistryContext, useAtom, useAtomValue } from "@effect/atom-react";
import { useContext, useRef, useState } from "react";
import { openCommandPalette } from "~/commandPaletteBus";
import { useComposerDraftStore } from "~/composerDraftStore";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { useHomeRailDestination } from "~/components/sidebar/homeReturnThread";
import {
  ArrowRightIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  CompassIcon,
  EllipsisIcon,
  FolderIcon,
  FolderPlusIcon,
  MessageSquareIcon,
  XIcon,
} from "~/components/solar";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuGroup,
  MenuGroupLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuItem,
} from "~/components/ui/menu";
import { SidebarInset } from "~/components/ui/sidebar";
import { Textarea } from "~/components/ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { isElectron } from "~/env";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useScratchProject } from "~/hooks/useScratchProject";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { Link, useNavigate } from "@tanstack/react-router";
import { buildThreadRouteParams } from "~/threadRoutes";
import type { ScopedThreadRef } from "@ntpo/contracts";
import { rightPanelSheetQuery } from "~/rightPanelLayout";
import { useRightPanelStore } from "~/rightPanelStore";
import { chatTasks } from "./homeChats";
import { useEnvironmentIdentities, usePrimaryEnvironmentId } from "~/state/environments";
import { projectDraft, homeProjectKey as key } from "./homeProject";
import { ProjectIntake } from "../intake/ProjectIntake";
import { useOpenStudy } from "./useOpenStudy";
import { useResearchLocale } from "../i18n";
import { OpenWorkspaces } from "../shell/OpenWorkspaces";
import { WorkspaceStatus } from "../shell/WorkspaceStatus";
import { setWorkspaceView } from "../shell/workspaceView";
import { useLoopBridge } from "./useLoopBridge";
import { ResearchLoopHome } from "./ResearchLoopHome";
import { refreshOrbits } from "./useUnifiedOrbits";
import { useHomeLaunch } from "./useHomeLaunch";
import { StudyRetryText } from "./StudyLoadStrips";
import { formatStudyLoadFailure, lastCheckedLabel, useHomeStudies } from "./useHomeStudies";
import {
  HypothesisInterviewStage,
  useHypothesisInterview,
  type InterviewHandoff,
} from "./HypothesisInterviewStage";
import { sendWhenOpened } from "./autoSend";
import { morphInterview } from "./interviewTransition";

const copy = {
  ko: {
    home: "홈",
    workspace: "작업 공간",
    general: "일반 작업",
    guided: "연구 설계",
    task: "무엇을 도와드릴까요?",
    taskHint: "질문이나 할 일을 적어 주세요.",
    resume: "이어서 대화",
    chat: "빠른 대화 열기",
    layoutEdit: "홈 구성 바꾸기",
    layoutClose: "홈 구성 닫기",
    add: "프로젝트 추가",
    question: "무엇이 궁금하세요?",
    hint: "연구 질문을 적어 주세요.",
    new: "새 작업",
    next: "보내기",
    start: "인터뷰 시작",
    clear: "질문 지우기",
    scratch: "프로젝트 없이 시작",
    shortScratch: "프로젝트 없음",
    unset: "미지정",
    target: "프로젝트",
    choose: "프로젝트 선택",
    error: "대화를 열지 못했어요. 프로젝트와 연결을 확인한 뒤 다시 시도해 주세요.",
    refresh: "새로고침",
    loading: "작업 확인 중…",
    current: "작업 현황",
    action: "검토 필요",
    live: "진행 중",
    other: "최근 작업",
    past: "종료한 작업",
  },
  en: {
    home: "Home",
    workspace: "Workspace",
    general: "General",
    guided: "Research",
    task: "What can I help with?",
    taskHint: "Enter a question or task.",
    resume: "Resume chat",
    chat: "Open quick chat",
    layoutEdit: "Change home layout",
    layoutClose: "Close home layout",
    add: "Add project",
    question: "What will you test?",
    hint: "Enter a research question.",
    new: "New task",
    next: "Send",
    start: "Start interview",
    clear: "Clear question",
    scratch: "Start without a project",
    shortScratch: "No project",
    unset: "None",
    target: "Project",
    choose: "Choose a project",
    error: "Could not open the chat. Check the project and connection and try again.",
    refresh: "Refresh",
    loading: "Checking work…",
    current: "Overview",
    action: "Needs review",
    live: "In progress",
    other: "Recent tasks",
    past: "Closed tasks",
  },
};

export function ResearchHome({ onDefaultChat }: { readonly onDefaultChat: () => void }) {
  const locale = useResearchLocale();
  const t = copy[locale];
  const all = useProjects();
  const projects = all.filter((p) => !p.isScratch && p.archivedAt == null);
  const studies = useHomeStudies(all);
  const { lastComplete, entries, failures, loading, refresh } = studies;
  const hosts = new Map(useEnvironmentIdentities().map((h) => [h.environmentId, h.label]));
  const loadError = formatStudyLoadFailure(studies.warnings, hosts, locale === "ko");
  const [layout, applyLayout] = useState(readLayout);
  const threads = useQuietThreadShells();
  const navigate = useNavigate();
  const tasks = [
    ...entries.map((row) =>
      studyTask(row, hosts.get(row.project.environmentId) ?? row.project.environmentId),
    ),
    ...(layout.showChats ? chatTasks(threads, all, hosts) : []),
  ];
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const createThread = useNewThreadHandler();
  const open = useOpenStudy(createThread);
  const routing = useLoopBridge(entries, loading, lastComplete, failures, open, setErrorMessage);
  const unified = Boolean(window.reviewBridge);
  useHomeLaunch({
    projects: all,
    loading: loading || routing === "pending",
    blocked:
      unified ||
      routing === "opening" ||
      failures > 0 ||
      tasks.some((task) => task.group === "action" && onHome(task)),
  });

  const registry = useContext(RegistryContext);
  const createChat = startInChat(createThread);
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const primary = usePrimaryEnvironmentId();
  const scratchRaw = scratchEnvironmentId(primary);
  const [resolvedScratch, setResolvedScratch] = useState<{
    readonly primary: typeof primary;
    readonly id: typeof scratchRaw;
  }>({ primary, id: scratchRaw });
  if (resolvedScratch.primary !== primary) {
    setResolvedScratch({ primary, id: scratchRaw });
  } else if (scratchRaw !== null && resolvedScratch.id !== scratchRaw) {
    setResolvedScratch({ primary, id: scratchRaw });
  }
  const scratch = scratchRaw ?? (resolvedScratch.primary === primary ? resolvedScratch.id : null);
  const [selection, setSelection] = useAtom(projectDraft);
  const [remembered] = useState(lastTarget);
  const scratchKey = scratch ? "scratch:" + scratch : "";
  const restored =
    remembered && projects.some((p) => key(p) === remembered)
      ? remembered
      : scratch && remembered === scratchKey
        ? "scratch"
        : null;
  const selected =
    selection ??
    restored ??
    (projects.length === 1 && projects[0] ? key(projects[0]) : scratch ? "scratch" : "");
  const chosen = projects.find((p) => key(p) === selected);
  const titles = new Set<string>();
  const duplicates = new Set<string>();
  for (const project of projects) {
    if (titles.has(project.title)) duplicates.add(project.title);
    titles.add(project.title);
  }
  const targets = [
    ...(scratch
      ? [{ value: "scratch", label: t.scratch, icon: MessageSquareIcon, detail: null }]
      : []),
    ...projects.map((p) => ({
      value: key(p),
      label: p.title,
      icon: FolderIcon,
      detail: duplicates.has(p.title) ? p.workspaceRoot : null,
    })),
  ];
  const target = targets.find((item) => item.value === selected);
  const TargetIcon = target?.icon ?? FolderIcon;
  const addProject = () => openCommandPalette({ open: "add-project" });
  const targetKey = selected === "scratch" ? scratchKey : selected;
  const [lastTargetKey, setLastTargetKey] = useState(targetKey);
  if (targetKey !== lastTargetKey) {
    setLastTargetKey(targetKey);
    if (lastTargetKey === "" && targetKey !== "") {
      const unresolvedAtom = questionDraft("");
      const unresolved = registry.get(unresolvedAtom);
      const hasUnresolvedDraft =
        unresolved.guided !== emptyQuestion.guided ||
        unresolved.question !== emptyQuestion.question ||
        unresolved.reviewProject !== emptyQuestion.reviewProject;
      if (hasUnresolvedDraft) {
        const nextAtom = questionDraft(targetKey);
        const nextDraft = registry.get(nextAtom);
        const nextIsEmpty =
          nextDraft.guided === emptyQuestion.guided &&
          nextDraft.question === emptyQuestion.question &&
          nextDraft.reviewProject === emptyQuestion.reviewProject;
        if (nextIsEmpty) {
          registry.set(nextAtom, unresolved);
        }
        registry.set(unresolvedAtom, emptyQuestion);
      }
    }
  }
  const [draftQuestion, setQuestion] = useAtom(questionDraft(targetKey));
  const failedDraft = useAtomValue(draftFailed(questionKey(targetKey)));
  const { question, reviewProject, guided } = draftQuestion;
  const input = useRef<HTMLTextAreaElement>(null);
  const startsInterview = guided && !reviewProject;
  const mismatched = !!reviewProject && reviewProject !== selected;
  const [busy, setBusy] = useState(false);
  const environmentId = chosen?.environmentId ?? (selected === "scratch" ? scratch : null);
  const homeModel = useHomeModel({
    environmentId,
    project: chosen ?? all.find((p) => p.environmentId === environmentId && p.isScratch),
    targetKey,
    busy,
    ko: locale === "ko",
    guided: startsInterview,
  });
  const run = async (action: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      if (!(await action())) setErrorMessage((current) => current ?? t.error);
    } catch {
      setErrorMessage(t.error);
    }
    setBusy(false);
  };
  const openChat = async (ref: ScopedThreadRef) => {
    const threadKey = scopedThreadKey(ref);
    setWorkspaceView(threadKey, "chat");
    const panels = useRightPanelStore.getState();
    const panel = panels.byThreadKey[threadKey];
    // Keep the user's split and selected evidence unless it would cover the reply.
    if (panel?.maximized) panels.setMaximized(ref, false);
    if (
      panel?.isOpen &&
      window.matchMedia(rightPanelSheetQuery(panel.activeSurfaceId === "research")).matches
    ) {
      panels.close(ref);
    }
    await navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
    return true;
  };
  const interview = useHypothesisInterview(registry, locale);
  const prepareStudy = (scope: string, hypothesis = "") => {
    const atom = studyDraft(scope);
    const prev = registry.get(atom);
    if (
      prev !== initialSetup &&
      prev.question &&
      question.trim() &&
      prev.question !== question.trim()
    ) {
      setErrorMessage(
        locale === "ko"
          ? "이 프로젝트의 새 연구 초안에 이미 다른 질문이 작성되어 있어요. 먼저 확인하거나 비워주세요."
          : "This project already has another unsent study draft. Open or clear it first.",
      );
      return false;
    }
    registry.set(atom, {
      ...prev,
      question: question.trim() || prev.question,
      hypothesis: hypothesis.trim() || prev.hypothesis,
      showForm: true,
    });
    return true;
  };
  const launchWithPrompt = async (prompt: string, refinedHypothesis?: string) => {
    if (mismatched) return false;
    const selection = interview.session?.selection ?? homeModel.selection;
    if (selection) {
      const reason = homeModel.reason(selection.instanceId, selection.model);
      if (reason) {
        setErrorMessage(reason);
        return false;
      }
    }
    const project =
      chosen ?? (scratch && selected === "scratch" ? await openScratchProject(scratch) : null);
    if (!project || !prompt.trim()) return false;
    const draft = await createThread(scopeProjectRef(project.environmentId, project.id));
    if (!draft) return false;
    const store = useComposerDraftStore.getState();
    if (store.getComposerDraft(draft.draftId)?.prompt.trim()) {
      setErrorMessage(
        locale === "ko"
          ? "열려는 대화 입력창에 이미 보내지 않은 초안이 있어요. 먼저 확인하거나 비워주세요."
          : "That chat already has an unsent composer draft. Review or clear it first.",
      );
      return false;
    }
    const threadRef = scopeThreadRef(project.environmentId, draft.threadId);
    const threadKey = scopedThreadKey(threadRef);
    if (
      refinedHypothesis !== undefined &&
      !prepareStudy(studyKey(threadKey, project.id), refinedHypothesis)
    ) {
      return false;
    }
    const cleanPrompt = prompt.trim();
    if (selection) {
      store.setModelSelection(draft.draftId, selection, { explicit: true, replaceOptions: true });
    }
    store.setRuntimeMode(draft.draftId, homeModel.runtimeMode);
    store.setPrompt(draft.draftId, cleanPrompt);
    sendWhenOpened(draft.draftId, cleanPrompt);
    interview.close();
    setQuestion((current) => (current === draftQuestion ? emptyQuestion : current));
    setWorkspaceView(threadKey, "chat");
    return true;
  };
  const submit = () => {
    if (busy || mismatched || !question.trim()) return;
    if (!startsInterview) {
      void run(() => launchWithPrompt(question.trim()));
      return;
    }
    if (!environmentId) {
      setErrorMessage(t.error);
      return;
    }
    const model = homeModel.selection;
    if (model) {
      const reason = homeModel.reason(model.instanceId, model.model);
      if (reason) {
        setErrorMessage(reason);
        return;
      }
    }
    const topic = question.trim();
    morphInterview(() => {
      setErrorMessage(null);
      interview.begin(environmentId, topic, model, homeModel.effort, chosen?.id);
    });
  };
  const finishInterview = (handoff: InterviewHandoff) => {
    void run(() => launchWithPrompt(handoff.prompt, handoff.hypothesis));
  };
  const [statusFilter, setStatusFilter] = useState<TaskFilter>("all");
  const [search, setSearch] = useState("");
  const [editing, edit] = useState(false);
  const [archive, setArchive] = useState(false);
  const needle = search.toLowerCase().trim();
  const [scope, setScope] = useState("");
  const resetFilters = () => {
    setStatusFilter("all");
    setScope("");
    setSearch("");
  };
  const projectsWithTasks = new Set(tasks.map((row) => row.project));
  const machines = new Set(tasks.map((row) => row.project.environmentId));
  const choices = [
    ...(machines.size > 1
      ? Array.from(machines, (id) => ({
          value: "host:" + id,
          label: hosts.get(id) ?? id,
          detail: locale === "ko" ? "장비" : "Machine",
        }))
      : []),
    ...Array.from(projectsWithTasks, (p) => ({
      value: "project:" + key(p),
      label: p.title,
      detail: hosts.get(p.environmentId) ?? p.environmentId,
    })),
  ].sort(
    (a, b) =>
      Number(b.value.startsWith("host:")) - Number(a.value.startsWith("host:")) ||
      a.label.localeCompare(b.label) ||
      a.detail.localeCompare(b.detail),
  );
  const filter = choices.length > 0 ? choices.find((c) => c.value === scope) : undefined;
  const results = visibleTasks(tasks, archive, filter?.value ?? "", needle, layout.hidePast);
  const displayed = results.filter(
    (task) =>
      statusFilter === "all" || (statusFilter === "action" ? task.group === "action" : task.live),
  );
  const hasWork = tasks.some((task) => task.group !== "past" && onHome(task));
  const showOverview = tasks.length > 0 || !!search || archive || statusFilter !== "all";
  const targetMenu = targets.length ? (
    <Menu>
      <MenuTrigger
        disabled={busy}
        aria-label={target ? [t.target, target.label].join(", ") : t.choose}
        render={
          <Button
            type="button"
            variant="ghost"
            size="compact"
            className="group h-8 min-w-0 max-w-64 shrink"
          />
        }
      >
        <TargetIcon aria-hidden className="hidden size-4 @xs/composer:block" />
        {target?.value === "scratch" ? (
          <span className="min-w-0 truncate text-sm">
            <span className="@min-[17rem]/composer:hidden">{t.unset}</span>
            <span className="hidden @min-[17rem]/composer:inline">{t.shortScratch}</span>
          </span>
        ) : (
          <span className="min-w-0 truncate text-sm">{target?.label ?? t.choose}</span>
        )}
        <ChevronDownIcon
          aria-hidden
          className="size-3.5 opacity-70 motion-safe:transition-transform group-data-popup-open:rotate-180"
        />
      </MenuTrigger>
      <MenuPopup align="start" alignOffset={-13} sideOffset={18} className="w-60">
        <MenuGroup>
          <MenuGroupLabel>{t.choose}</MenuGroupLabel>
          <MenuRadioGroup
            value={target?.value ?? ""}
            onValueChange={(value: string) => {
              const next = questionDraft(value === "scratch" ? scratchKey : value);
              const draft = registry.get(next);
              if (!draft.question.trim() && draft.guided !== guided) {
                registry.set(next, { ...draft, guided });
              }
              setSelection(value);
            }}
          >
            {targets.map(({ value, label, icon: Icon, detail }) => (
              <MenuRadioItem
                selectionStyle="check"
                closeOnClick
                key={value}
                value={value}
                label={label}
              >
                <span className="flex min-w-0 items-center gap-2 py-0.5">
                  <Icon aria-hidden />
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {label}
                    {detail && !layout.compact ? (
                      <span className="block text-sm text-muted-foreground">{detail}</span>
                    ) : null}
                  </span>
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuItem onClick={addProject}>
          <FolderPlusIcon aria-hidden />
          {t.add}
        </MenuItem>
      </MenuPopup>
    </Menu>
  ) : (
    <Button
      type="button"
      variant="ghost"
      size="compact"
      className="h-8"
      disabled={busy}
      onClick={addProject}
    >
      <FolderPlusIcon aria-hidden className="hidden size-4 @xs/composer:block" />
      <span className="text-sm">{t.add}</span>
    </Button>
  );
  const projectIntake = guided ? (
    <ProjectIntake
      projects={projects}
      selected={selected}
      hasQuestion={!!question.trim() || busy}
      occupied={(id) => !!registry.get(questionDraft(id)).question.trim()}
      onAdd={addProject}
      onDraft={(key, prompt) => {
        setSelection(key);
        registry.set(questionDraft(key), {
          guided: true,
          question: prompt,
          reviewProject: key,
        });
      }}
    />
  ) : null;
  const submitDisabled =
    busy || mismatched || !question.trim() || (!chosen && !(selected === "scratch" && scratch));
  const questionForm = (
    <section
      key="new"
      className={
        unified
          ? "space-y-3"
          : hasWork || showOverview
            ? "space-y-3 pt-4"
            : "mx-auto w-full max-w-2xl space-y-5 pt-12 md:pt-36"
      }
    >
      {!unified && (
        <h2
          className={
            hasWork
              ? "text-base font-semibold"
              : "text-center text-page font-semibold tracking-tight"
          }
        >
          {hasWork ? t.new : guided ? t.question : t.task}
        </h2>
      )}
      <form
        className="@container/composer rounded-3xl bg-card p-3 text-reading shadow-lg shadow-black/5 dark:bg-panel ring-1 ring-inset ring-foreground/15 has-[textarea:focus]:ring-foreground/40 [view-transition-name:research-topic]"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Textarea
          id="research-question"
          ref={input}
          unstyled
          className="block [&_textarea]:block [&_textarea]:min-h-12 [&_textarea]:resize-none"
          size="lg"
          aria-label={guided ? t.question : t.task}
          value={question}
          maxLength={2000}
          onChange={(e) =>
            setQuestion({
              guided,
              question: e.target.value,
              reviewProject: e.target.value.trim() ? reviewProject : null,
            })
          }
          placeholder={guided ? t.hint : t.taskHint}
          disabled={busy}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }}
        />
        <div className="flex items-center gap-1 pt-2 @max-[34rem]/composer:flex-wrap @max-3xs/composer:-mx-1 @xs/composer:gap-2">
          <div className="shrink-0 @max-[34rem]/composer:w-full">
            <ToggleGroup
              aria-label={locale === "ko" ? "작업 방식" : "Task mode"}
              size="mode"
              disabled={busy || !!reviewProject}
              value={[guided ? "research" : "general"]}
              onValueChange={([next]) => {
                if (next) setQuestion({ ...draftQuestion, guided: next === "research" });
              }}
            >
              <Toggle
                value="general"
                onClick={(event) => {
                  if (event.detail > 0) input.current?.focus();
                }}
              >
                <MessageSquareIcon aria-hidden className="size-4" />
                {t.general}
              </Toggle>
              <Toggle
                value="research"
                id={unified ? "design-study" : undefined}
                onClick={(event) => {
                  if (event.detail > 0) input.current?.focus();
                }}
              >
                <CompassIcon aria-hidden className="size-4" />
                {t.guided}
              </Toggle>
            </ToggleGroup>
          </div>
          {targetMenu}
          <div className="ml-auto flex min-w-0 items-center gap-1 @xs/composer:gap-1.5 @max-[28rem]/composer:w-full @max-[28rem]/composer:justify-end">
            {question && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost-muted"
                      size="icon"
                      className="size-8"
                      aria-label={t.clear}
                      disabled={busy}
                      onClick={() => {
                        setQuestion({ ...emptyQuestion, guided });
                        input.current?.focus();
                      }}
                    >
                      <XIcon aria-hidden className="size-4" />
                    </Button>
                  }
                />
                <TooltipPopup>{t.clear}</TooltipPopup>
              </Tooltip>
            )}
            {homeModel.picker}
            {startsInterview ? (
              <Button type="submit" size="sm" className="sm:h-8" disabled={submitDisabled}>
                <span className="text-sm @max-[17rem]/composer:sr-only">{t.start}</span>
                <ArrowRightIcon aria-hidden className="size-4" />
              </Button>
            ) : (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="submit"
                      aria-label={t.next}
                      disabled={submitDisabled}
                      className="relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-composer-send text-message-action-foreground shadow-xs outline-none hover:bg-message-action focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 pointer-coarse:after:absolute pointer-coarse:after:size-11"
                    />
                  }
                >
                  <ArrowUpIcon aria-hidden className="size-4" />
                </TooltipTrigger>
                <TooltipPopup>{t.next}</TooltipPopup>
              </Tooltip>
            )}
          </div>
        </div>
      </form>
      {startsInterview && primary && (chosen?.environmentId ?? scratch) === primary && (
        <PastResearch
          question={question}
          environmentId={primary}
          onCite={(hit) => {
            const summary = hit.text.replace(/\s+/gu, " ").trim().slice(0, 160);
            const citation = `[${hit.projectTitle} · ${hit.id}] ${summary}`;
            const next = question.trim() ? `${question.trim()}\n${citation}` : citation;
            setQuestion({ ...draftQuestion, question: next });
            input.current?.focus();
          }}
          openStudy={(hit) => {
            const row = entries.find(
              (entry) =>
                entry.project.environmentId === primary &&
                entry.project.id === hit.projectId &&
                entry.state.study?.studyId === hit.studyId &&
                !!entry.state.study.threadId,
            );
            if (!row) {
              if (!hit.threadId) return false;
              void navigate({
                to: "/$environmentId/$threadId",
                params: { environmentId: primary, threadId: hit.threadId },
              });
              return true;
            }
            void open(
              row,
              hit.runId ?? undefined,
              hit.kind === "decision" ? "decisions" : "evidence",
            );
            return true;
          }}
        />
      )}
      {(failedDraft || !!reviewProject) && (
        <p
          role={failedDraft ? "alert" : undefined}
          className={
            failedDraft
              ? "text-center text-sm text-destructive"
              : "text-center text-reading text-secondary-ink"
          }
        >
          {failedDraft
            ? locale === "ko"
              ? "질문을 이 기기에 저장하지 못했어요."
              : "Could not save the question on this device."
            : locale === "ko"
              ? "자료 발췌는 이 창에서만 유지돼요."
              : "Excerpts stay in this window."}
        </p>
      )}
      {mismatched && (
        <p className="text-center text-reading text-muted-foreground">
          {locale === "ko"
            ? "자료를 선택한 프로젝트로 돌아가거나 검토 질문을 지워 주세요."
            : "Return to the source project or clear the review question."}
        </p>
      )}
      {!unified && projectIntake && (
        <div className="flex flex-wrap justify-center gap-2">{projectIntake}</div>
      )}
    </section>
  );
  const destination = useHomeRailDestination();
  const resume =
    destination.kind === "thread" ? (
      <Link
        to="/$environmentId/$threadId"
        params={{ environmentId: destination.environmentId, threadId: destination.threadId }}
      />
    ) : destination.kind === "draft" ? (
      <Link to="/draft/$draftId" params={{ draftId: destination.draftId }} />
    ) : null;
  const refreshItem = (
    <MenuItem
      disabled={loading}
      onClick={() => {
        refresh();
        if (unified) refreshOrbits();
      }}
    >
      {loading ? t.loading : t.refresh}
    </MenuItem>
  );
  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, t.home)}
      className="h-dvh min-h-0 overflow-hidden"
    >
      <WorkspacePageHeader electron={isElectron} className="@container/home-title gap-1">
        <h1 className="sr-only">{t.workspace}</h1>
        <OpenWorkspaces
          home
          onNew={() =>
            void run(async () => {
              const project =
                chosen ??
                (scratch && selected === "scratch" ? await openScratchProject(scratch) : null);
              if (!project) {
                openCommandPalette({ open: "new-thread-in" });
                return true;
              }
              return !!(await createChat(scopeProjectRef(project.environmentId, project.id)));
            })
          }
        />
        <div className="ml-auto flex shrink-0 items-center gap-1 text-sm [-webkit-app-region:no-drag]">
          {unified ? (
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={locale === "ko" ? "홈 메뉴" : "Home menu"}
                  />
                }
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-72">
                <MenuItem
                  onClick={() => {
                    setArchive(!archive);
                    resetFilters();
                  }}
                >
                  {archive
                    ? locale === "ko"
                      ? "홈으로 돌아가기"
                      : "Back home"
                    : locale === "ko"
                      ? "보관함 열기"
                      : "Open archive"}
                </MenuItem>
                <ChatVisibilityItem layout={layout} onSave={applyLayout} />
                {choices.length > 0 && (
                  <>
                    <MenuSeparator />
                    <MenuGroup>
                      <MenuGroupLabel>
                        {locale === "ko" ? "장비 · 프로젝트" : "Devices and projects"}
                      </MenuGroupLabel>
                      <MenuRadioGroup value={filter?.value ?? ""} onValueChange={setScope}>
                        <MenuRadioItem value="">
                          {locale === "ko" ? "모두 보기" : "Show all"}
                        </MenuRadioItem>
                        {choices.map((c) => (
                          <MenuRadioItem key={c.value} value={c.value}>
                            <span className="truncate">
                              {c.label} · {c.detail}
                            </span>
                          </MenuRadioItem>
                        ))}
                      </MenuRadioGroup>
                    </MenuGroup>
                  </>
                )}
                <MenuSeparator />
                {refreshItem}
              </MenuPopup>
            </Menu>
          ) : (
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={locale === "ko" ? "홈 메뉴" : "Home menu"}
                    title={locale === "ko" ? "홈 메뉴" : "Home menu"}
                  />
                }
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem onClick={() => edit(!editing)}>
                  {editing ? t.layoutClose : t.layoutEdit}
                </MenuItem>
                {resume ? (
                  <MenuItem render={resume}>{t.resume}</MenuItem>
                ) : (
                  <MenuItem onClick={onDefaultChat}>{t.chat}</MenuItem>
                )}
                <MenuSeparator />
                {refreshItem}
              </MenuPopup>
            </Menu>
          )}
        </div>
      </WorkspacePageHeader>
      {interview.session ? (
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
          <WorkspacePageContainer className="max-w-3xl pb-12 pt-8">
            <HypothesisInterviewStage
              session={interview.session}
              locale={locale}
              launching={busy}
              onAnswer={interview.answer}
              onBack={() => morphInterview(interview.close)}
              onPrevious={interview.goBack}
              onFinalize={interview.finalize}
              onRetry={interview.retry}
              onComplete={finishInterview}
            />
          </WorkspacePageContainer>
        </div>
      ) : unified ? (
        <ResearchLoopHome
          projectIntake={projectIntake}
          entries={results.flatMap((task) => (task.kind === "study" ? [task.row] : []))}
          chats={results.flatMap((task) => (task.kind === "chat" ? [task] : []))}
          openChat={(ref) => void run(() => openChat(ref))}
          loading={loading}
          archive={archive}
          scope={filter?.label}
          reset={() => {
            resetFilters();
            setArchive(false);
          }}
          retry={() => {
            setErrorMessage(null);
            refresh();
            refreshOrbits();
          }}
          retrying={studies.retry}
          retryNow={studies.retryNow}
          error={errorMessage || loadError}
          checked={lastComplete}
          open={(row, id, panel) => void run(() => open(row, id, panel))}
          missing={() =>
            setErrorMessage(
              locale === "ko"
                ? "연구에 연결할 수 없어요. 장비 연결 상태를 확인해 주세요."
                : "Study unavailable. Check the device connection.",
            )
          }
        >
          {questionForm}
        </ResearchLoopHome>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
          <WorkspacePageContainer className="@container/home max-w-5xl gap-5 pb-10 pt-8">
            {editing && (
              <HomeLayout
                labels={t}
                layout={layout}
                onSave={(next) => {
                  applyLayout(next);
                  edit(false);
                }}
              />
            )}
            {(studies.retry || loadError) && (
              <p className="text-sm text-muted-foreground tabular-nums">
                {studies.retry && <StudyRetryText retrying={studies.retry} />}
                {loadError && (
                  <span role="alert" className="block">
                    {loadError}
                  </span>
                )}
                {lastComplete && (
                  <span className="block">{lastCheckedLabel(lastComplete, locale === "ko")}</span>
                )}
              </p>
            )}
            {errorMessage ? (
              <p role="alert" className="text-sm text-destructive">
                {errorMessage}
              </p>
            ) : null}
            {showOverview && (
              <HomeOverview
                rows={results}
                labels={t}
                choices={choices}
                scope={filter}
                onScope={setScope}
                search={search}
                onSearch={setSearch}
                filter={statusFilter}
                onFilter={setStatusFilter}
                archive={archive}
                onArchive={() => {
                  setArchive(!archive);
                  resetFilters();
                }}
                reset={resetFilters}
              />
            )}
            <StudyComparison
              entries={displayed.flatMap((task) => (task.kind === "study" ? [task.row] : []))}
              open={(row, id) => void run(() => open(row, id))}
            />
            {layout.order.map((section) => {
              if (section === "new") return questionForm;
              const rows = displayed.filter(
                (task) => (statusFilter === "live" ? "live" : task.group) === section,
              );
              return (
                <HomeTaskSection
                  key={section}
                  section={section}
                  rows={rows}
                  labels={t}
                  compact={layout.compact}
                  busy={busy}
                  open={(row, id, panel) => void run(() => open(row, id, panel))}
                  openChat={(ref) => void run(() => openChat(ref))}
                />
              );
            })}
          </WorkspacePageContainer>
        </div>
      )}
      <WorkspaceStatus environmentId={chosen?.environmentId ?? scratch ?? primary ?? null} />
    </SidebarInset>
  );
}
