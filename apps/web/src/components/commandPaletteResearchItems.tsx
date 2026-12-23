import { Columns2Icon, CompassIcon, FileTextIcon } from "~/components/solar";
import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "./CommandPalette.logic";
import { terminalWorkspaceLocation } from "./fleet/deviceTerminalTabs";
import { canOpenTerminalWorkspaces } from "./fleet/terminalWorkspaceRequest";

type ResearchPaletteTarget =
  | { to: "/" }
  | { to: "/review" }
  | ReturnType<typeof terminalWorkspaceLocation>;

export function researchPaletteItems(
  navigate: (target: ResearchPaletteTarget) => Promise<void>,
  ko: boolean,
): CommandPaletteActionItem[] {
  const items: CommandPaletteActionItem[] = [
    {
      kind: "action",
      value: "action:research-new",
      searchTerms: [
        "new research study",
        "research",
        "study",
        "investigate",
        "question",
        "home",
        "새 연구",
        "연구",
        "연구 설계",
        "조사",
        "질문",
        "홈",
      ],
      title: ko ? "새 연구 시작" : "New research study",
      icon: <CompassIcon className={ITEM_ICON_CLASS} />,
      run: () => navigate({ to: "/" }),
    },
  ];
  // The report library route redirects home without the desktop review bridge.
  if (typeof window !== "undefined" && window.reviewBridge)
    items.push({
      kind: "action",
      value: "action:reports",
      searchTerms: ["open reports", "reports", "review", "library", "보고서", "리포트", "검토"],
      title: ko ? "보고서 열기" : "Open reports",
      icon: <FileTextIcon className={ITEM_ICON_CLASS} />,
      run: () => navigate({ to: "/review" }),
    });
  if (canOpenTerminalWorkspaces())
    items.push({
      kind: "action",
      value: "action:workspaces",
      searchTerms: [
        "open workspaces",
        "workspaces",
        "terminal",
        "layout",
        "devices",
        "워크스페이스",
        "작업 공간",
        "터미널",
      ],
      title: ko ? "워크스페이스 열기" : "Open workspaces",
      icon: <Columns2Icon className={ITEM_ICON_CLASS} />,
      run: () => navigate(terminalWorkspaceLocation()),
    });
  return items;
}
