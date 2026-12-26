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
import { useExperimentMemoryStore } from "./experimentMemoryStore";
import { memoryFormValues, memoryInputFrom } from "./memoryFormValues";

interface MemorySource {
  /** Markdown the first draft is read from. */
  readonly messageText: string;
  readonly projectKey: string;
  readonly threadId?: string | undefined;
}

/** Mounted only while the dialog is open, so every open starts from the message again. */
function MemoryReview({
  messageText,
  projectKey,
  threadId,
  onSaved,
}: MemorySource & { readonly onSaved: () => void }) {
  const ko = useResearchLocale() === "ko";
  const formId = useId();
  const [values, setValues] = useState(() =>
    memoryFormValues(extractMemoryDraftFromMessage(messageText)),
  );
  const [failed, setFailed] = useState(false);

  const save = (event: FormEvent) => {
    event.preventDefault();
    const entry = useExperimentMemoryStore
      .getState()
      .addEntry(memoryInputFrom(values, { projectKey, ...(threadId ? { threadId } : {}) }));
    if (!entry) {
      setFailed(true);
      return;
    }
    toastManager.add({
      type: "success",
      title: ko ? "실험 기억에 저장했어요" : "Saved to experiment memory",
    });
    onSaved();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{ko ? "실험 기억으로 저장" : "Save to experiment memory"}</DialogTitle>
        <DialogDescription>
          {ko
            ? "대화에서 읽은 내용이에요. 저장하기 전에 확인해 주세요."
            : "Read from the chat. Check it before you save."}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <form id={formId} onSubmit={save}>
          <ExperimentMemoryFields values={values} onChange={setValues} ko={ko} />
        </form>
        {failed ? (
          <p role="alert" className="text-sm text-destructive-foreground">
            {ko
              ? "저장하지 못했어요. 브라우저 저장 공간이 부족해요. 필요 없는 기억을 삭제한 뒤 다시 시도해 주세요."
              : "Not saved. Browser storage is full. Delete memories you no longer need, then try again."}
          </p>
        ) : null}
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          {ko ? "취소" : "Cancel"}
        </DialogClose>
        <Button type="submit" form={formId} disabled={!values.title.trim()}>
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
        <span>{ko ? "실험 기억으로 저장" : "Save to experiment memory"}</span>
      </DialogTrigger>
      <DialogPopup>
        <MemoryReview {...props} onSaved={() => setOpen(false)} />
      </DialogPopup>
    </Dialog>
  );
}
