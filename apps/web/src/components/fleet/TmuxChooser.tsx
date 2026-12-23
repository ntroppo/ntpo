import { useEffect } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { formatReportDate } from "../../research/ui";
import { RefreshCwIcon } from "../solar";
import { Button } from "../ui/button";
import type { DeviceSnapshot } from "./deviceTasks";
import type { TerminalTarget } from "./deviceTerminalTabs";
import { tmuxPaneTitle } from "./terminalWorkspacesStore";
import { useDeviceSessions } from "./useDeviceSessions";

const BUSY_RETRY_MS = 500;

/** Shown in place of a terminal until the person picks the tmux session it opens. */
export function TmuxChooser({
  alias,
  mode,
  visible,
  ko,
  onEnter,
}: {
  readonly alias: string;
  /** "auto" opens a plain terminal by itself when there is nothing to choose from. */
  readonly mode: "auto" | "ask";
  readonly visible: boolean;
  readonly ko: boolean;
  readonly onEnter: (terminal: TerminalTarget) => void;
}) {
  const { sessions, snapshot, loading, error, hasTmux, refresh } = useDeviceSessions(alias);
  const plain = () =>
    onEnter({ title: ko ? "터미널" : "Terminal", target: { alias, mode: "shell" } });
  const settle = useStableCallback(
    (seen: boolean, snapshot: DeviceSnapshot | undefined, how: string) => {
      if (!seen) return;
      if (!snapshot) {
        if (window.desktopBridge?.readTmux) refresh();
        else plain();
        return;
      }
      if (snapshot.kind === "error" && snapshot.code === "busy") {
        // Only a few devices are read at once; this one waits for its turn.
        const timer = setTimeout(refresh, BUSY_RETRY_MS);
        return () => clearTimeout(timer);
      }
      if (how === "auto" && snapshot.kind !== "loading" && sessions.length === 0) plain();
    },
  );
  // oxlint-disable-next-line ntpo/react-effect-budget -- Reads the device when the place is first seen, and goes on when its answer leaves nothing to choose.
  useEffect(() => settle(visible, snapshot, mode), [settle, visible, snapshot, mode]);

  if (!visible) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">
          {ko ? "어떤 tmux로 들어갈까요?" : "Which tmux session?"}
        </p>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          aria-label={ko ? "tmux 목록 새로고침" : "Refresh tmux sessions"}
          disabled={loading}
          onClick={refresh}
        >
          <RefreshCwIcon aria-hidden />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
        {sessions.map(({ pane, windows, startedAt }) => {
          const started = formatReportDate(startedAt, ko ? "ko" : "en");
          return (
            <button
              key={pane.session}
              type="button"
              onClick={() =>
                onEnter({
                  title: tmuxPaneTitle(pane),
                  target: { alias, mode: "attach", pane: pane.key },
                })
              }
              className="flex shrink-0 flex-col rounded-md border border-border px-3 py-1.5 text-left hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span className="truncate text-sm font-medium text-foreground">{pane.name}</span>
              <span className="truncate text-xs text-foreground">
                {ko ? `창 ${windows}개` : windows === 1 ? "1 window" : `${windows} windows`}
                {started ? ` · ${started}` : ""}
              </span>
            </button>
          );
        })}
        {sessions.length === 0 && (
          <p role="status" className="text-xs text-foreground">
            {error && snapshot?.kind === "error" && snapshot.code !== "busy"
              ? error[ko ? 0 : 1]
              : snapshot?.kind === "list"
                ? ko
                  ? "이 서버에 열려 있는 tmux가 없어요."
                  : "This host has no open tmux session."
                : ko
                  ? "서버의 tmux를 확인하는 중이에요…"
                  : "Reading tmux sessions…"}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={plain}>
          {ko ? "일반 터미널" : "Plain terminal"}
        </Button>
        {hasTmux && (
          <Button
            type="button"
            size="sm"
            onClick={() =>
              onEnter({ title: ko ? "새 tmux" : "New tmux", target: { alias, mode: "task" } })
            }
          >
            {ko ? "새 tmux 시작" : "Start new tmux"}
          </Button>
        )}
      </div>
    </div>
  );
}
