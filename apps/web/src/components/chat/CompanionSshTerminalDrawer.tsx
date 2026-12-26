import { uuidV4Unsafe } from "effect/crypto/SecureRandom";
import { lazy, Suspense, useRef, useState } from "react";
import { ExternalLinkIcon, PanelRightIcon } from "~/components/solar";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { useDeviceTerminalTabs } from "../fleet/deviceTerminalTabs";
import { CONNECTED_MS } from "../fleet/useTmuxConnections";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

const DeviceTerminal = lazy(() => import("../fleet/DeviceTerminal"));

interface CompanionSshTerminalDrawerProps {
  readonly open: boolean;
  readonly sshAlias: string;
  readonly serverLabel: string;
  readonly connected: boolean;
  readonly onClose: () => void;
}

/** Sits beside the chat, or covers it when the chat lane (`design-canvas`) is narrow. */
export function CompanionSshTerminalDrawer({
  open,
  sshAlias,
  serverLabel,
  connected,
  onClose,
}: CompanionSshTerminalDrawerProps) {
  const ko = useResearchLocale() === "ko";
  const terminals = useDeviceTerminalTabs();
  if (!open) return null;
  const available = window.desktopBridge?.openDeviceTerminal !== undefined;
  const terminalLabel = ko ? "터미널" : "Terminal";
  const title = `${serverLabel} · ${terminalLabel}`;
  const openInTabLabel = ko ? "새 탭으로 열기" : "Open in tab";
  const collapseLabel = ko ? "접기" : "Collapse";
  const statusLabel = connected
    ? ko
      ? "서버 연결됨"
      : "Server connected"
    : ko
      ? "서버 연결 안 됨"
      : "Server not connected";
  return (
    <aside
      aria-label={ko ? "서버 터미널" : "Server terminal"}
      className="absolute inset-0 z-30 flex min-h-0 min-w-0 flex-col border-l border-border/70 bg-background @3xl/design-canvas:relative @3xl/design-canvas:w-96 @3xl/design-canvas:shrink-0"
    >
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border/70 px-3">
        <span
          role="img"
          aria-label={statusLabel}
          className={cn(
            "size-2 shrink-0 rounded-full",
            connected ? "bg-success" : "border border-muted-foreground",
          )}
        />
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{title}</h2>
        <div className="flex shrink-0 items-center gap-1">
          {available && terminals ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={openInTabLabel}
                    onClick={() =>
                      terminals.open({
                        target: { alias: sshAlias, mode: "shell" },
                        title: terminalLabel,
                      })
                    }
                  />
                }
              >
                <ExternalLinkIcon aria-hidden />
              </TooltipTrigger>
              <TooltipPopup side="bottom">{openInTabLabel}</TooltipPopup>
            </Tooltip>
          ) : null}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  aria-label={collapseLabel}
                  onClick={onClose}
                />
              }
            >
              <PanelRightIcon aria-hidden />
            </TooltipTrigger>
            <TooltipPopup side="bottom">{collapseLabel}</TooltipPopup>
          </Tooltip>
        </div>
      </header>
      {available ? (
        <CompanionTerminalSession
          key={sshAlias}
          alias={sshAlias}
          title={title}
          ko={ko}
          onClose={onClose}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 px-6 text-center">
          <p className="text-sm font-medium text-foreground">
            {ko
              ? "데스크톱 앱에서 SSH 터미널을 바로 열 수 있어요."
              : "You can open an SSH terminal right here in the desktop app."}
          </p>
          <p className="text-xs text-muted-foreground">
            {ko
              ? "브라우저에서는 대화를 계속할 수 있어요."
              : "You can keep chatting in the browser."}
          </p>
        </div>
      )}
    </aside>
  );
}

function CompanionTerminalSession({
  alias,
  title,
  ko,
  onClose,
}: {
  readonly alias: string;
  readonly title: string;
  readonly ko: boolean;
  readonly onClose: () => void;
}) {
  const [id] = useState(() => uuidV4Unsafe());
  const [connection, setConnection] = useState(0);
  const [neverConnected, setNeverConnected] = useState(false);
  const openedAt = useRef<number | null>(null);
  return (
    <Suspense
      fallback={
        <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
          {ko ? "터미널을 준비하고 있어요." : "Preparing the terminal."}
        </p>
      }
    >
      <DeviceTerminal
        request={{
          id,
          workspace: id,
          target: { alias, mode: "shell" },
          title,
          ended: neverConnected,
          connection,
        }}
        ko={ko}
        visible
        // A slow connection must not take the keyboard from someone typing in the composer.
        focused={false}
        onReconnect={() => {
          openedAt.current = null;
          setNeverConnected(false);
          setConnection((current) => current + 1);
        }}
        onClose={onClose}
        onOpen={() => {
          openedAt.current = Date.now();
        }}
        onScreenSwitch={() => {}}
        onEnd={() =>
          setNeverConnected(
            openedAt.current === null || Date.now() - openedAt.current < CONNECTED_MS,
          )
        }
      />
    </Suspense>
  );
}
