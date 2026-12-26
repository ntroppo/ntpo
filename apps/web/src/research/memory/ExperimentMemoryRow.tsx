import { useState } from "react";

import { ServerIcon } from "~/components/solar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";
import type { ExperimentMemoryEntry } from "./experimentMemoryModel";
import { useExperimentMemoryStore } from "./experimentMemoryStore";

function verdictView(entry: ExperimentMemoryEntry, ko: boolean) {
  if (entry.verdict === "success")
    return { dot: "bg-success", label: ko ? "성공 · 채택" : "Success · Adopted" };
  if (entry.verdict === "hold")
    return { dot: "bg-muted-foreground/60", label: ko ? "보류" : "On hold" };
  const label = ko ? "실패" : "Failure";
  return {
    dot: "bg-destructive",
    label: entry.doNotRetry ? `${label} · ${ko ? "재시도 금지" : "Do not retry"}` : label,
  };
}

export function ExperimentMemoryRow({
  entry,
  ko,
  onUse,
}: {
  readonly entry: ExperimentMemoryEntry;
  readonly ko: boolean;
  readonly onUse: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const verdict = verdictView(entry, ko);
  const failed = entry.verdict === "failure";
  const blocked = failed && entry.doNotRetry;
  const createdAt = new Date(entry.createdAt);
  const useLabel = ko ? "참고하기" : "Use in chat";
  const deleteLabel = ko ? "삭제" : "Delete";
  const lessonLabel = ko ? "교훈" : "Lesson";
  const lines = [
    { label: ko ? "가설" : "Hypothesis", text: entry.hypothesis },
    { label: ko ? "변경" : "Change", text: entry.change },
    { label: ko ? "결과" : "Result", text: entry.result },
    ...(failed ? [] : [{ label: lessonLabel, text: entry.lesson }]),
  ].filter((line) => line.text);

  return (
    <li className="flex min-w-0 gap-3 py-4">
      <span aria-hidden className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", verdict.dot)} />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className={cn(
              "text-xs font-medium",
              blocked
                ? "rounded-sm bg-destructive/10 px-1.5 text-destructive-foreground"
                : "text-muted-foreground",
            )}
          >
            {verdict.label}
          </span>
          {entry.serverLabel ? (
            <Badge variant="outline">
              <ServerIcon aria-hidden />
              {entry.serverLabel}
            </Badge>
          ) : null}
          {Number.isFinite(createdAt.getTime()) ? (
            <time dateTime={entry.createdAt} className="text-meta text-muted-foreground">
              {new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(createdAt)}
            </time>
          ) : null}
        </div>
        <h5 className="text-base font-medium wrap-anywhere">{entry.title}</h5>
        {lines.length > 0 ? (
          <dl className="space-y-1 text-sm">
            {lines.map((line) => (
              <div key={line.label} className="flex min-w-0 gap-2">
                <dt className="shrink-0 text-muted-foreground">{line.label}</dt>
                <dd className="min-w-0 wrap-anywhere">{line.text}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {failed && entry.lesson ? (
          <p className="rounded-md bg-warning/10 px-3 py-2 text-sm wrap-anywhere">
            <span className="me-2 font-medium text-warning-foreground">{lessonLabel}</span>
            <span>{entry.lesson}</span>
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {failed ? (
            <label className="inline-flex items-center gap-2 text-sm">
              {ko ? "재시도 금지" : "Do not retry"}
              <Switch
                size="sm"
                aria-label={`${ko ? "재시도 금지" : "Do not retry"}: ${entry.title}`}
                checked={entry.doNotRetry}
                onCheckedChange={() =>
                  useExperimentMemoryStore.getState().toggleDoNotRetry(entry.id)
                }
              />
            </label>
          ) : null}
          <div className="ms-auto flex flex-wrap items-center gap-1">
            {confirming ? (
              <>
                <span role="status" className="text-sm text-muted-foreground">
                  {ko ? "이 기억을 삭제할까요?" : "Delete this memory?"}
                </span>
                <Button
                  type="button"
                  variant="destructive-outline"
                  size="xs"
                  aria-label={`${ko ? "삭제 확인" : "Confirm delete"}: ${entry.title}`}
                  onClick={() => useExperimentMemoryStore.getState().removeEntry(entry.id)}
                >
                  {deleteLabel}
                </Button>
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="xs"
                  onClick={() => setConfirming(false)}
                >
                  {ko ? "취소" : "Cancel"}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="xs"
                  aria-label={`${useLabel}: ${entry.title}`}
                  onClick={onUse}
                >
                  {useLabel}
                </Button>
                <Button
                  type="button"
                  variant="ghost-destructive"
                  size="xs"
                  aria-label={`${deleteLabel}: ${entry.title}`}
                  onClick={() => setConfirming(true)}
                >
                  {deleteLabel}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
