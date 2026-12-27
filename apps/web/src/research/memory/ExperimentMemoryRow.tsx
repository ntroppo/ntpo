import { useState } from "react";

import { ServerIcon } from "~/components/solar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import type { ExperimentMemoryEntry } from "./experimentMemoryModel";
import type { ExperimentLogActions, ExperimentLogEntryView } from "./useExperimentLog";

const UNDO_TIMEOUT_MS = 10_000;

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

/** The list already shows the newer version by the time this appears. */
function announceConflict(latest: ExperimentLogEntryView, ko: boolean) {
  toastManager.add({
    type: "warning",
    title:
      latest.deletedAt === undefined
        ? ko
          ? "다른 곳에서 먼저 바뀐 기록이에요"
          : "This record was changed elsewhere first"
        : ko
          ? "다른 곳에서 이미 삭제한 기록이에요"
          : "This record was already deleted elsewhere",
    description: ko
      ? "변경을 적용하지 않고 최신 내용을 불러왔어요."
      : "Your change was not applied. The latest version is shown.",
  });
}

async function undoDelete(
  setDeleted: ExperimentLogActions["setDeleted"],
  removed: ExperimentLogEntryView,
  ko: boolean,
) {
  const result = await setDeleted({
    entryId: removed.entryId,
    deleted: false,
    expectedRevision: removed.revision,
  });
  if (result.ok) return;
  if (result.conflict) announceConflict(result.latest, ko);
  // The row is gone, so a notice in the list could be far from where the person looks.
  else
    toastManager.add({
      type: "error",
      title: ko ? "기록을 되돌리지 못했어요" : "Could not restore the record",
      description: result.error,
    });
}

export function ExperimentMemoryRow({
  entry,
  ko,
  showOrigin,
  putEntry,
  setDeleted,
  onUse,
  onEdit,
}: {
  readonly entry: ExperimentLogEntryView;
  readonly ko: boolean;
  /** Only a server can tell a measured result from a note. */
  readonly showOrigin: boolean;
  readonly putEntry: ExperimentLogActions["putEntry"];
  readonly setDeleted: ExperimentLogActions["setDeleted"];
  readonly onUse: () => void;
  /** Left out while another record is being edited. */
  readonly onEdit?: (() => void) | undefined;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const verdict = verdictView(entry, ko);
  const failed = entry.verdict === "failure";
  const blocked = failed && entry.doNotRetry;
  const createdAt = new Date(entry.createdAt);
  const useLabel = ko ? "참고하기" : "Use in chat";
  const deleteLabel = ko ? "삭제" : "Delete";
  const editLabel = ko ? "수정" : "Edit";
  const lessonLabel = ko ? "메모" : "Note";
  const lines = [
    { label: ko ? "가설" : "Hypothesis", text: entry.hypothesis },
    { label: ko ? "변경" : "Change", text: entry.change },
    { label: ko ? "결과" : "Result", text: entry.result },
    ...(failed ? [] : [{ label: lessonLabel, text: entry.lesson }]),
  ].filter((line) => line.text);

  const toggleDoNotRetry = async () => {
    setBusy(true);
    const result = await putEntry({
      ...entry,
      doNotRetry: !entry.doNotRetry,
      expectedRevision: entry.revision,
    });
    setBusy(false);
    if (!result.ok && result.conflict) announceConflict(result.latest, ko);
  };
  const remove = async () => {
    setBusy(true);
    const result = await setDeleted({
      entryId: entry.entryId,
      deleted: true,
      expectedRevision: entry.revision,
    });
    setBusy(false);
    setConfirming(false);
    if (!result.ok) {
      if (result.conflict) announceConflict(result.latest, ko);
      return;
    }
    const toastId = toastManager.add({
      type: "success",
      title: ko ? "기록을 삭제했어요" : "Record deleted",
      description: entry.title,
      timeout: UNDO_TIMEOUT_MS,
      actionProps: {
        children: ko ? "실행 취소" : "Undo",
        onClick: () => {
          toastManager.close(toastId);
          void undoDelete(setDeleted, result.entry, ko);
        },
      },
    });
  };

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
          {showOrigin ? (
            <span className="text-meta text-muted-foreground">
              {entry.measured ? (ko ? "측정 결과" : "Measured") : lessonLabel}
            </span>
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
                disabled={busy}
                onCheckedChange={() => void toggleDoNotRetry()}
              />
            </label>
          ) : null}
          <div className="ms-auto flex flex-wrap items-center gap-1">
            {confirming ? (
              <>
                <span role="status" className="text-sm text-muted-foreground">
                  {ko ? "이 기록을 삭제할까요?" : "Delete this memory?"}
                </span>
                <Button
                  type="button"
                  variant="destructive-outline"
                  size="xs"
                  aria-label={`${ko ? "삭제 확인" : "Confirm delete"}: ${entry.title}`}
                  disabled={busy}
                  onClick={() => void remove()}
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
                  variant="ghost-muted"
                  size="xs"
                  aria-label={`${editLabel}: ${entry.title}`}
                  disabled={!onEdit}
                  onClick={onEdit}
                >
                  {editLabel}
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
