import { useInsertIntoComposer } from "~/components/chat/useInsertIntoComposer";
import { Button } from "~/components/ui/button";
import { useResearchLocale } from "../i18n";
import { formatExperimentMemoryPromptBlock } from "./experimentMemoryModel";
import { selectProjectExperimentMemories, useExperimentMemoryStore } from "./experimentMemoryStore";

export function ExperimentMemoryBanner({
  projectKey,
  onUseInChat,
  onOpenTimeline,
}: {
  readonly projectKey: string;
  /** Receives the prompt instead of the visible composer. */
  readonly onUseInChat?: ((prompt: string) => void) | undefined;
  readonly onOpenTimeline?: (() => void) | undefined;
}) {
  const ko = useResearchLocale() === "ko";
  const insertIntoComposer = useInsertIntoComposer();
  const entries = selectProjectExperimentMemories(
    useExperimentMemoryStore((state) => state.entries),
    projectKey,
  );
  if (entries.length === 0) return null;
  const failures = entries.filter((entry) => entry.verdict === "failure").length;
  const insert = onUseInChat ?? insertIntoComposer;

  return (
    <div
      role="group"
      aria-label={ko ? "실험 기억" : "Experiment memory"}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border/60 bg-card/40 px-3 py-1.5"
    >
      <p className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
        <span>
          {ko
            ? `이 프로젝트의 실험 기억 ${entries.length}건이 있어요`
            : `Experiment memories in this project: ${entries.length}`}
        </span>
        {failures > 0 ? (
          <span className="inline-flex items-center gap-1.5 text-meta text-muted-foreground">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive" />
            {ko ? `실패 교훈 ${failures}건` : `Failure lessons: ${failures}`}
          </span>
        ) : null}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="ghost-muted"
          size="compact"
          onClick={() => insert(formatExperimentMemoryPromptBlock(entries, ko))}
        >
          {ko ? "이 기억 참고하기" : "Use in chat"}
        </Button>
        {onOpenTimeline ? (
          <Button type="button" variant="ghost-muted" size="compact" onClick={onOpenTimeline}>
            {ko ? "타임라인" : "Timeline"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
