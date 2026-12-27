import type {
  ResearchQuestionV2,
  ResearchStudyEntry,
  ResearchStudyRun,
  ResearchStudyState,
} from "@ntpo/contracts";
import { changeLabel, formatNum, trendOf, trendWord } from "./studyStats";

export type DecisionFlowNodeKind = "hypothesis" | "question" | "run" | "judgment";
export type DecisionFlowTone = "neutral" | "info" | "success" | "warning" | "destructive";

export interface DecisionFlowNode {
  readonly id: string;
  readonly kind: DecisionFlowNodeKind;
  readonly column: number;
  readonly timestamp: number;
  readonly badge: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly detail?: string | undefined;
  readonly tone: DecisionFlowTone;
  readonly run?: ResearchStudyRun | undefined;
  readonly question?: ResearchQuestionV2 | undefined;
  readonly entry?: ResearchStudyEntry | undefined;
  readonly upstreamIds: ReadonlyArray<string>;
  readonly downstreamIds: ReadonlyArray<string>;
}

export interface DecisionFlowEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
}

export interface DecisionFlowGraphData {
  readonly nodes: ReadonlyArray<DecisionFlowNode>;
  readonly edges: ReadonlyArray<DecisionFlowEdge>;
  readonly stats: {
    readonly decisions: number;
    readonly runs: number;
    readonly improved: number;
    readonly recordedJudgments: number;
  };
}

const JUDGMENT_KINDS = new Set<ResearchStudyEntry["kind"]>([
  "branch",
  "keep",
  "revise",
  "defer",
  "finish",
  "observation",
  "note",
  "checkpoint",
]);

function questionKindLabel(kind: ResearchQuestionV2["kind"], ko: boolean): string {
  switch (kind) {
    case "plan_approval":
      return ko ? "계획 승인" : "Plan approval";
    case "direction_change":
      return ko ? "방향 변경" : "Direction change";
    case "budget_overrun":
      return ko ? "예산 검토" : "Budget review";
    case "replication_request":
      return ko ? "재현 요청" : "Replication";
    case "next_step":
      return ko ? "다음 단계" : "Next step";
  }
}

function questionStatusLabel(status: ResearchQuestionV2["status"], ko: boolean): string {
  switch (status) {
    case "confirmed":
      return ko ? "확정" : "Confirmed";
    case "open":
      return ko ? "결정 대기" : "Pending";
    case "hold":
      return ko ? "보류" : "On hold";
    case "declined":
      return ko ? "거절" : "Declined";
    case "superseded":
      return ko ? "대체됨" : "Superseded";
  }
}

function questionTone(status: ResearchQuestionV2["status"]): DecisionFlowTone {
  if (status === "confirmed") return "info";
  if (status === "open" || status === "hold") return "warning";
  if (status === "declined") return "destructive";
  return "neutral";
}

function runStatusLabel(status: ResearchStudyRun["status"], ko: boolean): string {
  switch (status) {
    case "queued":
      return ko ? "대기 중" : "Queued";
    case "running":
      return ko ? "실행 중" : "Running";
    case "unknown":
      return ko ? "상태 미확인" : "Unknown";
    case "cancel_requested":
      return ko ? "중지 요청" : "Stopping";
    case "completed":
      return ko ? "완료" : "Completed";
    case "failed":
      return ko ? "실패" : "Failed";
    case "stopped":
      return ko ? "중단" : "Stopped";
    case "never_started":
      return ko ? "미시작" : "Not started";
  }
}

function entryBadge(kind: ResearchStudyEntry["kind"], ko: boolean): string {
  switch (kind) {
    case "branch":
      return ko ? "분기" : "Branch";
    case "keep":
      return ko ? "채택" : "Keep";
    case "revise":
      return ko ? "수정" : "Revise";
    case "defer":
      return ko ? "보류" : "Defer";
    case "finish":
      return ko ? "마무리" : "Finish";
    case "observation":
      return ko ? "관찰" : "Observation";
    case "checkpoint":
      return ko ? "체크포인트" : "Checkpoint";
    default:
      return ko ? "메모" : "Note";
  }
}

function entryTone(kind: ResearchStudyEntry["kind"]): DecisionFlowTone {
  if (kind === "keep" || kind === "finish") return "success";
  if (kind === "revise" || kind === "branch") return "info";
  if (kind === "defer") return "warning";
  return "neutral";
}

interface RawNode {
  readonly id: string;
  readonly kind: DecisionFlowNodeKind;
  readonly timestamp: number;
  readonly badge: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly detail?: string | undefined;
  readonly tone: DecisionFlowTone;
  readonly run?: ResearchStudyRun | undefined;
  readonly question?: ResearchQuestionV2 | undefined;
  readonly entry?: ResearchStudyEntry | undefined;
  readonly parentId: string | null;
  readonly edgeLabel: string;
}

function latestBefore(
  items: ReadonlyArray<{ readonly id: string; readonly timestamp: number }>,
  at: number,
): string | null {
  let picked: { readonly id: string; readonly timestamp: number } | null = null;
  for (const item of items) {
    if (item.timestamp <= at && (!picked || item.timestamp >= picked.timestamp)) {
      picked = item;
    }
  }
  return picked?.id ?? null;
}

