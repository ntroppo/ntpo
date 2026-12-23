import type { ResearchStudyState } from "@ntpo/contracts";
import { deriveDefaultStages, resolveStageNodes } from "../board/studyStages";
import { studyInfo } from "../study/studyNavigation";
import { confirmedRunning } from "./studyActivity";
import { redact } from "../../../../../packages/research-workbench-core/src/handoff.ts";
import type { ExecutionSnapshot } from "../../../../../packages/research-workbench-core/src/execution.ts";
export function studySnapshot(
  state: ResearchStudyState,
  environmentId: string,
  checked: number,
  includeArchived = false,
): ExecutionSnapshot | null {
  const { study, runs, questions } = state;
  if (!study) return null;
  const info = studyInfo(state);
  const inflight = runs.find((r) =>
    ["running", "unknown", "queued", "cancel_requested"].includes(r.status),
  );
  const latest = inflight ?? runs[0];
  const uncertain =
    inflight &&
    (inflight.status === "unknown" ||
      (inflight.status === "running" && !confirmedRunning(inflight)));
  if (!includeArchived && info.archived && !inflight) return null;
  const pending = questions.filter((q) => q.status === "open" || q.status === "hold");
  const approval = pending.filter((q) => q.kind === "plan_approval").length;
  const status: ExecutionSnapshot["status"] = uncertain
    ? "uncertain"
    : inflight?.status === "cancel_requested"
      ? "stopping"
      : inflight?.status === "queued"
        ? "queued"
        : inflight
          ? "running"
          : study.status === "completed"
            ? "completed"
            : latest?.status === "failed"
              ? "failed"
              : study.status === "paused"
                ? "paused"
                : study.status === "running" && !latest
                  ? "uncertain"
                  : "waiting";
  const nodes = resolveStageNodes(deriveDefaultStages(state, true), state, false, true);
  return {
    projectId: study.projectId,
    environmentId,
    studyId: study.studyId,
    runId: latest?.runId ?? "",
    title:
      redact(state.journal?.findLast((item) => item.kind === "title")?.text ?? "").body.slice(
        0,
        160,
      ) || "제목 없는 연구 · " + study.studyId.slice(-6),
    primary: info.pinned,
    updated: new Date(study.updatedAt ?? checked).toISOString(),
    checked,
    round: Math.max(1, runs.length + (study.status === "awaiting_plan" ? 1 : 0)),
    status,
    exitCode: latest?.exitCode ?? null,
    approval: approval || Number(study.status === "awaiting_plan" && !pending.length),
    decisions: pending.length - approval,
    nodes: nodes.map(({ id, label, bind, status, sublabel }) => ({
      id,
      label: redact(label).body,
      bind,
      status,
      sublabel,
    })),
    current: nodes.find((n) => n.current)?.id ?? "",
  };
}
