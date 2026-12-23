import type { ResearchStudyRun, ResearchStudyState, ResearchWorkspaceMode } from "@ntpo/contracts";

type StageBind = "design" | "approval" | "execute" | "verify" | "review";
export interface StudyStageItem {
  readonly id: string;
  readonly label: string;
  readonly bind: StageBind;
}
export type StageVisualStatus = "done" | "active" | "attention" | "pending";
export interface ResolvedStageNode extends StudyStageItem {
  readonly status: StageVisualStatus;
  readonly current?: boolean;
  readonly sublabel: string | null;
}

function bindingLabels(ko: boolean): Record<StageBind, string> {
  return ko
    ? {
        design: "설계",
        approval: "승인",
        execute: "실행",
        verify: "검증",
        review: "검토",
      }
    : {
        design: "Design",
        approval: "Approval",
        execute: "Run",
        verify: "Verify",
        review: "Review",
      };
}
export function shortStageLabel(stage: StudyStageItem, ko: boolean) {
  if (stage.bind === "execute") {
    if (/GPU/u.test(stage.label)) return ko ? "GPU 실험" : "GPU run";
    if (/SSH/u.test(stage.label)) return ko ? "SSH 실행" : "SSH run";
    if (/로컬|프로젝트|샌드박스|worktree|local|project|sandbox/iu.test(stage.label))
      return ko ? "로컬 실행" : "Local run";
  }
  return bindingLabels(ko)[stage.bind];
}
function stage(bind: StageBind, label: string): StudyStageItem {
  return { id: bind, bind, label };
}
function template(ko: boolean, execute: string, verify?: string): StudyStageItem[] {
  return [
    stage("design", ko ? "가설 · 설계" : "Hypothesis & design"),
    stage("approval", ko ? "계획 승인" : "Plan approval"),
    stage("execute", execute),
    ...(verify ? [stage("verify", verify)] : []),
    stage("review", ko ? "결과 검토" : "Review results"),
  ];
}
type DesignHints = {
  hypothesis: string;
  baselineCommand: string;
  experimentCommand: string;
  followUpCommand: string | null;
  workspaceMode?: ResearchWorkspaceMode;
  allowSsh?: boolean;
  sshHost?: string;
};
const gpuHint = /\b(gpu|cuda|nvidia|rocm|a100|h100|rtx|v100|l40|torch|deepspeed|vllm|triton)\b/iu;
export function deriveDefaultStages(
  state: ResearchStudyState | null,
  ko: boolean,
  draft?: DesignHints,
): StudyStageItem[] {
  const design: DesignHints | null | undefined = draft ?? state?.study;
  const targets = draft ? [] : (state?.targets ?? []).filter((t) => t.allowed);
  const mode = design?.workspaceMode;
  const remote = mode === "ssh_remote" || design?.allowSsh || targets.some((t) => t.mode === "ssh");
  const gpu = [
    design?.hypothesis,
    design?.baselineCommand,
    design?.experimentCommand,
    design?.followUpCommand,
    design?.allowSsh ? design.sshHost : null,
    ...targets.flatMap((t) => [t.label, t.sshHost]),
  ].some((t) => t && gpuHint.test(t));
  const label = () => {
    if (gpu && remote) return ko ? "원격 GPU 실험" : "Remote GPU run";
    if (gpu) return ko ? "GPU 실험" : "GPU experiment";
    if (remote) return ko ? "SSH 원격 실행" : "SSH remote run";
    if (mode === "worktree") return ko ? "로컬 실행" : "Local run";
    if (mode === "project_cwd") return ko ? "프로젝트 실행" : "Project run";
    if (mode === "sandbox") return ko ? "샌드박스 실행" : "Sandbox run";
    return ko ? "실험 실행" : "Run experiment";
  };
  return template(
    ko,
    label(),
    design?.followUpCommand?.trim() ? (ko ? "후속 검증" : "Follow-up") : undefined,
  );
}

function change(run: ResearchStudyRun | undefined, unit: string | undefined) {
  if (
    !run ||
    run.status !== "completed" ||
    (run.unit && run.unit !== unit) ||
    !run.baselineValue ||
    run.conditionValue == null
  )
    return null;
  const n = (100 * (run.conditionValue - run.baselineValue)) / Math.abs(run.baselineValue);
  if (!Number.isFinite(n)) return null;
  return (n > 0 ? "+" : "") + Number(n.toFixed(1)) + "%";
}

