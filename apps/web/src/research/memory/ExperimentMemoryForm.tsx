import { type FormEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import { ExperimentMemoryFields } from "./ExperimentMemoryFields";
import {
  type MemoryFormValues,
  memoryFormValues,
  memoryFormValuesOf,
  memoryInputFrom,
} from "./memoryFormValues";
import type {
  ExperimentLogActions,
  ExperimentLogEntryView,
  ExperimentLogPut,
} from "./useExperimentLog";

export function AddMemoryForm({
  projectKey,
  ko,
  putEntry,
  onDone,
}: {
  readonly projectKey: string;
  readonly ko: boolean;
  readonly putEntry: ExperimentLogActions["putEntry"];
  readonly onDone: (saved: boolean) => void;
}) {
  const [values, setValues] = useState(() => memoryFormValues());
  const [saving, setSaving] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const result = await putEntry(memoryInputFrom(values, { projectKey }));
    setSaving(false);
    // On failure the form keeps what was typed and the log's error notice explains why.
    if (result.ok) onDone(true);
  };
  return (
    <form
      onSubmit={(event) => void save(event)}
      aria-label={ko ? "새 실험 기록" : "New experiment record"}
      className="space-y-3 border-y border-border/60 py-4"
    >
      <ExperimentMemoryFields values={values} onChange={setValues} ko={ko} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => onDone(false)}>
          {ko ? "취소" : "Cancel"}
        </Button>
        <Button type="submit" size="sm" disabled={saving || !values.title.trim()}>
          {ko ? "저장" : "Save"}
        </Button>
      </div>
    </form>
  );
}

/** Held above the rows, so a row that disappears cannot take the typed text with it. */
export interface MemoryEdit {
  /** The version the person opened. */
  readonly base: ExperimentLogEntryView;
  readonly values: MemoryFormValues;
  /** The server's version, when it no longer is `base`. */
  readonly conflict: ExperimentLogEntryView | null;
  readonly error: string | null;
  readonly saving: boolean;
}

export const startMemoryEdit = (entry: ExperimentLogEntryView): MemoryEdit => ({
  base: entry,
  values: memoryFormValuesOf(entry),
  conflict: null,
  error: null,
  saving: false,
});

/** Saving during a conflict means the person has seen the notice, so it targets the newer version. */
export function memoryEditInput({ base, values, conflict }: MemoryEdit): ExperimentLogPut {
  const { entryId, revision, deletedAt, threadId, studyId, runId, projectKey } = conflict ?? base;
  return {
    ...memoryInputFrom(values, { projectKey, ...(threadId && { threadId }) }),
    ...(studyId && { studyId }),
    ...(runId && { runId }),
    // A deleted record stays deleted when edited, so the text is saved as a new one.
    ...(deletedAt === undefined && { entryId, expectedRevision: revision }),
  };
}

export function EditMemoryForm({
  edit,
  ko,
  onChange,
  onSave,
  onCancel,
}: {
  readonly edit: MemoryEdit;
  readonly ko: boolean;
  readonly onChange: (edit: MemoryEdit) => void;
  readonly onSave: () => void;
  readonly onCancel: () => void;
}) {
  const { conflict } = edit;
  const deleted = conflict?.deletedAt !== undefined;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!edit.saving) onSave();
      }}
      aria-label={`${ko ? "실험 기록 수정" : "Edit experiment record"}: ${edit.base.title}`}
      className="min-w-0 flex-1 space-y-3"
    >
      <ExperimentMemoryFields
        values={edit.values}
        onChange={(values) => onChange({ ...edit, values })}
        ko={ko}
      />
      {conflict ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm"
        >
          <p className="min-w-48 flex-1">
            {deleted
              ? ko
                ? "그사이 다른 곳에서 이 기록을 삭제했어요. 입력한 내용은 그대로 있어요."
                : "This record was deleted elsewhere. What you typed is still here."
              : ko
                ? "그사이 다른 곳에서 이 기록을 고쳤어요. 입력한 내용은 그대로 있어요."
                : "This record was changed elsewhere. What you typed is still here."}
          </p>
          {deleted ? null : (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onChange(startMemoryEdit(conflict))}
            >
              {ko ? "최신 내용 불러오기" : "Load the latest version"}
            </Button>
          )}
        </div>
      ) : null}
      {edit.error ? (
        <p className="text-sm text-destructive-foreground wrap-anywhere">
          {ko ? "저장하지 못했어요." : "Not saved."} {edit.error}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          {ko ? "취소" : "Cancel"}
        </Button>
        <Button type="submit" size="sm" disabled={edit.saving || !edit.values.title.trim()}>
          {conflict
            ? deleted
              ? ko
                ? "새 기록으로 저장"
                : "Save as a new record"
              : ko
                ? "내 내용으로 저장"
                : "Save my version"
            : ko
              ? "저장"
              : "Save"}
        </Button>
      </div>
    </form>
  );
}
