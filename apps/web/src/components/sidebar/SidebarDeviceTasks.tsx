import type { DesktopTmuxPane } from "@ntpo/contracts";
import { useState } from "react";
import { paneIsWorking, paneNeedsAttention, panePriority } from "../fleet/deviceTasks";
import {
  canOpenTerminalWorkspaces,
  useTerminalWorkspaceLauncher,
} from "../fleet/terminalWorkspaceRequest";
import { tmuxPaneTitle } from "../fleet/terminalWorkspacesStore";

const SHOWN = 3;
const rowClass =
  "flex h-7 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left outline-hidden hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** What a device is running, as counted on its row. Idle shells are left out. */
export function SidebarDeviceTasks({
  alias,
  panes,
  ko,
  onShowDevice,
  onNavigate,
}: {
  alias: string;
  panes: readonly DesktopTmuxPane[];
  ko: boolean;
  onShowDevice: () => void;
  onNavigate?: (() => void) | undefined;
}) {
  const [all, setAll] = useState(false);
  const { openTerminal } = useTerminalWorkspaceLauncher();
  const tasks = panes
    .filter((pane) => paneNeedsAttention(pane) || paneIsWorking(pane))
    .sort((a, b) => panePriority(a) - panePriority(b));
  if (!tasks.length) return null;
  const names = tasks.map((pane) => pane.name);
  const hidden = tasks.length - SHOWN;
  return (
    <ul
      aria-label={ko ? `${alias} 실행 중인 작업` : `Running on ${alias}`}
      className="ml-2.75 border-l border-sidebar-border pl-2"
    >
      {(all ? tasks : tasks.slice(0, SHOWN)).map((pane) => {
        // Panes of one session share its name.
        const shared = names.indexOf(pane.name) !== names.lastIndexOf(pane.name);
        const title = shared ? tmuxPaneTitle(pane) : pane.name;
        // A background job has a log on the device page, and no terminal to attach to.
        const terminal = !pane.jobState && canOpenTerminalWorkspaces();
        const action = terminal
          ? ko
            ? "터미널 열기"
            : "Open terminal"
          : ko
            ? "기기에서 보기"
            : "Show on device";
        return (
          <li key={pane.key}>
            <button
              type="button"
              aria-label={[title, pane.command, action].filter(Boolean).join(" · ")}
              className={rowClass}
              onClick={() => {
                if (!terminal) {
                  onShowDevice();
                  return;
                }
                openTerminal({
                  title: tmuxPaneTitle(pane),
                  target: { alias, mode: "attach", pane: pane.key },
                });
                onNavigate?.();
              }}
            >
              <span className="min-w-0 flex-1 truncate text-detail text-sidebar-foreground">
                {title}
              </span>
              <span className="max-w-[45%] shrink-0 truncate text-xs text-sidebar-muted-foreground">
                {pane.command}
              </span>
            </button>
          </li>
        );
      })}
      {hidden > 0 ? (
        <li>
          <button
            type="button"
            aria-expanded={all}
            className={rowClass + " text-xs text-sidebar-muted-foreground"}
            onClick={() => setAll(!all)}
          >
            {all ? (ko ? "접기" : "Show less") : ko ? `${hidden}개 더 보기` : `Show ${hidden} more`}
          </button>
        </li>
      ) : null}
    </ul>
  );
}
