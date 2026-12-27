import type { EnvironmentId } from "@ntpo/contracts";

import { useInsertIntoComposer } from "~/components/chat/useInsertIntoComposer";
import { Button } from "~/components/ui/button";
import { useResearchLocale } from "../i18n";
import { formatExperimentMemoryPromptBlock } from "./experimentMemoryModel";
import { useUnmigratedExperimentMemories } from "./unmigratedExperimentMemories";
import { useExperimentLog } from "./useExperimentLog";

export function ExperimentMemoryBanner({
  environmentId,
  projectKey,
  onUseInChat,
  onOpenTimeline,
}: {
  readonly environmentId?: EnvironmentId | undefined;
  readonly projectKey: string;
  /** Receives the prompt instead of the visible composer. */
  readonly onUseInChat?: ((prompt: string) => void) | undefined;
  readonly onOpenTimeline?: (() => void) | undefined;
}) {
  const ko = useResearchLocale() === "ko";
  const insertIntoComposer = useInsertIntoComposer();
  const log = useExperimentLog({ environmentId, projectId: projectKey });
  const { entries } = log;
  const unmigrated = useUnmigratedExperimentMemories(projectKey, log.mode).length;
  const unread = entries.length === 0 && log.readFailed;
  if (entries.length === 0 && !unread && unmigrated === 0) return null;
  const failures = entries.filter((entry) => entry.verdict === "failure").length;
  const insert = onUseInChat ?? insertIntoComposer;

  return (
    <div
      role="group"
      aria-label={ko ? "실험 기록" : "Experiment log"}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border/60 bg-card/40 px-3 py-1.5"
    >
      <p className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
        <span>
          {unread
            ? ko
              ? "실험 기록을 불러오지 못했어요"
              : "Could not load the experiment log"
            : entries.length === 0
              ? ko
                ? `이 기기에만 있는 실험 기록 ${unmigrated}건이 있어요`
                : `Experiment records only on this device: ${unmigrated}`
              : ko
                ? `이 프로젝트의 실험 기록 ${entries.length}건이 있어요`
                : `Experiment log entries in this project: ${entries.length}`}
        </span>
        {failures > 0 ? (
          <span className="inline-flex items-center gap-1.5 text-meta text-muted-foreground">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive" />
            {ko ? `실패 기록 ${failures}건` : `Failure records: ${failures}`}
          </span>
        ) : null}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        {entries.length > 0 ? (
          <Button
            type="button"
            variant="ghost-muted"
            size="compact"
            onClick={() => insert(formatExperimentMemoryPromptBlock(entries, ko))}
          >
            {ko ? "이 기록 참고하기" : "Use in chat"}
          </Button>
        ) : null}
        {unread ? (
          <Button
            type="button"
            variant="ghost-muted"
            size="compact"
            onClick={() => void log.reload()}
          >
            {ko ? "다시 시도" : "Try again"}
          </Button>
        ) : null}
        {onOpenTimeline ? (
          <Button type="button" variant="ghost-muted" size="compact" onClick={onOpenTimeline}>
            {ko ? "타임라인" : "Timeline"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
