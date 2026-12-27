import { useRef, useState } from "react";

import { DownloadIcon } from "~/components/solar";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { EXPERIMENT_MEMORY_REPO_PATH, type ExperimentMemoryEntry } from "./experimentMemoryModel";
import type { ExperimentMemorySaveResult } from "./syncExperimentMemory";

export type SyncExperimentMemory = (
  entries: ReadonlyArray<ExperimentMemoryEntry>,
) => Promise<ExperimentMemorySaveResult>;

type Conflict = Extract<ExperimentMemorySaveResult, { status: "conflict" }>;

type SyncStatus =
  | { readonly kind: "idle" | "confirm" | "saving" }
  /** `contents` is what the file holds, so the notice goes away once the memories change. */
  | { readonly kind: "saved"; readonly path: string; readonly contents: string }
  | { readonly kind: "failed"; readonly error: string };

function conflictReason({ reason, otherProjectTitle }: Conflict, ko: boolean): string {
  if (reason === "changed_while_reviewing")
    return ko
      ? "확인하는 동안 파일이 바뀌거나 지워져서 저장하지 않았어요. 지금 파일을 다시 확인해 주세요."
      : "The file changed or was removed while you were reviewing it, so nothing was saved. Check the current file again.";
  if (reason === "different_project") {
    const name = otherProjectTitle ? ` (${otherProjectTitle})` : "";
    return ko
      ? `이 파일에는 다른 프로젝트${name}의 실험 기록이 들어 있어요. 덮어쓰면 그 내용이 이 프로젝트의 기록으로 바뀌어요.`
      : `This file holds another project's experiment log${name}. Overwriting replaces it with this project's records.`;
  }
  return ko
    ? "ntpo가 마지막으로 저장한 내용과 달라요. 직접 고쳤거나 이전 버전에서 만든 파일일 수 있어요. 덮어쓰면 지금 내용은 사라져요."
    : "It does not match what ntpo last saved. It may have been edited by hand or made by an earlier version. Overwriting discards what it holds now.";
}

/** Lays out as a toolbar button followed by a full-width line of feedback. */
export function ExperimentMemorySync({
  entries,
  loaded = true,
  onSyncRepo,
  ko,
}: {
  readonly entries: ReadonlyArray<ExperimentMemoryEntry>;
  /** False keeps an unread log from being saved as an empty one. */
  readonly loaded?: boolean;
  readonly onSyncRepo: SyncExperimentMemory;
  readonly ko: boolean;
}) {
  const [status, setStatus] = useState<SyncStatus>({ kind: "idle" });
  // Apart from the status, so the dialog keeps its text while it closes.
  const [conflict, setConflict] = useState<(Conflict & { readonly contents: string }) | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const contents = JSON.stringify(entries);

  const run = async (save: () => Promise<ExperimentMemorySaveResult>, saved: string) => {
    setReviewing(false);
    setStatus({ kind: "saving" });
    const result = await save().catch((error: unknown): ExperimentMemorySaveResult => ({
      status: "error",
      error: error instanceof Error ? error.message : String(error),
    }));
    if (result.status === "saved") {
      setStatus({ kind: "saved", path: result.path, contents: saved });
    } else if (result.status === "error") {
      setStatus({ kind: "failed", error: result.error });
    } else {
      setStatus({ kind: "idle" });
      setConflict({ ...result, contents: saved });
      setReviewing(true);
    }
  };
  const sync = () => run(() => onSyncRepo(entries), contents);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="compact"
        disabled={!loaded || status.kind === "saving"}
        onClick={() => {
          if (entries.length === 0) setStatus({ kind: "confirm" });
          else void sync();
        }}
      >
        <DownloadIcon aria-hidden />
        {ko ? `${EXPERIMENT_MEMORY_REPO_PATH} 저장` : `Save ${EXPERIMENT_MEMORY_REPO_PATH}`}
      </Button>
      {status.kind === "confirm" && entries.length === 0 ? (
        <div role="alert" className="flex basis-full flex-wrap items-center gap-2 text-sm">
          <span className="text-warning-foreground">
            {ko
              ? "저장한 기록이 없어요. 계속하면 기존 파일의 기록이 지워져요."
              : "There are no memories to save. Continuing clears the records in an existing file."}
          </span>
          <Button type="button" variant="warning-outline" size="xs" onClick={() => void sync()}>
            {ko ? "빈 파일로 저장" : "Save an empty file"}
          </Button>
          <Button
            type="button"
            variant="ghost-muted"
            size="xs"
            onClick={() => setStatus({ kind: "idle" })}
          >
            {ko ? "취소" : "Cancel"}
          </Button>
        </div>
      ) : null}
      {status.kind === "saving" ? (
        <p role="status" className="basis-full text-sm text-muted-foreground">
          {ko ? "파일을 저장하고 있어요." : "Saving the file."}
        </p>
      ) : null}
      {status.kind === "saved" && status.contents === contents ? (
        <p role="status" className="basis-full text-sm text-success-foreground wrap-anywhere">
          {ko ? `${status.path}에 저장했어요.` : `Saved to ${status.path}.`}
        </p>
      ) : null}
      {status.kind === "failed" ? (
        <p role="alert" className="basis-full text-sm text-destructive-foreground wrap-anywhere">
          {ko ? "파일을 저장하지 못했어요." : "Could not save the file."} {status.error}
        </p>
      ) : null}
      <AlertDialog open={reviewing} onOpenChange={setReviewing}>
        <AlertDialogPopup initialFocus={cancel}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {conflict?.overwrite
                ? ko
                  ? "기존 파일을 덮어쓸까요?"
                  : "Overwrite the existing file?"
                : ko
                  ? "파일이 그사이 바뀌었어요"
                  : "The file has changed"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              <span className="mb-1 block font-medium text-foreground">
                {EXPERIMENT_MEMORY_REPO_PATH}
              </span>
              {conflict ? conflictReason(conflict, ko) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button ref={cancel} type="button" variant="outline" />}>
              {ko ? "취소" : "Cancel"}
            </AlertDialogClose>
            <Button
              type="button"
              variant={conflict?.overwrite ? "destructive" : "default"}
              onClick={() =>
                void (conflict?.overwrite ? run(conflict.overwrite, conflict.contents) : sync())
              }
            >
              {conflict?.overwrite
                ? ko
                  ? "덮어쓰기"
                  : "Overwrite"
                : ko
                  ? "다시 확인"
                  : "Check again"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
