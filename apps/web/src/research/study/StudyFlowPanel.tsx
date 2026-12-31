import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { openBoard } from "../board/openBoard";
import { runMachine } from "../home/studyActivity";
import { LiveRunMonitor } from "../board/LiveRunMonitor";
import { useRightPanelStore } from "~/rightPanelStore";
import { useSharedAction } from "./sharedAction";
import { StudyDesignPreview } from "./StudyDesignPreview";
import { SetupFooter } from "./SetupFooter";
import { StudyProposal } from "./StudyProposal";
import { chosenMetric } from "./DesignMetric";
import { StudyDesignDocument } from "./StudyDesignDocument";
import { useDesignNavigation } from "../shell/designView";
import { AiStudyDesigner } from "./AiStudyDesigner";
import { originalCommands } from "./repeats";
import { StudyTeam } from "./StudyTeam";
import { hostsFrom } from "./StudyHosts";
import type {
  ProjectId,
  ScopedThreadRef,
  ResearchCoordinatorMode,
  ResearchPlacementPolicy,
  ResearchStudyState,
  ThreadId,
} from "@ntpo/contracts";
import { StudyFiles } from "./StudyFiles";
import { useEffect, useState } from "react";
import { DraftSaveFailure, SetupDraftStatus } from "./SetupDraftStatus";
import { studyDraft, initialSetup } from "./setupDraft";
import { studySelection, studyInfo, studyKey, storeSelection } from "./studyNavigation";
import { hasSavedEntries, SavedStudyEntries, StudyJournal } from "./StudyJournal";
import { StudyMeasurements } from "./StudyMeasurements";
import { useReportSelection } from "../crit/reportSelection";
import { revisionAtom } from "../home/useHomeStudies";
import { useAtom, useAtomSet } from "@effect/atom-react";
import { cn } from "~/lib/utils";
import { StudyBudget } from "./StudyBudget";
import { ChevronDownIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { ExecutionSettings, SettingsSection } from "./StudySettings";
import {
  useRefreshResearch,
  useResearch,
  useResearchAction,
  useResearchCan,
  useResearchResource,
} from "../context";
import { useResearchLocale, useResearchText } from "../i18n";
import { holdSharedTask, refreshResources } from "../resource";
import { ResearchFailureNotice } from "../ui";
import { QuestionV2Card } from "./QuestionV2Card";
import { DecisionFlowGraph } from "./DecisionFlowGraph";
import { ACTIVE_RUN } from "./decisionFlowModel";
import { reviewPending, useReviewSettings } from "./reviewSettings";
import { useNowMinute } from "~/hooks/useNowMinute";
import { appendReadingQuestion } from "../board/revealChat";
import { StudyRecord } from "./StudyRecord";
import { StudyRunRow } from "./StudyRunRow";

export function studyStateKey(projectId: ProjectId): string {
  return `study:${projectId}`;
}

const studySignature = (state: ResearchStudyState) =>
  [
    state.latestReportId ?? "",
    state.coordinator.status,
    ...state.runs.map((run) => run.runId + ":" + run.status),
    ...state.questions.map((question) => question.id + ":" + question.status),
  ].join("|");
const LOCAL_POLL_MS = 1500;
const REMOTE_POLL_MS = 5000;
const studyTones = {
  awaiting_plan: "bg-warning/10 text-warning-foreground",
  paused: "bg-warning/10 text-warning-foreground",
  running: "bg-info/10 text-info-foreground",
  completed: "bg-success/10 text-success-foreground",
  declined: "bg-muted text-muted-foreground",
};

export function StudyFlowPanel(props: {
  readonly projectId: ProjectId;
  readonly threadId?: ThreadId;
  readonly draftKey?: string;
  readonly threadRef?: ScopedThreadRef;
  readonly compact?: boolean;
  readonly board?: boolean;
  readonly document?: boolean;
  readonly boardTool?: "files" | "settings" | null;
  readonly onCloseTool?: () => void;
  readonly inline?: boolean;
  readonly interview?: React.ReactNode;
  readonly boardVisible?: boolean;
  readonly report?: React.ReactNode;
  readonly renderSections?: (
    history: React.ReactNode,
    settings: React.ReactNode,
  ) => React.ReactNode;
}) {
  const navigation = useDesignNavigation();
  const [confirmBranch, askBranch] = useState(false);
  const [localTool, tool] = useState<"files" | "settings" | null>(null);
  const tools = props.board ? props.boardTool : localTool;
  const text = useResearchText();
  const locale = useResearchLocale();
  const { calls } = useResearch();
  const refresh = useRefreshResearch();
  const canConfigure = useResearchCan("studyConfigure");
  const scope = studyKey(props.draftKey ?? props.threadId ?? "", props.projectId);
  const [selected, updateSelection] = useAtom(studySelection(scope));
  const selectStudy = (value: { id: string; run?: string } | null) =>
    updateSelection(props.draftKey ? storeSelection(scope, value) : value);
  const [chosenReport, chooseReport] = useReportSelection(props.projectId);
  const state = useResearchResource<ResearchStudyState>(
    studyStateKey(props.projectId) + (selected ? ":" + selected.id : ""),
    (c) =>
      c.studyStateGet({
        projectId: props.projectId,
        ...(selected ? { studyId: selected.id } : {}),
      }),
  );
  const setupAction = useSharedAction("setup:" + scope);
  const controlAction = useResearchAction();
  const [draft, setDraft] = useAtom(studyDraft(scope));
  const patch = (values: Partial<typeof initialSetup>) =>
    setDraft((previous) => ({ ...previous, ...values }));
  const {
    showForm,
    hypothesis,
    metric,
    metricUnit,
    metricDirection,
    baselineCommand,
    experimentCommand,
    followUpCommand,
    allowLocal,
    allowSsh,
    sshHost,
    sshConfigFile,
    budgetUnit,
    budgetCeiling,
    expiryMinutes,
    policy,
    coordinatorMode,
  } = draft;
  const ko = locale === "ko";

  const invalidate = useAtomSet(revisionAtom);
  const reloadAll = async () => {
    invalidate((n) => n + 1);
    await Promise.all([
      state.refresh(),
      refresh(`reports:${props.projectId}`),
      refresh("review:"),
      refresh(`compass:${props.projectId}`),
    ]);
  };

  const liveStudy = state.value?.study ?? null;
  const activeReport = state.value?.latestReportId;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Follow a selected study when it first publishes a report.
  useEffect(() => {
    if (!props.inline && activeReport && !chosenReport) chooseReport(activeReport);
  }, [activeReport, props.inline, chosenReport, chooseReport]);
  const reviewing = reviewPending(
    state.value,
    useReviewSettings().start,
    Date.parse(`${useNowMinute()}Z`),
  );
  const shouldPoll =
    liveStudy !== null &&
    (!props.inline || !!selected || (!!props.threadId && props.threadId === liveStudy.threadId)) &&
    (reviewing ||
      (liveStudy.coordinatorMode !== "absent" &&
        (state.value?.coordinator.status === "reconciling" ||
          (state.value?.runs ?? []).some((run) => ACTIVE_RUN.has(run.status)))));
  const pollStudyId =
    shouldPoll && !(props.inline && props.boardVisible) ? liveStudy.studyId : null;
  const activeRuns = state.value?.runs.filter((run) => ACTIVE_RUN.has(run.status)) ?? [];
  const remote = activeRuns.some((run) => run.targetMode === "ssh");
  // The server monitor already observes dispatched SSH runs and backs off on
  // disconnect. Queued commands still need a coordinator tick for dispatch.
  const waitsForReview =
    reviewing && activeRuns.length === 0 && state.value?.coordinator.status !== "reconciling";
  const observeOnly =
    waitsForReview ||
    (remote && activeRuns.every((run) => run.targetMode === "ssh" && run.status !== "queued"));
  const setStudyState = state.set;
  useEffect(() => {
    if (pollStudyId === null) return;
    return holdSharedTask(calls, `studyTick:${props.projectId}:${pollStudyId}`, () => {
      let stopped = false;
      let seen = "";
      let pending = false;
      const timer = window.setInterval(
        () => {
          if (pending) return;
          pending = true;
          const input = { projectId: props.projectId, studyId: pollStudyId };
          void (observeOnly ? calls.studyStateGet(input) : calls.studyTick(input))
            .then((res) => {
              if (stopped || !res.ok) return;
              setStudyState(res.value);
              const signature = studySignature(res.value);
              if (signature === seen) return;
              seen = signature;
              void refreshResources(calls, `reports:${props.projectId}`);
              void refreshResources(calls, "review:");
            })
            .finally(() => {
              pending = false;
            });
        },
        remote || waitsForReview ? REMOTE_POLL_MS : LOCAL_POLL_MS,
      );
      return () => {
        stopped = true;
        window.clearInterval(timer);
      };
    });
  }, [pollStudyId, calls, props.projectId, setStudyState, remote, observeOnly, waitsForReview]);

  if (state.value === null) {
    if (props.compact || props.inline) return null;
    return state.failure ? (
      <>
        <ResearchFailureNotice failure={state.failure} onRetry={() => void state.refresh()} />
        {state.failure && selected && (
          <Button size="compact" variant="outline" onClick={() => selectStudy(null)}>
            {ko ? "프로젝트의 최신 작업 열기" : "Open latest project task"}
          </Button>
        )}
      </>
    ) : (
      <p className="text-reading text-muted-foreground" role="status">
        {text.loading}
      </p>
    );
  }

  const current = state.value;
  const study = current?.study ?? null;
  if (props.compact && !study) {
    return null;
  }
  const needsSetupForm = study === null || showForm;

  const hosts = hostsFrom(sshHost);
  const invalidHosts =
    allowSsh &&
    (!hosts.length ||
      hosts.length + (allowLocal ? 1 : 0) > 8 ||
      hosts.some((h) => !/^[A-Za-z0-9][A-Za-z0-9._@:-]{0,199}$/.test(h)));
  const invalidConfig =
    allowSsh && !!sshConfigFile.trim() && !/^\/[A-Za-z0-9._/-]{1,299}$/.test(sshConfigFile.trim());
  const parsedBudget = Number(budgetCeiling);
  const parsedExpiry = Number(expiryMinutes);
  const invalidInteger = (value: number) => !Number.isSafeInteger(value) || value < 1;
  const missing = [
    [hypothesis, text.studyHypothesisLabel],
    [props.document ? chosenMetric(draft, ko) : metric, text.studyMetricLabel],
    [metricUnit, text.studyMetricUnitLabel],
    [baselineCommand, text.studyBaselineCommandLabel],
    [experimentCommand, text.studyExperimentCommandLabel],
    ...(allowSsh ? [[sshHost, text.studySshHostLabel]] : []),
  ].find(([value]) => !value?.trim())?.[1];
  const numericError = invalidInteger(parsedBudget)
    ? text.studyBudgetCeilingLabel
    : invalidInteger(parsedExpiry)
      ? text.studyExpiryLabel
      : null;
  const configurationError =
    allowSsh && (draft.workspaceMode === "worktree" || draft.workspaceMode === "project_cwd")
      ? ko
        ? "SSH 장비가 있으면 빈 샌드박스 또는 SSH 원격을 선택해 주세요."
        : "Use an empty sandbox or an SSH workspace for SSH targets."
      : draft.workspaceMode === "ssh_remote" && (!allowSsh || allowLocal)
        ? ko
          ? "SSH 원격 작업공간은 SSH 장비만 선택해 주세요."
          : "Select only SSH targets for an SSH workspace."
        : invalidHosts
          ? ko
            ? "SSH 별칭과 장비 수를 확인해 주세요. 로컬 포함 최대 8대예요."
            : "Check SSH aliases. Select up to eight machines including local."
          : invalidConfig
            ? ko
              ? "SSH 설정 파일의 절대 경로를 확인해 주세요."
              : "Check the absolute SSH config path."
            : draft.parent && !draft.reason.trim()
              ? ko
                ? "분기 이유를 입력해 주세요."
                : "Explain the branch."
              : coordinatorMode === "ssh" && !allowSsh
                ? ko
                  ? "SSH 조정기에는 SSH 장비가 필요해요."
                  : "Select an SSH target for the SSH coordinator."
                : !allowLocal && !allowSsh
                  ? ko
                    ? "실행할 장비를 하나 이상 선택해 주세요."
                    : "Choose at least one target."
                  : numericError
                    ? numericError +
                      (ko ? "에 1 이상의 정수를 입력해 주세요." : " must be a positive integer.")
                    : null;
  const issue =
    configurationError ??
    (missing ? (ko ? missing + " 항목을 입력해 주세요." : missing + " is required.") : null);
  const sampleCount = Math.max(1, Math.min(20, Number(draft.samples) || 1));
  const baseline = baselineCommand.trim();
  const experiment = experimentCommand.trim();
  const followUp = followUpCommand.trim() || null;
  const blocked =
    !!state.failure || !canConfigure || setupAction.pending || !hypothesis.trim() || !!issue;
  const submitSetup = async () => {
    if (blocked) return;
    const targets = [
      ...(allowLocal
        ? [
            {
              targetId: "local-machine",
              label: text.studyTargetLocal,
              mode: "local" as const,
              allowed: true,
            },
          ]
        : []),
      ...(allowSsh
        ? hosts.map((host, index) => ({
            targetId: "ssh-" + index,
            label: host.slice(0, 100),
            mode: "ssh" as const,
            allowed: true,
            sshHost: host,
            ...(sshConfigFile.trim() ? { sshConfigFile: sshConfigFile.trim() } : {}),
          }))
        : []),
    ];

    await setupAction.run(
      () =>
        calls.studyConfigure({
          projectId: props.projectId,
          ...(props.threadId ? { threadId: props.threadId } : {}),
          ...(draft.question.trim() ? { initialQuestion: draft.question.trim() } : {}),
          ...(draft.parent
            ? { parentStudyId: draft.parent, branchReason: draft.reason.trim() }
            : {}),
          hypothesis: hypothesis.trim(),
          metric: metric.trim(),
          metricUnit: metricUnit.trim(),
          metricDirection,
          baselineCommand: baseline,
          experimentCommand: experiment,
          ...(followUp ? { followUpCommand: followUp } : {}),
          targets,
          budgetUnit,
          budgetCeiling: parsedBudget,
          expiryMinutes: parsedExpiry,
          policy,
          coordinatorMode,
          workspaceMode: draft.workspaceMode,
          samples: sampleCount,
          locale,
        }),
      async (res) => {
        if (!res.ok) return;
        if (res.value.study) selectStudy({ id: res.value.study.studyId });
        else state.set(res.value);
        setDraft((previous) => (previous === draft ? initialSetup : previous));
        if (
          props.threadRef &&
          res.value.questions.some((q) => q.status === "open" || q.status === "hold")
        )
          openBoard(props.threadRef, true);
        await reloadAll();
      },
    );
  };

  const changePolicy = async (next: ResearchPlacementPolicy) => {
    if (!study || controlAction.pending) return;
    const res = await controlAction.run(() =>
      calls.studyPolicySet({ projectId: props.projectId, studyId: study.studyId, policy: next }),
    );
    if (res?.ok) state.set(res.value);
  };

  const changeCoordinator = async (next: ResearchCoordinatorMode) => {
    if (!study || controlAction.pending) return;
    const res = await controlAction.run(() =>
      calls.studyCoordinatorSet({
        projectId: props.projectId,
        studyId: study.studyId,
        coordinatorMode: next,
      }),
    );
    if (res?.ok) state.set(res.value);
  };

  const triggerTick = async () => {
    if (!study || controlAction.pending) return;
    const res = await controlAction.run(() =>
      calls.studyTick({ projectId: props.projectId, studyId: study.studyId }),
    );
    if (res?.ok) {
      state.set(res.value);
      await Promise.all([refresh(`reports:${props.projectId}`), refresh("review:")]);
    }
  };

  const branch = () => {
    if (!study) return;
    if (
      !confirmBranch &&
      Object.keys(initialSetup).some(
        (k) =>
          k !== "showForm" &&
          draft[k as keyof typeof draft] !== initialSetup[k as keyof typeof draft],
      )
    ) {
      askBranch(true);
      return;
    }
    askBranch(false);
    patch({
      ...initialSetup,
      showForm: true,
      question: studyInfo(current).question ?? "",
      parent: study.studyId,
      reason: studyInfo(current).decision?.text ?? "",
      hypothesis: study.hypothesis,
      metric: study.metric,
      metricChosen: true,
      metricUnit: study.metricUnit,
      metricDirection: study.metricDirection,
      ...originalCommands(study),
      workspaceMode: study.workspaceMode ?? initialSetup.workspaceMode,
      allowLocal: current.targets.some((t) => t.mode === "local"),
      allowSsh: current.targets.some((t) => t.mode === "ssh"),
      sshHost: current.targets
        .filter((t) => t.mode === "ssh")
        .map((t) => t.sshHost)
        .join(", "),
      sshConfigFile: current.targets.find((t) => t.mode === "ssh")?.sshConfigFile ?? "",
      coordinatorMode: study.coordinatorMode,
      policy: study.policy,
      budgetUnit: study.budgetUnit,
      budgetCeiling: String(study.budgetCeiling),
    });
  };
  const newFormToggle = props.compact ? null : (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => {
        patch({ showForm: !showForm });
        props.onCloseTool?.();
      }}
    >
      {text.studyNewFormToggle}
    </Button>
  );

  // The team only assigns bots to roles.
  const botEnabled = isNtpoFeatureEnabled("inAppBot");
  const setupTools = props.threadRef && !props.compact && (
    <>
      {!props.board && (
        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant={tools === "files" ? "secondary" : "ghost-muted"}
            size="compact"
            aria-expanded={tools === "files"}
            onClick={() => tool(tools === "files" ? null : "files")}
          >
            {ko ? "파일·스냅샷" : "Files & snapshots"}
          </Button>
          {botEnabled && (
            <Button
              variant={tools === "settings" ? "secondary" : "ghost-muted"}
              size="compact"
              aria-expanded={tools === "settings"}
              onClick={() => tool(tools === "settings" ? null : "settings")}
            >
              {ko ? "연구 설정" : "Study settings"}
            </Button>
          )}
        </div>
      )}
      {tools === "settings" && botEnabled && (
        <SettingsSection
          key={JSON.stringify([props.threadRef.environmentId, props.projectId, study?.studyId])}
          title={ko ? "연구팀" : "Team"}
        >
          <StudyTeam
            environmentId={props.threadRef.environmentId}
            projectId={props.projectId}
            state={current}
          />
        </SettingsSection>
      )}
      {tools === "files" && (
        <StudyFiles
          key={study?.studyId ?? "new"}
          thread={props.threadRef}
          projectId={props.projectId}
          state={current}
          draft={draft}
          restore={(values) => {
            setDraft(values);
            tool(null);
            props.onCloseTool?.();
          }}
        />
      )}
    </>
  );
  const proposal = (!props.inline || (!props.boardVisible && props.threadId)) &&
    !props.compact &&
    props.threadRef &&
    (props.threadId || needsSetupForm) && (
      <StudyProposal
        key={scope}
        scope={scope}
        projectId={props.projectId}
        threadId={props.threadId}
        threadRef={props.threadRef}
        ko={ko}
        busy={setupAction.pending}
        draft={draft}
        auto={needsSetupForm}
        apply={(values) => {
          patch({ ...values, showForm: true });
        }}
      />
    );
  if (props.document && props.threadRef && navigation && needsSetupForm) {
    return (
      <StudyDesignDocument
        scope={scope}
        thread={props.threadRef}
        draft={draft}
        patch={patch}
        busy={setupAction.pending}
        clear={() => setDraft(initialSetup)}
        discuss={navigation.refine}
        proposal={proposal}
        notices={
          <>
            {!canConfigure && <p className="text-reading">{text.noPermission}</p>}
            <ResearchFailureNotice failure={state.failure} onRetry={() => void state.refresh()} />
            <ResearchFailureNotice failure={setupAction.failure} />
          </>
        }
        review={
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submitSetup();
            }}
          >
            <SetupFooter
              document
              ko={ko}
              issue={issue}
              incomplete={!configurationError && !!missing}
              submitLabel={text.studyConfigureButton}
              targets={allowSsh ? hosts : []}
              samples={draft.samples}
              parsedBudget={parsedBudget}
              budgetUnit={budgetUnit}
              parsedExpiry={parsedExpiry}
              blocked={blocked}
            />
          </form>
        }
      />
    );
  }
  if (props.inline) {
    const interview = needsSetupForm ? props.interview : null;
    if (props.boardVisible || (navigation && navigation.view !== "chat")) return interview;
    const q = current.questions.find((item) => item.status === "open" || item.status === "hold");
    const openDraftBoard = () => {
      patch({ showForm: true });
      if (navigation) navigation.open(props.projectId, !!props.threadId);
      else if (props.threadRef) useRightPanelStore.getState().open(props.threadRef, "research");
    };
    const linked = !!selected || (props.threadId && study?.threadId === props.threadId);
    return (
      <>
        {interview}
        {proposal}
        {needsSetupForm && navigation ? null : needsSetupForm &&
          hypothesis.trim() &&
          baseline &&
          experiment ? (
          <form
            className="@container/study flex min-w-0 flex-col gap-3 rounded-lg bg-muted/30 p-3 text-sm"
            onSubmit={(event) => {
              event.preventDefault();
              void submitSetup();
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-semibold">{ko ? "설계 초안" : "Study draft"}</h4>
              <Button type="button" variant="ghost-muted" size="compact" onClick={openDraftBoard}>
                {ko ? "보드에서 보기" : "Open board"}
              </Button>
            </div>
            <StudyDesignPreview
              fields={{
                hypothesis,
                metric,
                metricUnit,
                metricDirection,
                workspaceMode: draft.workspaceMode,
              }}
              ko={ko}
            />
            <SetupFooter
              ko={ko}
              issue={issue}
              incomplete={!!missing}
              submitLabel={text.studyConfigureButton}
              targets={allowSsh ? hosts : []}
              samples={draft.samples}
              parsedBudget={parsedBudget}
              budgetUnit={budgetUnit}
              parsedExpiry={parsedExpiry}
              blocked={blocked}
            />
            <ResearchFailureNotice failure={setupAction.failure} />
          </form>
        ) : !needsSetupForm && linked && study && q ? (
          <>
            {props.threadRef && (
              <Button
                type="button"
                variant="ghost-muted"
                size="compact"
                onClick={() => {
                  if (props.threadRef) openBoard(props.threadRef, true);
                }}
              >
                {ko ? "전체 창에서 검토 · 승인" : "Review & approve in full window"}
              </Button>
            )}
            <QuestionV2Card
              key={q.id}
              scope={scope}
              inline
              projectId={props.projectId}
              studyState={current}
              question={q}
              budgetUnit={study.budgetUnit}
              onChanged={reloadAll}
            />
          </>
        ) : null}
      </>
    );
  }
  const decidingPlan =
    props.board &&
    !props.report &&
    current.questions.some(
      (question) =>
        question.kind === "plan_approval" &&
        (question.status === "open" || question.status === "hold") &&
        !current.runs.some((run) => run.questionId === question.id),
    );
  const monitoring = props.board && activeRuns.length > 0;
  const showBelow = !monitoring && !decidingPlan;
  const selectedRun = current.runs.find((run) => run.runId === selected?.run) ?? current.runs[0];
  const entries =
    study && !showForm && !props.compact && hasSavedEntries(current) ? (
      <details
        key={study.studyId}
        className="group/entries mx-auto w-full max-w-2xl min-w-0 rounded-xl border border-transparent border-t-border px-4 py-1 transition-colors duration-enter ease-legato motion-reduce:transition-none open:border-border open:bg-muted/35"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md text-base font-medium focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          {ko ? "연구 기록" : "Study history"}
          <ChevronDownIcon
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground transition-transform duration-enter ease-legato motion-reduce:transition-none group-open/entries:rotate-180"
          />
        </summary>
        <SavedStudyEntries state={current} />
      </details>
    ) : null;
  const management =
    study && !showForm && !props.compact ? (
      <StudyJournal
        hideMeasurements={!monitoring || !!props.report}
        onDraft={props.onCloseTool}
        key={JSON.stringify([scope, study.studyId, study.authorityId])}
        preferredRun={selected?.run}
        onRun={(run) => selectStudy({ id: study.studyId, run })}
        state={current}
        thread={props.threadRef}
        onBranch={() => {
          props.onCloseTool?.();
          branch();
        }}
        onOpen={(id) => selectStudy({ id })}
        onChange={(next) => {
          state.set(next);
          invalidate((n) => n + 1);
        }}
      />
    ) : null;
  const history =
    study && !showForm ? (
      <div className="grid min-w-0 gap-4">
        {!props.report && !monitoring && (props.compact || props.board) && (
          <StudyRecord key={study.studyId} state={current} />
        )}
        {current.runs.some((run) => !ACTIVE_RUN.has(run.status)) && (
          <div className="min-w-0">
            {!props.report && <h4 className="text-sm font-medium">{text.studyRunsTitle}</h4>}
            <div className="mt-3 grid gap-2">
              {current.runs
                .filter((run) => !ACTIVE_RUN.has(run.status))
                .toSorted(
                  (a, b) => Number(b.runId === selected?.run) - Number(a.runId === selected?.run),
                )
                .map((run) => (
                  <StudyRunRow
                    key={run.runId}
                    selected={run.runId === selected?.run}
                    run={run}
                    unit={study.budgetUnit}
                    onCancel={null}
                  />
                ))}
            </div>
          </div>
        )}
        {selectedRun && !props.compact && !props.report && showBelow && (
          <StudyMeasurements
            key={selectedRun.runId}
            state={current}
            run={selectedRun}
            thread={props.threadRef}
          />
        )}
      </div>
    ) : null;
  const budget = current.account && (
    <StudyBudget account={current.account} questions={current.questions} />
  );
  const settings = (
    <div lang={locale} className="grid min-w-0 wrap-anywhere break-keep">
      {study && !showForm && !props.compact && props.boardTool !== "files" && (
        <>
          <ExecutionSettings
            state={current}
            pending={controlAction.pending}
            onPolicy={changePolicy}
            onCoordinator={changeCoordinator}
            onSync={triggerTick}
          />
          {props.boardTool === "settings" && (
            <ResearchFailureNotice failure={controlAction.failure} />
          )}
          {props.board && budget}
          <SettingsSection title={ko ? "연구 관리" : "Manage study"}>
            {newFormToggle}
            {management}
          </SettingsSection>
          {!showBelow && entries}
        </>
      )}
      {setupTools}
    </div>
  );
  return (
    <section
      lang={locale}
      aria-label={text.studySetupTitle}
      className={cn(
        "@container/study flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere] [:lang(ko)]:break-keep",
        !props.board &&
          (!study || showForm) &&
          "border-t border-border/70 pt-4 text-card-foreground",
      )}
    >
      {!props.compact && (
        <ResearchFailureNotice failure={state.failure} onRetry={() => void state.refresh()} />
      )}

      {proposal}
      {confirmBranch && study && !showForm && (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
          {ko ? "작성 중인 연구 초안이 있어요." : "You have an unfinished draft."}
          <Button
            size="compact"
            variant="outline"
            onClick={() => {
              askBranch(false);
              patch({ showForm: true });
            }}
          >
            {ko ? "기존 초안 열기" : "Resume draft"}
          </Button>
          <Button size="compact" variant="ghost-muted" onClick={branch}>
            {ko ? "초안을 교체하고 분기" : "Replace draft and branch"}
          </Button>
          <Button size="compact" variant="ghost-muted" onClick={() => askBranch(false)}>
            {ko ? "취소" : "Cancel"}
          </Button>
        </div>
      )}
      {study && !showForm && (
        <div className="flex min-w-0 flex-col gap-4">
          {!props.board && (
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="min-w-0 text-section leading-snug font-semibold">
                {study.hypothesis}
              </h3>
              <span
                className={`rounded-md px-2 py-1 text-sm font-medium ${studyTones[study.status]}`}
              >
                {text.studyStatus[study.status]}
              </span>
            </div>
          )}
          {!props.board && budget}
          {current.questions
            .filter((q) => q.status === "open" || q.status === "hold")
            .map((q) => (
              <QuestionV2Card
                key={q.id}
                scope={scope}
                projectId={props.projectId}
                studyState={current}
                question={q}
                budgetUnit={study.budgetUnit}
                onChanged={reloadAll}
              />
            ))}
          {current.runs
            .filter((run) => ACTIVE_RUN.has(run.status))
            .map((run) => (
              <LiveRunMonitor
                key={run.runId}
                run={run}
                hypothesis={study.hypothesis}
                metric={study.metric}
                machine={runMachine(current, run)}
                thread={props.threadRef}
                direction={study.metricDirection}
                hasFollowUp={!!study.followUpCommand}
                unit={study.metricUnit}
                onCancel={
                  run.status === "cancel_requested" || controlAction.pending
                    ? null
                    : () =>
                        void controlAction
                          .run(() =>
                            calls.studyRunCancel({ projectId: props.projectId, runId: run.runId }),
                          )
                          .then(() => state.refresh())
                }
              />
            ))}
          {props.report}
        </div>
      )}

      {needsSetupForm && !props.compact ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submitSetup();
          }}
        >
          {(!props.board || study) && (
            <div
              className={cn(
                "flex flex-wrap items-center gap-2",
                props.board ? "justify-end" : "justify-between",
              )}
            >
              {!props.board && (
                <h3 className="mr-auto text-section font-semibold">{text.studySetupTitle}</h3>
              )}
              {study && (
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  disabled={setupAction.pending}
                  onClick={() => patch({ showForm: false })}
                >
                  {ko ? "닫기" : "Close"}
                </Button>
              )}
            </div>
          )}
          {!canConfigure ? <p className="text-reading">{text.noPermission}</p> : null}
          <AiStudyDesigner
            key={"interview:" + scope}
            threadRef={props.threadRef}
            projectKey={props.projectId}
            draft={draft}
            patch={patch}
            ko={ko}
            hideTitle={!!props.board}
            actions={
              hypothesis.trim() || baseline || experiment || followUp || draft.parent ? (
                <SetupFooter
                  ko={ko}
                  issue={issue}
                  incomplete={!configurationError && !!missing}
                  submitLabel={text.studyConfigureButton}
                  targets={allowSsh ? hosts : []}
                  samples={draft.samples}
                  parsedBudget={parsedBudget}
                  budgetUnit={budgetUnit}
                  parsedExpiry={parsedExpiry}
                  blocked={blocked}
                />
              ) : null
            }
          />
          {props.board ? (
            <DraftSaveFailure scope={scope} />
          ) : (
            <SetupDraftStatus
              key={scope}
              scope={scope}
              hasDraft={draft !== initialSetup}
              hasCommands={!!(sshHost.trim() || sshConfigFile.trim())}
              busy={setupAction.pending}
              clear={() => setDraft(initialSetup)}
            />
          )}
        </form>
      ) : null}
      <ResearchFailureNotice failure={setupAction.failure} />
      {props.renderSections ? (
        props.renderSections(history, settings)
      ) : (
        <>
          {history}
          {settings}
        </>
      )}
      {props.board && study && !showForm && showBelow && (
        <DecisionFlowGraph
          state={current}
          ko={ko}
          onChanged={(next) => {
            state.set(next);
            invalidate((n) => n + 1);
          }}
          onSelectRun={(run) => selectStudy({ id: study.studyId, run: run.runId })}
          onDraft={(prompt) => {
            if (props.threadRef) appendReadingQuestion(props.threadRef, prompt);
          }}
        />
      )}
      {showBelow && entries}
      {props.boardTool !== "settings" && <ResearchFailureNotice failure={controlAction.failure} />}
    </section>
  );
}
