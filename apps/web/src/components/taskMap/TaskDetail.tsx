import {
  isDecisionItemWaiting,
  type DecisionItem,
} from "@ntpo/client-runtime/state/decision-inbox";
import type { TaskMapTask } from "@ntpo/client-runtime/state/task-map";
import type { NodeId } from "@ntpo/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { DecisionAnswer, decisionBlockedBySync } from "../decisions/DecisionAnswer";
import { useDecisionInbox } from "../decisions/useDecisionInbox";
import { TaskNote } from "./TaskNote";
import { TaskStateMark } from "./TaskStateMark";

function questionText(item: DecisionItem): string | undefined {
  switch (item.kind) {
    case "user_input":
      return item.request.questions[0]?.question;
    case "approval":
      return item.request.reason ?? item.request.detail;
    case "decision":
      return item.decision.title;
    case "handoff":
      return item.handoff.title;
  }
}

/** The selected task: what it asks or ended with, what it was built on, and the way into it. */
export function TaskDetail({
  task,
  before,
  waiting,
  onOpen,
  onSelect,
}: {
  readonly task: TaskMapTask;
  readonly before: ReadonlyArray<TaskMapTask>;
  readonly waiting: DecisionItem | undefined;
  readonly onOpen: (() => void) | undefined;
  readonly onSelect: (id: NodeId) => void;
}) {
  const gt = useGT();
  const [answering, setAnswering] = useState<string | null>(null);
  const open = waiting !== undefined && answering === waiting.id;
  const { record } = task;
  const line = waiting
    ? questionText(waiting)
    : task.state === "running"
      ? record.progress
      : record.result;
  return (
    <section
      aria-label={task.title}
      className="flex max-h-[60%] shrink-0 flex-col gap-3 overflow-y-auto border-t px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <ProviderInstanceIcon
          driverKind={record.driver}
          displayName={record.driver}
          size="compact"
          iconClassName="size-4"
        />
        <h3 className="min-w-0 truncate text-sm font-semibold">{task.title}</h3>
        <span className="flex shrink-0 text-xs">
          <TaskNote task={task} short took />
        </span>
        <div className="ms-auto flex gap-2">
          {waiting && !open ? (
            <Button size="sm" onClick={() => setAnswering(waiting.id)}>
              {gt("Answer", { $context: "button that opens the answer form" })}
            </Button>
          ) : null}
          {onOpen ? (
            <Button size="sm" variant="outline" onClick={onOpen}>
              {gt("Open thread")}
            </Button>
          ) : null}
        </div>
      </div>
      {line && !open ? (
        <p className="line-clamp-4 text-sm whitespace-pre-line wrap-anywhere">{line}</p>
      ) : null}
      {open ? <TaskAnswer id={waiting.id} /> : null}
      {before.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">{gt("Built on")}</span>
          {before.map((earlier) => (
            <Button
              key={earlier.id}
              size="xs"
              variant="secondary"
              onClick={() => onSelect(earlier.id)}
            >
              <TaskStateMark state={earlier.state} className="size-3.5" />
              <span className="max-w-40 truncate">{earlier.title}</span>
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function TaskAnswer({ id }: { readonly id: string }) {
  const inbox = useDecisionInbox();
  const item = inbox.ordered.find((candidate) => candidate.id === id);
  if (!item) return null;
  return (
    <div className="flex min-w-0 flex-col gap-3 wrap-anywhere">
      <DecisionAnswer
        item={item}
        drafts={inbox.drafts[id] ?? {}}
        decisionDraft={inbox.decisionDrafts[id]}
        onDecisionDraftChange={(draft) => inbox.setDecisionDraft(id, draft)}
        submission={inbox.submissions[id]}
        onChange={(answers) => inbox.setAnswers(id, answers)}
        onSubmit={(response) => inbox.submit(id, response)}
        blockedBySync={decisionBlockedBySync(inbox.snapshot, item)}
        feedAway={isDecisionItemWaiting(inbox.snapshot, item)}
      />
    </div>
  );
}
