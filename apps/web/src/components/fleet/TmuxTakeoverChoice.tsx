import type { EnvironmentThreadShell } from "@ntpo/client-runtime/state/shell";

import { XIcon } from "../solar";
import { Button } from "../ui/button";
import type { PendingTakeoverChoice } from "./useResumeTmuxInChat";

const MAX_LISTED = 6;

function updatedLabel(updatedAt: string, ko: boolean): string {
  return new Date(updatedAt).toLocaleString(ko ? "ko-KR" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Moves focus, and the view, from the pane's button to the question it led to. */
function focusChoice(node: HTMLElement | null) {
  node?.focus();
}

/** Asks which imported conversation a tmux pane belongs to when several could be it. */
export function TmuxTakeoverChoice({
  choice,
  ko,
  onSelect,
  onCancel,
}: {
  readonly choice: PendingTakeoverChoice;
  readonly ko: boolean;
  readonly onSelect: (thread: EnvironmentThreadShell) => void;
  readonly onCancel: () => void;
}) {
  const listed = choice.candidates.slice(0, MAX_LISTED);
  const question = ko
    ? `${choice.pane.name}에서 이어받을 대화를 골라 주세요`
    : `Choose the conversation to continue from ${choice.pane.name}`;
  return (
    <div
      role="group"
      aria-label={question}
      tabIndex={-1}
      ref={focusChoice}
      className="min-w-0 outline-hidden"
    >
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-sm font-medium wrap-anywhere">{question}</p>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={ko ? "대화 선택 취소" : "Cancel choosing a conversation"}
          onClick={onCancel}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      <ul className="mt-1 divide-y divide-border/60">
        {listed.map((thread) => (
          <li key={thread.id}>
            <button
              type="button"
              onClick={() => onSelect(thread)}
              className="flex min-h-9 w-full min-w-0 items-center gap-3 px-2 py-1.5 text-left outline-hidden hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="min-w-0 flex-1 truncate text-sm">{thread.title}</span>
              <time
                dateTime={thread.updatedAt}
                className="shrink-0 text-meta text-muted-foreground tabular-nums"
              >
                {updatedLabel(thread.updatedAt, ko)}
              </time>
            </button>
          </li>
        ))}
      </ul>
      {choice.candidates.length > listed.length ? (
        <p className="mt-1 px-2 text-meta text-muted-foreground">
          {ko
            ? `대화 ${choice.candidates.length}개 중 ${listed.length}개만 보여요. 나머지는 이 프로젝트의 대화 목록에서 열 수 있어요.`
            : `Showing ${listed.length} of ${choice.candidates.length}. Open the others from this project's thread list.`}
        </p>
      ) : null}
    </div>
  );
}
