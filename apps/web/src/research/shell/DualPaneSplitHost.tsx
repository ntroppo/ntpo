import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import type { ScopedThreadRef } from "@ntpo/contracts";
import { lazy, type ReactNode, Suspense, useState } from "react";
import { XIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useThreadRouteRef } from "~/hooks/useThreadRouteTarget";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { useResearchLocale } from "../i18n";
import { useDesignNavigation } from "./designView";
import { useDualPaneSplitStore } from "./dualPaneSplitStore";
import { useOpenSplitThread } from "./useOpenSplitThread";

const DualPaneThread = lazy(() => import("./DualPaneThread"));

/** Two halves this wide still fit a composer and a readable message. */
const MIN_SPLIT_WIDTH = 768;

/** Lays a second conversation beside the chat, which stays mounted through every change. */
export function DualPaneSplitHost({ children }: { readonly children: ReactNode }) {
  const navigation = useDesignNavigation();
  const secondary = useDualPaneSplitStore((state) =>
    state.enabled ? state.secondaryThread : null,
  );
  const [wide, setWide] = useState(false);
  const measure = (node: HTMLDivElement | null) => {
    if (!node) return;
    return observeResize(node, ([entry]) => {
      if (entry) setWide(entry.contentRect.width >= MIN_SPLIT_WIDTH);
    });
  };
  const thread = navigation?.view === "chat" ? secondary : null;
  return (
    <div
      ref={measure}
      data-dual-pane={thread ? (wide ? "split" : "collapsed") : undefined}
      className={cn("flex min-h-0 min-w-0 flex-1", thread && !wide && "flex-col")}
    >
      {thread && !wide ? <CollapsedSplit thread={thread} /> : null}
      {children}
      {thread && wide ? (
        <div className="flex min-h-0 w-1/2 min-w-0 shrink-0 border-l border-border/70">
          <Suspense fallback={null}>
            <DualPaneThread thread={thread} />
          </Suspense>
        </div>
      ) : null}
    </div>
  );
}

/** The second conversation is not followed while there is no room to show it. */
function CollapsedSplit({ thread }: { readonly thread: ScopedThreadRef }) {
  const ko = useResearchLocale() === "ko";
  const main = useThreadRouteRef();
  const shell = useQuietThreadShell(thread);
  const openThread = useOpenSplitThread(thread);
  const shownInMain = main !== null && scopedThreadKey(main) === scopedThreadKey(thread);
  return (
    <section
      aria-label={ko ? "분할 보기" : "Split view"}
      className="flex shrink-0 items-center gap-2 border-b border-border/70 px-3 py-1.5"
    >
      <div className="min-w-0 flex-1">
        {shell ? (
          <p className="truncate text-meta font-medium text-foreground">{shell.title}</p>
        ) : null}
        <p className="text-meta text-muted-foreground">
          {ko ? "창을 넓히면 나란히 볼 수 있어요." : "Widen the window to see both."}
        </p>
      </div>
      {shell && !shownInMain ? (
        <Button size="xs" variant="outline" onClick={openThread}>
          {ko ? "이 대화로 이동" : "Open full"}
        </Button>
      ) : null}
      <CloseSplitButton />
    </section>
  );
}

export function CloseSplitButton() {
  const label = useResearchLocale() === "ko" ? "분할 닫기" : "Close split";
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={label}
            onClick={() => useDualPaneSplitStore.getState().closeSplit()}
          />
        }
      >
        <XIcon aria-hidden />
      </TooltipTrigger>
      <TooltipPopup side="bottom">{label}</TooltipPopup>
    </Tooltip>
  );
}
