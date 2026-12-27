import type { ExperimentMemoryEntry, ExperimentVerdict } from "./experimentMemoryModel";

export interface ExperimentLogNode {
  readonly id: string;
  /** One-based position in the project log, oldest first. */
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

export interface ExperimentLogSummary {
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

export function buildExperimentLogTimeline(
  entries: ReadonlyArray<ExperimentMemoryEntry>,
  allEntries?: ReadonlyArray<ExperimentMemoryEntry>,
): ReadonlyArray<ExperimentLogNode> {
  const stepsById =
    allEntries && allEntries !== entries
      ? new Map(oldestFirst(allEntries).map((entry, index) => [entry.id, index + 1]))
      : undefined;
  return oldestFirst(entries).map((entry, index) => {
    const title = entry.title.trim();
    return {
      id: entry.id,
      step: stepsById?.get(entry.id) ?? index + 1,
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

export function summarizeExperimentLog(
  timeline: ReadonlyArray<ExperimentLogNode>,
): ExperimentLogSummary {
  const count = (verdict: ExperimentVerdict) =>
    timeline.filter((node) => node.verdict === verdict).length;
  return {
    total: timeline.length,
    success: count("success"),
    failure: count("failure"),
    hold: count("hold"),
    doNotRetryCount: timeline.filter((node) => node.doNotRetry).length,
    latestTitle: timeline.at(-1)?.title ?? null,
  };
}

export function experimentLogTimelineLabel(ko: boolean): string {
  return ko ? "실험 기록 시간순" : "Experiment log timeline";
}

export function experimentLogSummaryText(summary: ExperimentLogSummary, ko: boolean): string {
  const { total, success, failure, hold } = summary;
  return ko
    ? `총 시도 ${total}건 · 개선 ${success}건 · 실패 기록 ${failure}건 · 보류 ${hold}건`
    : `${total} tried · ${success} improved · ${failure} failures · ${hold} on hold`;
}

export function describeExperimentOutcome(node: ExperimentLogNode, ko: boolean): string {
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

export function experimentVerdictLabel(verdict: ExperimentVerdict, ko: boolean): string {
  if (verdict === "success") return ko ? "개선" : "Improved";
  if (verdict === "failure") return ko ? "실패 기록" : "Failure";
  return ko ? "보류" : "On hold";
}

/** Null when the saved time cannot be read. */
export function experimentDateText(createdAt: string, ko: boolean): string | null {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", { dateStyle: "medium" }).format(date);
}
