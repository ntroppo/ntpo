import type { ExperimentMemoryEntry, ExperimentVerdict } from "./experimentMemoryModel";

export interface DecisionFlowNode {
  readonly id: string;
  /** Counts from 1 at the oldest decision given. */
  readonly step: number;
  readonly title: string;
  readonly verdict: ExperimentVerdict;
  readonly doNotRetry: boolean;
  readonly decision: string;
  readonly action: string | null;
  readonly outcome: string | null;
  readonly note: string | null;
  readonly serverLabel: string | null;
  readonly createdAt: string;
}

export interface DecisionFlowSummary {
  readonly total: number;
  readonly success: number;
  readonly failure: number;
  readonly hold: number;
  readonly doNotRetryCount: number;
  readonly latestTitle: string | null;
}

const textOrNull = (text: string | undefined) => text?.trim() || null;

const blocksRetry = (entry: ExperimentMemoryEntry) =>
  entry.verdict === "failure" && entry.doNotRetry;

function oldestFirst(
  entries: ReadonlyArray<ExperimentMemoryEntry>,
): ReadonlyArray<ExperimentMemoryEntry> {
  const compare = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
  return entries.toSorted((a, b) => compare(a.createdAt, b.createdAt) || compare(a.id, b.id));
}

export function buildDecisionFlowNodes(
  entries: ReadonlyArray<ExperimentMemoryEntry>,
): ReadonlyArray<DecisionFlowNode> {
  return oldestFirst(entries).map((entry, index) => {
    const title = entry.title.trim();
    return {
      id: entry.id,
      step: index + 1,
      title,
      verdict: entry.verdict,
      doNotRetry: blocksRetry(entry),
      decision: textOrNull(entry.hypothesis) ?? title,
      action: textOrNull(entry.change),
      outcome: textOrNull(entry.result),
      note: textOrNull(entry.lesson),
      serverLabel: textOrNull(entry.serverLabel),
      createdAt: entry.createdAt,
    };
  });
}

export function summarizeDecisionFlow(
  entries: ReadonlyArray<ExperimentMemoryEntry>,
): DecisionFlowSummary {
  const count = (verdict: ExperimentVerdict) =>
    entries.filter((entry) => entry.verdict === verdict).length;
  return {
    total: entries.length,
    success: count("success"),
    failure: count("failure"),
    hold: count("hold"),
    doNotRetryCount: entries.filter(blocksRetry).length,
    latestTitle: oldestFirst(entries).at(-1)?.title.trim() ?? null,
  };
}

export function decisionFlowSummaryText(summary: DecisionFlowSummary, ko: boolean): string {
  const { total, success, failure, hold } = summary;
  return ko
    ? `총 시도 ${total}건 · 개선 ${success}건 · 실패 기록 ${failure}건 · 보류 ${hold}건`
    : `${total} tried · ${success} improved · ${failure} failures · ${hold} on hold`;
}

export function describeDecisionOutcome(node: DecisionFlowNode, ko: boolean): string {
  const { action, outcome, note, verdict, doNotRetry } = node;
  if (action && outcome) return `${action} → ${outcome}`;
  if (outcome) return outcome;
  if (action) return ko ? `${action} (결과 기록 대기)` : `${action} (awaiting result)`;
  if (note) return note;
  if (verdict === "success") return ko ? "성공으로 기록됨" : "Recorded as a success";
  if (verdict === "hold") return ko ? "보류 중" : "On hold";
  if (doNotRetry) return ko ? "실패 기록 · 재시도 금지" : "Recorded as a failure · do not retry";
  return ko ? "실패 기록" : "Recorded as a failure";
}

export function decisionVerdictLabel(verdict: ExperimentVerdict, ko: boolean): string {
  if (verdict === "success") return ko ? "개선" : "Improved";
  if (verdict === "failure") return ko ? "실패 기록" : "Failure";
  return ko ? "보류" : "On hold";
}

/** Null when the saved time cannot be read. */
export function decisionDateText(createdAt: string, ko: boolean): string | null {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", { dateStyle: "medium" }).format(date);
}