export function resolveStageNodes(
  stages: readonly StudyStageItem[],
  state: ResearchStudyState | null,
  drafting: boolean,
  ko: boolean,
): ResolvedStageNode[] {
  const study = state?.study;
  const active = state?.runs.find((r) =>
    ["running", "queued", "cancel_requested", "unknown"].includes(r.status),
  );
  const latest = state?.runs[0];
  const waiting = state?.questions.find((q) => q.status === "open" || q.status === "hold");
  const delta = change(latest, study?.metricUnit);
  const locate = (bind: StageBind) => {
    const index = stages.findIndex((s) => s.bind === bind);
    if (index >= 0) return index;
    const fallback =
      bind === "verify" ? ["execute", "review"] : bind === "execute" ? ["verify", "review"] : [];
    for (const other of fallback) {
      const i = stages.findIndex((s) => s.bind === other);
      if (i >= 0) return i;
    }
    return bind === "design" || bind === "approval" ? 0 : stages.length - 1;
  };
  const current = (): { index: number; status: "active" | "attention"; label: string } => {
    const at = (bind: StageBind, label: string, attention = false) => ({
      index: locate(bind),
      label,
      status: attention ? ("attention" as const) : ("active" as const),
    });
    if (!study || drafting) return at("design", ko ? "작성 중" : "Drafting");
    if (active) {
      const progress = active.liveProgress;
      const bind = progress?.currentStep === 3 ? "verify" : "execute";
      if (active.status === "unknown")
        return at(bind, ko ? "상태 확인 필요" : "Check status", true);
      if (active.status === "queued") return at(bind, ko ? "대기 중" : "Queued");
      if (active.status === "cancel_requested") return at(bind, ko ? "중지 요청" : "Stopping");
      if (progress?.reviewing) return at("review", ko ? "판정 중" : "Assessing");
      if (progress && progress.totalSamples > 1)
        return at(
          bind,
          progress.completedSamples + "/" + progress.totalSamples + (ko ? "회" : " samples"),
        );
      if (progress?.currentStep === 1) return at(bind, ko ? "기준선" : "Baseline");
      return at(bind, bind === "verify" ? (ko ? "후속" : "Follow-up") : ko ? "실험" : "Running");
    }
    if (waiting) {
      if (
        state?.latestReportId &&
        (waiting.kind === "next_step" || waiting.kind === "budget_overrun")
      )
        return at("review", ko ? "검토 · 결정 필요" : "Decision needed", true);
      return at("approval", ko ? "승인 필요" : "Approval needed", true);
    }
    if (study.status === "completed") return { index: stages.length, status: "active", label: "" };
    if (latest?.status === "failed") return at("review", ko ? "실패 확인" : "Check failure", true);
    if (latest?.status === "stopped")
      return at("review", ko ? "종료 확인" : "Check stopped run", true);
    if (state?.latestReportId || latest) return at("review", delta ?? (ko ? "검토 가능" : "Ready"));
    if (study.status === "declined") return at("approval", ko ? "거절됨" : "Declined", true);
    return at(
      "approval",
      study.status === "paused" ? (ko ? "일시 정지" : "Paused") : ko ? "대기 중" : "Waiting",
    );
  };
  const focus = current();
  return stages.map((s, i) => {
    if (
      !drafting &&
      !active &&
      s.bind === "execute" &&
      (latest?.status === "failed" || latest?.status === "stopped")
    ) {
      const failed = latest.status === "failed";
      return {
        ...s,
        current: i === focus.index,
        status: "attention",
        sublabel: failed ? (ko ? "실패" : "Failed") : ko ? "종료" : "Stopped",
      };
    }
    if (i === focus.index)
      return { ...s, current: true, status: focus.status, sublabel: focus.label };
    if (i > focus.index) return { ...s, status: "pending", sublabel: null };
    return {
      ...s,
      status: "done",
      sublabel: s.bind === "execute" ? (delta ?? (ko ? "완료" : "Done")) : null,
    };
  });
}
