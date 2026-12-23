import { useGT } from "gt-react";
import { SquarePenIcon } from "~/components/solar";
import { type ComponentProps, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";

import { canOpenTerminalWorkspaces } from "../fleet/terminalWorkspaceRequest";
import { DestinationRail, WorkspacesRailItem } from "./DestinationRail";
import { cn } from "~/lib/utils";
import { SidebarMenuButton } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export interface SidebarThreadHeaderProps {
  onNewThread: (event: ReactMouseEvent) => void;
  showDestinations: boolean;
  newThreadShortcutLabel: string | null | undefined;
  newThreadInProjectShortcutLabel: string | null | undefined;
  /** Shift+click uses the current project instead of last work. */
  showNewThreadInProjectHint: boolean;
  /** Uncovers the page where the sidebar lies over it. */
  onNavigate?: () => void;
}

export function SidebarThreadHeader({
  onNewThread,
  showDestinations,
  newThreadShortcutLabel,
  newThreadInProjectShortcutLabel,
  showNewThreadInProjectHint,
  onNavigate,
}: SidebarThreadHeaderProps) {
  const gt = useGT();
  const newThreadLabel = gt("New chat");
  const newThreadTooltip = newThreadShortcutLabel
    ? `${newThreadLabel} (${newThreadShortcutLabel})`
    : newThreadLabel;

  return (
    <>
      <SidebarMenuButton
        type="button"
        onClick={onNewThread}
        tooltip={{
          hidden: false,
          children: showNewThreadInProjectHint ? (
            <span className="flex flex-col gap-0.5">
              <span>{newThreadTooltip}</span>
              <span className="text-muted-foreground">
                {gt("New thread in current project: Shift+click")}
                {newThreadInProjectShortcutLabel ? ` (${newThreadInProjectShortcutLabel})` : ""}
              </span>
            </span>
          ) : (
            newThreadTooltip
          ),
        }}
      >
        <SquarePenIcon aria-hidden />
        <span className="text-sidebar-foreground">{newThreadLabel}</span>
      </SidebarMenuButton>
      {canOpenTerminalWorkspaces() && <WorkspacesRailItem onNavigate={onNavigate} />}
      {showDestinations && <DestinationRail placement="primary" />}
    </>
  );
}

export function SidebarHeaderIconButton({
  label,
  tooltip = label,
  className,
  children,
  ...rest
}: {
  label: string;
  tooltip?: ReactNode;
  className?: string | undefined;
  children?: ReactNode;
} & Omit<
  ComponentProps<typeof SidebarMenuButton>,
  "children" | "className" | "tooltip" | "isActive" | "aria-label"
>) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <SidebarMenuButton
            size="icon"
            type="button"
            aria-label={label}
            {...rest}
            className={cn("relative size-7 shrink-0", className)}
          />
        }
      >
        {children}
        <span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
        />
      </TooltipTrigger>
      <TooltipPopup side="top">{tooltip}</TooltipPopup>
    </Tooltip>
  );
}
