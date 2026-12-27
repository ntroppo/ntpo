import type { EnvironmentId } from "@ntpo/contracts";
import { type FormEvent, useId, useState } from "react";

import { PlusIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { toastManager } from "~/components/ui/toast";
import { useResearchLocale } from "../i18n";
import { ExperimentMemoryFields } from "./ExperimentMemoryFields";
import { extractMemoryDraftFromMessage } from "./experimentMemoryModel";
import { memoryFormValues, memoryInputFrom } from "./memoryFormValues";
import { useExperimentLog } from "./useExperimentLog";

interface MemorySource {
  /** Markdown the first draft is read from. */
  readonly messageText: string;
  readonly environmentId?: EnvironmentId | undefined;
  readonly projectKey: string;
  readonly threadId?: string | undefined;
}

/** Mounted only while the dialog is open, so every open starts from the message again. */
function MemoryReview({
  messageText,
  environmentId,
  projectKey,
  threadId,
  onSaved,
}: MemorySource & { readonly onSaved: () => void }) {
  const ko = useResearchLocale() === "ko";
  const formId = useId();
  const [values, setValues] = useState(() =>
    memoryFormValues(extractMemoryDraftFromMessage(messageText)),
  );
  // Read here rather than in the button, which a chat can show many times over.
  const log = useExperimentLog({ environmentId, projectId: projectKey });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    const result = await log.putEntry(
      memoryInputFrom(values, { projectKey, ...(threadId ? { threadId } : {}) }),
    );
    setSaving(false);
    if (!result.ok) {
      // Only an edit can conflict, and this always adds a new record.
      setError(result.conflict ? "" : result.error);
      return;
    }
    toastManager.add({
      type: "success",
      title: ko ? "실험 기록에 저장했어요" : "Saved to experiment log",
    });
    onSaved();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{ko ? "실험 기록으로 저장" : "Save to experiment log"}</DialogTitle>
        <DialogDescription>
          {ko
            ? "대화에서 읽은 내용이에요. 저장하기 전에 확인해 주세요."
            : "Read from the chat. Check it before you save."}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <form id={formId} onSubmit={(event) => void save(event)}>
          <ExperimentMemoryFields values={values} onChange={setValues} ko={ko} />
        </form>
        {error !== null ? (
          <p role="alert" className="text-sm text-destructive-foreground wrap-anywhere">
            {ko ? "저장하지 못했어요." : "Not saved."} {error}
          </p>
        ) : null}
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          {ko ? "취소" : "Cancel"}
        </DialogClose>
        <Button type="submit" form={formId} disabled={saving || !values.title.trim()}>
          {ko ? "저장" : "Save"}
        </Button>
      </DialogFooter>
    </>
  );
}

export function SaveExperimentMemoryButton(props: MemorySource) {
  const ko = useResearchLocale() === "ko";
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="ghost-muted" size="xs" />}>
        <PlusIcon aria-hidden className="size-3" />
        <span>{ko ? "실험 기록으로 저장" : "Save to experiment log"}</span>
      </DialogTrigger>
      <DialogPopup>
        <MemoryReview {...props} onSaved={() => setOpen(false)} />
      </DialogPopup>
    </Dialog>
  );
}
