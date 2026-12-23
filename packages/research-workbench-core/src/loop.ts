import type { Project } from "./model.ts";
export type OrbitState = "needs_intervention" | "running" | "resting";
export const priority = [
  "execution_anomaly",
  "condition_mismatch",
  "evidence_changed",
  "counter_reply",
  "plan_approval",
  "unreviewed_claim",
  "next_round_decision",
] as const;
export type InterventionKind = (typeof priority)[number];
export type Stage = {
  id: string;
  label: string;
  bind: "design" | "approval" | "execute" | "verify" | "review" | "custom";
};
export type OrbitNode = Stage & {
  status: "done" | "active" | "attention" | "pending";
  sublabel: string | null;
};
export interface Link {
  versionId?: string;
  claimId?: string;
  questionId?: string;
  comparisonId?: string;
  checkpointId?: string;
  panel: "compare" | "decisions" | "diff" | "approval" | "replies" | "checkpoint" | "run" | "read";
}
export type Gate = {
  severity?: "error" | "warning";
  kind: InterventionKind;
  headline: string;
  count: number;
  ctaLabel: string;
  deepLink: Link;
};
export type ResearchLoopOrbit = {
  projectId: string;
  title: string;
  roundLabel: string;
  orbitState: OrbitState;
  primary: boolean;
  sample: boolean;
  nodes: readonly OrbitNode[];
  activeNodeId: string | null;
  intervention: Gate | null;
  other: Gate[];
  lastSummary: string | null;
  updatedAt: string;
  reviewCount: number;
  destination: Link;
  waitingForTeam?: boolean;
  token?: string;
  execution?: {
    observation?: import("./execution.ts").Observation;
    environmentId: string;
    studyId: string;
    checkedAt: number;
    runId?: string;
  };
};
export const defaultNodes: Stage[] = [
  { id: "collect", label: "자료 수집", bind: "design" },
  { id: "evidence", label: "근거 확인", bind: "execute" },
  { id: "compare", label: "조건 비교", bind: "verify" },
  { id: "decide", label: "판단 · 공유", bind: "review" },
];
export const freshWindowMs = 5 * 60 * 1000;
export function recentExecution(checked: number | undefined, now: number) {
  return checked !== undefined && checked > 0 && checked <= now && now - checked <= freshWindowMs;
}
export function nextStageId(stages: readonly Pick<Stage, "id">[]) {
  if (stages.length >= 8) return null;
  const taken = new Set(stages.map((s) => s.id));
  for (let n = 1; n <= 8; n++) if (!taken.has("extra-" + n)) return "extra-" + n;
  return null;
}
export function parseNodes(input: unknown): Stage[] | null {
  if (!Array.isArray(input) || input.length < 4 || input.length > 8) return null;
  const result: Stage[] = [];
  for (const entry of input) {
    if (
      !entry ||
      typeof entry.id !== "string" ||
      !/^[a-z0-9_-]{1,64}$/iu.test(entry.id) ||
      result.some((s) => s.id === entry.id) ||
      typeof entry.label !== "string" ||
      !entry.label.trim() ||
      entry.label.length > 36
    )
      return null;
    if ((defaultNodes.find((s) => s.id === entry.id)?.bind ?? "custom") !== entry.bind) return null;
    result.push({ id: entry.id, label: entry.label.trim(), bind: entry.bind });
  }
  return defaultNodes.every((s) => result.some((n) => n.id === s.id)) ? result : null;
}
export type Issue = Omit<Link, "panel"> & {
  kind:
    | "condition_mismatch"
    | "evidence_changed"
    | "counter_reply"
    | "unreviewed_claim"
    | "next_round_decision";
  claimId: string;
  versionId: string;
  detail?: string;
};
export type ReviewSummary = {
  versionId: string;
  seq: number;
  checkpointId: string;
  claimCount: number;
  evidenceCount: number;
  comparisonCount: number;
  issues: Issue[];
};
export const reasons = {
  condition_mismatch: "비교 조건 확인",
  evidence_changed: "근거 변경",
  counter_reply: "동료 반론",
  unreviewed_claim: "검토 대기",
  next_round_decision: "미해결 질문",
};
function gate(issue: Issue, count: number): Gate {
  const { kind, detail, ...target } = issue;
  const actions = {
    condition_mismatch: ["compare", "조건 비교 열기"],
    evidence_changed: ["diff", "변경 내용 보기"],
    counter_reply: ["replies", "반론 확인"],
    unreviewed_claim: ["decisions", "판단 남기기"],
    next_round_decision: ["replies", "질문 확인"],
  } as const;
  const [panel, ctaLabel] = actions[kind];
  const headline =
    kind === "counter_reply"
      ? "동료 반론 " + count + "건 미해소"
      : kind === "unreviewed_claim"
        ? "미검토 주장 " + count + "건"
        : kind === "condition_mismatch"
          ? "비교 조건 " + (detail || "확인 필요")
          : reasons[kind] + (detail ? " · " + detail : "");
  return {
    kind,
    headline,
    count,
    ctaLabel,
    deepLink: { ...target, panel: kind === "evidence_changed" && !detail ? "decisions" : panel },
  };
}
export function reviewOrbit(
  p: Pick<Project, "id" | "name" | "sample" | "primary" | "updated" | "goal" | "stages">,
  data: ReviewSummary,
): ResearchLoopOrbit {
  const { issues, seq, checkpointId, versionId, claimCount, evidenceCount, comparisonCount } = data;
  const groups = priority.flatMap((kind) => {
    const matches = issues.filter((s) => s.kind === kind);
    return matches[0] ? [gate(matches[0], matches.length)] : [];
  });
  const intervention = groups.shift() ?? null;
  const activeNodeId =
    intervention?.kind === "condition_mismatch"
      ? "compare"
      : intervention?.kind === "evidence_changed"
        ? "evidence"
        : intervention
          ? "decide"
          : checkpointId
            ? null
            : !claimCount
              ? "collect"
              : !evidenceCount
                ? "evidence"
                : "decide";
  const stages = parseNodes(p.stages) ?? defaultNodes;
  const nodes = stages.map((stage): OrbitNode => {
    const current = stage.id === activeNodeId;
    const done =
      stage.id === "collect" ||
      (stage.id === "evidence" && evidenceCount > 0) ||
      (stage.id === "compare" && comparisonCount > 0) ||
      (stage.id === "decide" && !!checkpointId);
    return {
      ...stage,
      status: current ? (intervention ? "attention" : "active") : done ? "done" : "pending",
      sublabel: null,
    };
  });
  const destination: Link =
    intervention?.deepLink ??
    (checkpointId
      ? { versionId, checkpointId, panel: "checkpoint" }
      : { versionId, panel: "read" });
  return {
    projectId: p.id,
    title: p.name,
    roundLabel: "v" + seq,
    primary: p.primary,
    sample: p.sample,
    orbitState: intervention ? "needs_intervention" : "resting",
    nodes,
    activeNodeId,
    intervention,
    other: groups,
    updatedAt: p.updated,
    reviewCount: new Set(issues.map((i) => i.claimId)).size,
    destination,
    lastSummary: checkpointId
      ? "스냅샷을 저장했습니다"
      : claimCount
        ? "주장 " + claimCount + "개 · 근거 " + evidenceCount + "개"
        : p.goal || "검토할 문장을 선택해 주세요",
  };
}
export function rankOrbits(a: ResearchLoopOrbit, b: ResearchLoopOrbit) {
  const rank = (x: ResearchLoopOrbit) =>
    x.intervention
      ? priority.indexOf(x.intervention.kind)
      : x.orbitState === "running"
        ? priority.length
        : priority.length + 1;
  return (
    Number(a.sample) - Number(b.sample) ||
    rank(a) - rank(b) ||
    Number(b.primary) - Number(a.primary) ||
    b.updatedAt.localeCompare(a.updatedAt)
  );
}
