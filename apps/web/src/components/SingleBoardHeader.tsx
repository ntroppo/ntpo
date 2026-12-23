import { createContext, useContext, type ReactNode } from "react";
import type { RightPanelTabsProps } from "./RightPanelTabs";
import { XIcon } from "./solar";
import { Button } from "./ui/button";
import { cn } from "~/lib/utils";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";

export function singleBoard(props: RightPanelTabsProps) {
  const only = props.surfaces[0];
  return props.surfaces.length === 1 &&
    only?.kind === "research" &&
    props.activeSurfaceId === only.id
    ? only
    : null;
}
export const SingleBoardClose = createContext<(() => void) | null>(null);

export function BoardHeader({ ko, children }: { ko: boolean; children: ReactNode }) {
  const close = useContext(SingleBoardClose);
  return (
    <div
      className={cn(
        "@container/board-header flex min-w-0 shrink-0 items-center gap-1 border-b border-border bg-panel px-3",
        close
          ? "drag-region h-(--workspace-topbar-height) pr-(--board-controls-inset) [&_button]:[-webkit-app-region:no-drag]"
          : "h-10",
        close && COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      {children}
      {close && (
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          aria-label={ko ? "연구 보드 닫기" : "Close research board"}
          onClick={close}
        >
          <XIcon />
        </Button>
      )}
    </div>
  );
}
