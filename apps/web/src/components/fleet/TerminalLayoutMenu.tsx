import { useState } from "react";
import { cn } from "../../lib/utils";
import { ChevronDownIcon } from "../solar";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import {
  getTerminalLayoutPreset,
  TERMINAL_LAYOUT_PRESETS,
  type TerminalLayoutId,
  type TerminalLayoutPreset,
} from "./terminalLayouts";

export function LayoutGlyph({
  preset,
  className,
}: {
  readonly preset: TerminalLayoutPreset;
  readonly className?: string;
}) {
  const single = preset.rects.length === 1;
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={cn("size-7 shrink-0", className)} fill="none">
      {preset.rects.map((rect) => (
        <rect
          key={`${rect.x}-${rect.y}-${rect.w}-${rect.h}`}
          x={rect.x + 5}
          y={rect.y + 5}
          width={Math.max(6, rect.w - 10)}
          height={Math.max(6, rect.h - 10)}
          rx={14}
          fill="currentColor"
          fillOpacity={0.14}
          stroke="currentColor"
          strokeWidth={7}
        />
      ))}
      {single && (
        <line
          x1={14}
          y1={30}
          x2={86}
          y2={30}
          stroke="currentColor"
          strokeWidth={6}
          strokeOpacity={0.55}
        />
      )}
    </svg>
  );
}

export function TerminalLayoutMenu({
  layout,
  ko,
  onSelectLayout,
  onSplitRight,
  onSplitDown,
}: {
  readonly layout: TerminalLayoutId;
  readonly ko: boolean;
  readonly onSelectLayout: (id: TerminalLayoutId) => void;
  readonly onSplitRight: () => void;
  readonly onSplitDown: () => void;
}) {
  const [open, setOpen] = useState(false);
  const current = getTerminalLayoutPreset(layout);
  const choose = (fn: () => void) => {
    fn();
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost-muted"
            size="micro"
            aria-label={ko ? "창 분할 레이아웃" : "Split layout"}
          />
        }
      >
        <LayoutGlyph preset={current} className="size-3.5" />
        <span className="hidden sm:inline">{ko ? current.koLabel : current.label}</span>
        <ChevronDownIcon aria-hidden />
      </PopoverTrigger>
      <PopoverPopup align="end" className="w-68">
        <div className="flex flex-col gap-0.5 border-b border-border/70 pb-2">
          <button
            type="button"
            onClick={() => choose(onSplitRight)}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset"
          >
            <span className="flex items-center gap-2 font-medium text-foreground">
              <LayoutGlyph
                preset={getTerminalLayoutPreset("split-2-h")}
                className="size-3.5 text-muted-foreground"
              />
              {ko ? "오른쪽으로 분할" : "Split right"}
            </span>
            <span className="font-mono text-2xs text-muted-foreground">Ctrl+Shift+\</span>
          </button>
          <button
            type="button"
            onClick={() => choose(onSplitDown)}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset"
          >
            <span className="flex items-center gap-2 font-medium text-foreground">
              <LayoutGlyph
                preset={getTerminalLayoutPreset("split-2-v")}
                className="size-3.5 text-muted-foreground"
              />
              {ko ? "아래로 분할" : "Split down"}
            </span>
            <span className="font-mono text-2xs text-muted-foreground">Ctrl+Shift+-</span>
          </button>
        </div>

        <div className="border-b border-border/70 py-2.5">
          <p className="mb-2 px-1 text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
            {ko ? "레이아웃 변경" : "Change layout"}
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            {TERMINAL_LAYOUT_PRESETS.map((preset) => {
              const active = preset.id === layout;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  aria-label={ko ? preset.koLabel : preset.label}
                  onClick={() => choose(() => onSelectLayout(preset.id))}
                  className={cn(
                    "flex flex-col items-center justify-center gap-1 rounded-md border p-2 transition-colors focus-visible:ring-1 focus-visible:ring-inset",
                    active
                      ? "border-foreground/50 bg-muted text-foreground"
                      : "border-transparent text-muted-foreground hover:border-border hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <LayoutGlyph preset={preset} className="size-7" />
                  <span className="text-2xs">{ko ? preset.koLabel : preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-2 text-2xs text-muted-foreground">
          <p className="mb-1 px-1 font-semibold tracking-wider uppercase">
            {ko ? "단축키" : "Shortcuts"}
          </p>
          <div className="flex items-center justify-between px-1 py-0.5">
            <span>{ko ? "창 간 이동" : "Move between panes"}</span>
            <span className="font-mono">Alt+Arrows</span>
          </div>
          <div className="flex items-center justify-between px-1 py-0.5">
            <span>{ko ? "창 확대 / 복원" : "Zoom pane"}</span>
            <span className="font-mono">Ctrl+Shift+Enter</span>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
