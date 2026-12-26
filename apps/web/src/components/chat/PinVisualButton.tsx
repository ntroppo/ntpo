import type { ScopedThreadRef } from "@ntpo/contracts";
import { useRouter } from "@tanstack/react-router";

import { PinIcon } from "~/components/solar";
import { openBoard } from "~/research/board/openBoard";
import { useResearchLocale } from "~/research/i18n";
import { type PinnedVisualKind, usePinnedVisualsStore } from "~/research/study/pinnedVisualsStore";
import { readThreadShell } from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";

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
  // Markdown also renders without a router, where there is no report to open.
  const router = useRouter({ warn: false });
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
    if (saved) {
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title: ko ? "보고서에 고정했어요" : "Pinned to report",
          ...(router && threadRef
            ? {
                actionProps: {
                  children: ko ? "보고서에서 보기" : "View in report",
                  onClick: () => {
                    // Pins show in the thread's research board. /review holds imported reports.
                    openBoard(threadRef);
                    void router.navigate({
                      to: "/$environmentId/$threadId",
                      params: buildThreadRouteParams(threadRef),
                    });
                  },
                },
              }
            : {}),
        }),
      );
      return;
    }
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
