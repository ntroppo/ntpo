import { formatReportDate } from "../../research/ui";
import { ChevronDownIcon } from "../solar";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuShortcut, MenuTrigger } from "../ui/menu";
import type { TerminalTab, TerminalTarget } from "./deviceTerminalTabs";
import { sessionKey, tmuxPaneTitle } from "./terminalWorkspacesStore";
import { tabSession, useDeviceSessions } from "./useDeviceSessions";

/** Moves an open terminal to another tmux session of the same device. */
export function TmuxMenu({
  tab,
  ko,
  onEnter,
}: {
  readonly tab: TerminalTab;
  readonly ko: boolean;
  readonly onEnter: (terminal: TerminalTarget) => void;
}) {
  const { alias } = tab.target;
  const { sessions, snapshot, loading, error, hasTmux, refresh } = useDeviceSessions(alias);
  const current = tab.choose ? null : tabSession(tab);
  return (
    <Menu
      onOpenChange={(open) => {
        if (open && !loading) refresh();
      }}
    >
      <MenuTrigger
        render={
          <Button
            type="button"
            size="micro"
            variant="ghost-muted"
            aria-label={ko ? `${alias} tmux 고르기` : `Choose tmux on ${alias}`}
          />
        }
      >
        tmux
        <ChevronDownIcon aria-hidden />
      </MenuTrigger>
      <MenuPopup align="end" className="w-60">
        {sessions.map(({ pane, startedAt }) => {
          const shown = sessionKey(pane.key) === current;
          return (
            <MenuItem
              key={pane.session}
              disabled={shown}
              onClick={() =>
                onEnter({
                  title: tmuxPaneTitle(pane),
                  target: { alias, mode: "attach", pane: pane.key },
                })
              }
            >
              <span className="min-w-0 flex-1 truncate">{pane.name}</span>
              <MenuShortcut>
                {shown
                  ? ko
                    ? "보는 중"
                    : "Current"
                  : formatReportDate(startedAt, ko ? "ko" : "en")}
              </MenuShortcut>
            </MenuItem>
          );
        })}
        {sessions.length === 0 && (
          <p role="status" className="px-2 py-1.5 text-xs text-foreground">
            {error
              ? error[ko ? 0 : 1]
              : snapshot?.kind === "list"
                ? ko
                  ? "열려 있는 tmux가 없어요."
                  : "No open tmux session."
                : ko
                  ? "tmux를 확인하는 중이에요…"
                  : "Reading tmux sessions…"}
          </p>
        )}
        <MenuSeparator />
        <MenuItem
          disabled={!hasTmux}
          onClick={() =>
            onEnter({ title: ko ? "새 tmux" : "New tmux", target: { alias, mode: "task" } })
          }
        >
          {ko ? "새 tmux 시작" : "Start new tmux"}
        </MenuItem>
        <MenuItem
          onClick={() =>
            onEnter({ title: ko ? "터미널" : "Terminal", target: { alias, mode: "shell" } })
          }
        >
          {ko ? "일반 터미널로 바꾸기" : "Switch to a plain terminal"}
        </MenuItem>
        <MenuItem closeOnClick={false} disabled={loading} onClick={refresh}>
          {ko ? "목록 새로고침" : "Refresh list"}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
