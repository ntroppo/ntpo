import type { ScopedThreadRef } from "@ntpo/contracts";

import { PinIcon } from "~/components/solar";
import { useResearchLocale } from "~/research/i18n";
import { type PinnedVisualKind, usePinnedVisualsStore } from "~/research/study/pinnedVisualsStore";
import { readThreadShell } from "~/state/entities";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";

export interface PinContext {
  readonly code: string;
  readonly language: string;
  /** Scopes the pin to the thread's project; without it the pin shows in every report. */
  readonly threadRef?: ScopedThreadRef | undefined;
}

export function PinVisualButton({
  kind,
  title,
  context,
}: {
  readonly kind: PinnedVisualKind;
  readonly title: string;
  readonly context: PinContext;
}) {
  const ko = useResearchLocale() === "ko";
  const { code, language, threadRef } = context;
  const pinned = usePinnedVisualsStore((state) =>
    state.items.some((item) => item.kind === kind && item.code === code),
  );
  const label = pinned ? (ko ? "고정됨" : "Pinned") : ko ? "보고서에 고정" : "Pin to report";

  const toggle = () => {
    const store = usePinnedVisualsStore.getState();
    if (pinned) {
      store.unpinByKey(kind, code);
      return;
    }
    const projectKey = threadRef ? readThreadShell(threadRef)?.projectId : undefined;
    const saved = store.pinVisual({
      kind,
      title,
      code,
      language,
      ...(projectKey ? { projectKey } : {}),
    });
    if (saved) return;
    toastManager.add({
      type: "error",
      title: ko ? "고정하지 못했어요" : "Unable to pin",
      description: ko
        ? "브라우저 저장 공간이 부족해요. 고정한 항목을 정리한 뒤 다시 시도해 주세요."
        : "Browser storage is full. Unpin something, then try again.",
    });
  };

  return (
    <Button
      type="button"
      variant="ghost-muted"
      size="xs"
      onClick={toggle}
      aria-pressed={pinned}
      data-pressed={pinned ? "" : undefined}
    >
      <PinIcon aria-hidden className="size-3" />
      <span>{label}</span>
    </Button>
  );
}
