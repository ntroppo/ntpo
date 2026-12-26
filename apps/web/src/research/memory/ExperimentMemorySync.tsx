import { useState } from "react";

import { DownloadIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { EXPERIMENT_MEMORY_REPO_PATH, type ExperimentMemoryEntry } from "./experimentMemoryModel";
import type { ExperimentMemorySyncResult } from "./syncExperimentMemory";

export type SyncExperimentMemory = (
  entries: ReadonlyArray<ExperimentMemoryEntry>,
) => Promise<ExperimentMemorySyncResult>;

type SyncStatus =
  | { readonly kind: "idle" | "confirm" | "saving" }
  /** `contents` is what the file holds, so the notice goes away once the memories change. */
  | { readonly kind: "saved"; readonly path: string; readonly contents: string }
  | { readonly kind: "failed"; readonly error: string };

/** Lays out as a toolbar button followed by a full-width line of feedback. */
export function ExperimentMemorySync({
  entries,
  onSyncRepo,
  ko,
}: {
  readonly entries: ReadonlyArray<ExperimentMemoryEntry>;
  readonly onSyncRepo: SyncExperimentMemory;
  readonly ko: boolean;
}) {
  const [status, setStatus] = useState<SyncStatus>({ kind: "idle" });
  const contents = JSON.stringify(entries);

  const sync = async () => {
    setStatus({ kind: "saving" });
    const result = await onSyncRepo(entries).catch(
      (error: unknown): ExperimentMemorySyncResult => ({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    setStatus(
      result.ok
        ? { kind: "saved", path: result.path, contents }
        : { kind: "failed", error: result.error },
    );
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="compact"
        disabled={status.kind === "saving"}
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
              ? "저장한 기억이 없어요. 계속하면 기존 파일의 기록이 지워져요."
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
    </>
  );
}