export function buildDecisionFlow(state: ResearchStudyState, ko: boolean): DecisionFlowGraphData {
  const study = state.study;
  if (!study) {
    return {
      nodes: [],
      edges: [],
      stats: { decisions: 0, runs: 0, improved: 0, recordedJudgments: 0 },
    };
  }

  const lowerIsBetter =
    study.metricDirection === "lower_is_better"
      ? true
      : study.metricDirection === "higher_is_better"
        ? false
        : undefined;
  const directionText =
    study.metricDirection === "lower_is_better"
      ? ko
        ? "낮을수록 좋음"
        : "lower is better"
      : ko
        ? "높을수록 좋음"
        : "higher is better";

  const root: RawNode = {
    id: "hypothesis",
    kind: "hypothesis",
    timestamp: study.createdAt,
    badge: ko ? "가설" : "Hypothesis",
    title: study.hypothesis,
    subtitle: `${study.metric} (${study.metricUnit}) · ${directionText}`,
    detail: study.hypothesis,
    tone: "neutral",
    parentId: null,
    edgeLabel: "",
  };

  const questions = state.questions.toSorted((a, b) => a.createdAt - b.createdAt);
  const runs = state.runs.toSorted((a, b) => a.startedAt - b.startedAt);
  const entries = (state.journal ?? [])
    .filter((entry) => JUDGMENT_KINDS.has(entry.kind))
    .toSorted((a, b) => a.createdAt - b.createdAt);

  const runNodesMeta = runs.map((run) => ({ id: `r:${run.runId}`, timestamp: run.startedAt }));
  const questionNodesMeta = questions.map((q) => ({ id: `q:${q.id}`, timestamp: q.createdAt }));
  const entryNodesMeta = entries.map((e) => ({ id: `e:${e.entryId}`, timestamp: e.createdAt }));
  const questionIds = new Set(questions.map((q) => q.id));
  const runIds = new Set(runs.map((r) => r.runId));

  const rawNodes: RawNode[] = [root];
  let improved = 0;

  for (const q of questions) {
    const chosen = q.options.find((opt) => opt.id === q.chosenOptionId);
    const answerText = q.freeTextAnswer?.trim() || chosen?.label || "";
    const statusText = questionStatusLabel(q.status, ko);
    const kindText = questionKindLabel(q.kind, ko);
    const parentFromEntry = latestBefore(entryNodesMeta, q.createdAt);
    const parentFromRun = latestBefore(runNodesMeta, q.createdAt);
    const parentId =
      parentFromEntry && parentFromRun
        ? (entries.find((e) => `e:${e.entryId}` === parentFromEntry)?.createdAt ?? 0) >=
          (runs.find((r) => `r:${r.runId}` === parentFromRun)?.startedAt ?? 0)
          ? parentFromEntry
          : parentFromRun
        : (parentFromEntry ?? parentFromRun ?? "hypothesis");
    rawNodes.push({
      id: `q:${q.id}`,
      kind: "question",
      timestamp: q.createdAt,
      badge: kindText,
      title: answerText || q.question,
      subtitle: statusText,
      detail: answerText && answerText !== q.question ? `${q.question} · ${answerText}` : q.summary,
      tone: questionTone(q.status),
      question: q,
      parentId,
      edgeLabel:
        q.kind === "plan_approval"
          ? ko
            ? "설계 승인"
            : "Approve plan"
          : ko
            ? "후속 결정"
            : "Next decision",
    });
  }

  for (const [index, run] of runs.entries()) {
    const checks = run.checks ?? [];
    const failedCheck = checks.some((c) => c.status === "failed");
    const missingCheck = checks.some((c) => c.status === "missing");
    const unit = run.unit ?? study.metricUnit;
    const hasPair =
      run.status === "completed" &&
      run.baselineValue != null &&
      run.conditionValue != null &&
      Number.isFinite(run.baselineValue) &&
      Number.isFinite(run.conditionValue) &&
      !failedCheck &&
      !missingCheck;
    const trend = hasPair
      ? trendOf(run.baselineValue, run.conditionValue, lowerIsBetter)
      : "neutral";
    if (trend === "better") improved += 1;
    const delta = hasPair ? changeLabel(run.baselineValue, run.conditionValue, unit, ko) : null;
    const word = trendWord(trend, ko);
    const valueLine =
      run.baselineValue != null && run.conditionValue != null
        ? `${formatNum(run.baselineValue)} → ${formatNum(run.conditionValue)}${unit && unit !== "%" ? ` ${unit}` : unit}`
        : null;
    const subtitle = hasPair
      ? [valueLine, delta && word ? `${delta} · ${word}` : delta].filter(Boolean).join(" · ")
      : failedCheck
        ? ko
          ? "검사 미통과"
          : "Check failed"
        : missingCheck && run.status === "completed"
          ? ko
            ? "검사 누락"
            : "Check missing"
          : runStatusLabel(run.status, ko);
    const tone: DecisionFlowTone =
      run.status === "failed" || trend === "worse" || failedCheck
        ? "destructive"
        : trend === "better"
          ? "success"
          : run.status === "completed"
            ? "info"
            : "warning";

    const parentId = questionIds.has(run.questionId)
      ? `q:${run.questionId}`
      : (latestBefore(
          [
            ...questionNodesMeta,
            ...entryNodesMeta,
            ...runNodesMeta.filter((m) => m.id !== `r:${run.runId}`),
          ],
          run.startedAt,
        ) ?? "hypothesis");

    const passedChecks = checks.filter((c) => c.status === "passed").length;
    const checkSummary =
      checks.length > 0
        ? ko
          ? `자동 검사 ${passedChecks}/${checks.length} 통과`
          : `Checks ${passedChecks}/${checks.length} passed`
        : ko
          ? "자동 검사 기록 없음"
          : "No checks recorded";

    rawNodes.push({
      id: `r:${run.runId}`,
      kind: "run",
      timestamp: run.startedAt,
      badge: `${ko ? "실험" : "Run"} R${index + 1}`,
      title: run.conditionLabel,
      subtitle,
      detail: [valueLine, checkSummary, run.placementReason].filter(Boolean).join(" · "),
      tone,
      run,
      parentId,
      edgeLabel: ko ? "실험 실행" : "Execute",
    });
  }

  for (const entry of entries) {
    const badge = entryBadge(entry.kind, ko);
    const parentId =
      entry.runId && runIds.has(entry.runId)
        ? `r:${entry.runId}`
        : (latestBefore(
            [
              ...runNodesMeta,
              ...questionNodesMeta,
              ...entryNodesMeta.filter((m) => m.id !== `e:${entry.entryId}`),
            ],
            entry.createdAt,
          ) ?? "hypothesis");
    const edgeLabel =
      entry.kind === "branch" ? (ko ? "가설 분기" : "Branch") : ko ? "결과 판단" : "Judgment";
    rawNodes.push({
      id: `e:${entry.entryId}`,
      kind: "judgment",
      timestamp: entry.createdAt,
      badge,
      title: entry.text,
      subtitle:
        entry.source ??
        (entry.runId && runIds.has(entry.runId)
          ? (runs.find((r) => r.runId === entry.runId)?.conditionLabel ?? undefined)
          : undefined),
      detail: entry.text,
      tone: entryTone(entry.kind),
      entry,
      parentId,
      edgeLabel,
    });
  }

  const upstreamMap = new Map<string, string[]>();
  const downstreamMap = new Map<string, string[]>();
  const edges: DecisionFlowEdge[] = [];
  const rawById = new Map(rawNodes.map((n) => [n.id, n]));

  for (const node of rawNodes) {
    upstreamMap.set(node.id, []);
    downstreamMap.set(node.id, []);
  }

  for (const node of rawNodes) {
    if (!node.parentId || node.parentId === node.id || !rawById.has(node.parentId)) continue;
    upstreamMap.get(node.id)?.push(node.parentId);
    downstreamMap.get(node.parentId)?.push(node.id);
    edges.push({
      id: `${node.parentId}->${node.id}`,
      from: node.parentId,
      to: node.id,
      label: node.edgeLabel,
    });
  }

  // Compute cycle-safe causal depth so left-to-right columns always mirror cause -> effect.
  const columnMemo = new Map<string, number>();
  const visiting = new Set<string>();
  const columnOf = (id: string): number => {
    const cached = columnMemo.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const parents = upstreamMap.get(id) ?? [];
    let col = 0;
    for (const parentId of parents) {
      col = Math.max(col, columnOf(parentId) + 1);
    }
    visiting.delete(id);
    columnMemo.set(id, col);
    return col;
  };

  const nodes: DecisionFlowNode[] = rawNodes.map((node) => ({
    id: node.id,
    kind: node.kind,
    column: columnOf(node.id),
    timestamp: node.timestamp,
    badge: node.badge,
    title: node.title,
    subtitle: node.subtitle,
    detail: node.detail,
    tone: node.tone,
    run: node.run,
    question: node.question,
    entry: node.entry,
    upstreamIds: upstreamMap.get(node.id) ?? [],
    downstreamIds: downstreamMap.get(node.id) ?? [],
  }));

  return {
    nodes,
    edges,
    stats: {
      decisions: questions.length,
      runs: runs.length,
      improved,
      recordedJudgments: entries.length,
    },
  };
}

export function causalChainIds(
  graph: DecisionFlowGraphData,
  selectedId: string | null,
): ReadonlySet<string> {
  const result = new Set<string>();
  if (!selectedId) return result;
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  if (!byId.has(selectedId)) return result;

  const walk = (start: string, pick: (node: DecisionFlowNode) => ReadonlyArray<string>) => {
    const stack = [start];
    while (stack.length > 0) {
      const currentId = stack.pop();
      if (!currentId) continue;
      const node = byId.get(currentId);
      if (!node) continue;
      for (const next of pick(node)) {
        if (result.has(next)) continue;
        result.add(next);
        stack.push(next);
      }
    }
  };

  result.add(selectedId);
  walk(selectedId, (node) => node.upstreamIds);
  walk(selectedId, (node) => node.downstreamIds);
  return result;
}
