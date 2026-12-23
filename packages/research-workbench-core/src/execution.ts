import type { Gate, OrbitNode, ResearchLoopOrbit, Link } from "./loop.ts";
export type Observation = {
  alias: string;
  key: string;
  name: string;
  checked: number;
  state: "active" | "idle" | "ended";
  gpu: number[];
  gpuDate: string | null;
};
export interface ExecutionSnapshot {
  observation?: Observation;
  projectId: string;
  environmentId: string;
  studyId: string;
  runId: string;
  title: string;
  round: number;
  updated: string;
  checked: number;
  nodes: OrbitNode[];
  primary: boolean;
  current: string;
  status:
    | "failed"
    | "uncertain"
    | "running"
    | "stopping"
    | "queued"
    | "completed"
    | "paused"
    | "waiting";
  approval: number;
  decisions: number;
  exitCode: number | null;
}
export interface LoopBridge {
  pins?: () => Promise<{ token: string; title: string; observation?: Observation }[]>;
  pin?: (token: string, alias: string, key: string | null) => Promise<boolean>;
  save: (rows: ExecutionSnapshot[]) => Promise<boolean>;
  target: () => Promise<{
    projectId: string;
    environmentId: string;
    studyId: string;
    runId: string;
    panel: string;
  } | null>;
}
export function executionOrbit(s: ExecutionSnapshot): ResearchLoopOrbit {
  const gates: Gate[] = [];
  if (s.status === "failed" || s.status === "uncertain") {
    gates.push({
      kind: "execution_anomaly",
      severity: s.status === "failed" ? "error" : "warning",
      count: 1,
      headline:
        s.status === "uncertain"
          ? "연결 또는 실행 상태 확인 필요"
          : "실행 실패" + (s.exitCode === null ? "" : " · 종료 코드 " + s.exitCode),
      ctaLabel: "실행 기록 보기",
      deepLink: { panel: "run" },
    });
  }
  if (s.approval)
    gates.push({
      kind: "plan_approval",
      count: s.approval,
      headline: "계획 승인 대기 · 실행 조건과 예산 확인",
      ctaLabel: "계획 검토",
      deepLink: { panel: "approval" },
    });
  if (s.decisions)
    gates.push({
      kind: "next_round_decision",
      count: s.decisions,
      headline: "연구 방향 결정 필요 · " + s.decisions + "건",
      ctaLabel: "판단하기",
      deepLink: { panel: "decisions" },
    });
  const intervention = gates.shift() ?? null;
  const destination: Link = intervention?.deepLink ?? { panel: "run" };
  const current = s.nodes.find((n) => n.id === s.current);
  const active = intervention
    ? (s.nodes.find(
        (n) =>
          n.bind ===
          (intervention.kind === "execution_anomaly"
            ? "execute"
            : s.approval
              ? "approval"
              : "review"),
      ) ?? current)
    : current;
  const summaries = {
    failed: "실행 실패",
    uncertain: "상태 확인 필요",
    running: "확인 당시 실행 중",
    stopping: "중지 요청 중",
    queued: "실행 대기",
    completed: "검토 완료",
    paused: "일시 정지",
    waiting: "대기 중",
  };
  return {
    projectId: s.projectId,
    title: s.title,
    primary: s.primary,
    sample: false,
    roundLabel: "R" + s.round,
    orbitState: intervention
      ? "needs_intervention"
      : s.status === "running"
        ? "running"
        : "resting",
    nodes: s.nodes.map((n) => (intervention && n === active ? { ...n, status: "attention" } : n)),
    activeNodeId: active?.id ?? null,
    intervention,
    other: gates,
    reviewCount: s.approval + s.decisions + Number(intervention?.kind === "execution_anomaly"),
    lastSummary:
      summaries[s.status] +
      (current?.sublabel && s.status === "running" ? " · " + current.sublabel : ""),
    updatedAt: s.updated,
    destination,
    execution: {
      ...(s.observation ? { observation: s.observation } : {}),
      environmentId: s.environmentId,
      studyId: s.studyId,
      checkedAt: s.checked,
      ...(s.runId ? { runId: s.runId } : {}),
    },
  };
}
