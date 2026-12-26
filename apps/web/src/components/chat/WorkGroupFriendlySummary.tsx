import { use } from "react";

import { useResearchLocale } from "~/research/i18n";
import { FriendlyWorkTimeline } from "./FriendlyWorkTimeline";
import { TimelineRowActivityCtx, type TimelineWorkEntry } from "./timelineRowContext";

/**
 * The plain-language summary above an expanded group's tool calls. It waits for the turn to
 * finish: the live row already says what is running, and entry statuses alone would make this
 * row come and go between tool calls.
 */
export function WorkGroupFriendlySummary({
  entries,
  onToggle,
}: {
  entries: ReadonlyArray<TimelineWorkEntry>;
  onToggle: () => void;
}) {
  const ko = useResearchLocale() === "ko";
  const { isWorking, latestRunId } = use(TimelineRowActivityCtx);
  const runId = entries[0]?.runId ?? null;
  const live = isWorking && (runId === null || runId === latestRunId);
  if (live || entries.length < 2) return null;
  return <FriendlyWorkTimeline entries={entries} active={false} ko={ko} onToggle={onToggle} />;
}
