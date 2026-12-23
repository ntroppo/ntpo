import type { ResizableWidthHandlers } from "~/hooks/useResizableWidth";
import { useResearchLocale } from "~/research/i18n";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";

export function RightPanelResizeHandle({ handlers }: { handlers: ResizableWidthHandlers }) {
  const ko = useResearchLocale() === "ko";
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label={ko ? "오른쪽 패널 너비" : "Right panel width"}
            className="group absolute inset-y-0 -left-px z-40 w-2 cursor-col-resize touch-none select-none outline-none [-webkit-app-region:no-drag]"
            {...handlers}
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 left-0 w-px group-hover:bg-info-foreground group-active:bg-info-foreground group-focus-visible:bg-info-foreground"
            />
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-0 h-10 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-muted-foreground/60 group-hover:bg-info-foreground group-active:bg-info-foreground group-focus-visible:bg-info-foreground"
            />
          </div>
        }
      />
      <TooltipPopup side="left">
        {ko
          ? "드래그하거나 ← →로 조절 · 더블 클릭 또는 Enter로 초기화"
          : "Drag or use ← → to resize · Double-click or press Enter to reset"}
      </TooltipPopup>
    </Tooltip>
  );
}
