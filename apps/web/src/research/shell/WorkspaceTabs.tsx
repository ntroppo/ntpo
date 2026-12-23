import type { ReactNode } from "react";
import { PopoverClose } from "~/components/ui/popover";
import type { ProjectId } from "@ntpo/contracts";
import { useRightPanelSheet } from "~/rightPanelLayout";
import { useResearchResource } from "../context";
import { FolderIcon, GitBranchIcon, ListChecksIcon, TerminalIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipTrigger, TooltipPopup } from "~/components/ui/tooltip";
import { useResearchLocale, useResearchText } from "../i18n";

export type WorkspaceToolsLayout = (tools: ReactNode, activity?: ReactNode) => ReactNode;

export function WorkspaceTools(props: {
  children?: WorkspaceToolsLayout | undefined;
  projectId: ProjectId;
  studyId: string | undefined;
  drafting: boolean;
  select: (id: string) => void;
  current: string | null;
  terminalOpen: boolean;
  onTerminal?: (() => void) | undefined;
  onFiles?: (() => void) | undefined;
  onDiff?: (() => void) | undefined;
  onBoard: (maximize?: boolean) => void;
}) {
  const text = useResearchText();
  const ko = useResearchLocale() === "ko";
  const narrow = useRightPanelSheet(true, false);
  const { projectId, studyId } = props;
  const { value: state, failure } = useResearchResource(
    "study:" + projectId + (studyId ? ":" + studyId : ""),
    (c) => c.studyStateGet({ projectId, ...(studyId ? { studyId } : {}) }),
  );
  const local = state?.questions.some((q) => q.status === "open" || q.status === "hold")
    ? "open"
    : state?.runs.some((r) => r.status === "running")
      ? "running"
      : null;
  const related = !studyId && !local ? state?.relatedActivity : null;
  const activity =
    !narrow && !failure && !props.drafting && props.current !== "research"
      ? (local ?? related?.status)
      : null;
  const badge =
    activity === "open"
      ? ko
        ? "승인 대기"
        : "Pending approval"
      : activity === "running"
        ? ko
          ? "실행 중"
          : "Running"
        : null;
  const boardAction = {
    label: ko ? "연구 보드" : "Research board",
    Icon: ListChecksIcon,
    run: () => {
      if (activity && related) props.select(related.studyId);
      props.onBoard(activity === "open");
    },
    active: props.current === "research",
  };
  const actions = [
    {
      label: text.viewTerminal,
      Icon: TerminalIcon,
      run: props.onTerminal,
      active: props.terminalOpen,
    },
    {
      label: text.workspaceFiles,
      Icon: FolderIcon,
      run: props.onFiles,
      active: props.current === "files",
    },
    {
      label: text.workspaceChanges,
      Icon: GitBranchIcon,
      run: props.onDiff,
      active: props.current === "diff",
    },
    boardAction,
  ];
  const renderAction = (
    { label, Icon, run, active }: (typeof actions)[number],
    inMenu: boolean,
  ) => {
    if (!run) return null;
    const board = Icon === ListChecksIcon;
    const button = (
      <Button
        type="button"
        size="compact"
        variant={active ? "secondary" : "ghost-muted"}
        aria-pressed={active}
        aria-label={board && badge && !inMenu && props.children ? `${label} · ${badge}` : label}
        aria-description={board && badge ? badge : undefined}
        onClick={run}
      >
        <Icon aria-hidden />
        {inMenu || !badge || !board ? (
          <span className="@max-[52rem]/research-chrome:hidden">{label}</span>
        ) : null}
        {!inMenu && board && badge && (
          <span
            className={
              activity === "open"
                ? "rounded bg-warning/10 px-1.5 text-sm text-warning-foreground"
                : "rounded bg-info/10 px-1.5 text-sm text-info-foreground"
            }
          >
            {badge}
          </span>
        )}
      </Button>
    );
    return inMenu ? (
      <PopoverClose key={label} render={button} />
    ) : (
      <Tooltip key={label}>
        <TooltipTrigger render={button} />
        <TooltipPopup>{label}</TooltipPopup>
      </Tooltip>
    );
  };
  const tools = (
    <div
      role="group"
      aria-label={text.workspaceTabs}
      className={props.children ? "grid grid-cols-2 gap-1" : "flex shrink-0 items-center gap-1"}
    >
      {actions.map((action) => renderAction(action, !!props.children))}
    </div>
  );
  return props.children ? props.children(tools, badge && renderAction(boardAction, false)) : tools;
}
