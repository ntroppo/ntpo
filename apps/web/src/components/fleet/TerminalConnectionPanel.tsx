import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { MAX_RETRIES } from "./openTerminals";
import type { TerminalRetry } from "./useTmuxConnections";

function Countdown({ at, count, ko }: { at: number; count: string; ko: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line ntpo/react-effect-budget -- The clock is outside React; it only runs while a wait is on screen.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(1, Math.ceil((at - now) / 1000));
  return ko ? `${seconds}초 뒤에 다시 시도해요${count}` : `Trying again in ${seconds}s${count}`;
}

/** Covers a terminal that is not connected, with the way back. */
export function TerminalConnectionPanel({
  alias,
  retry,
  closed,
  reason,
  ko,
  onReconnect,
  onChoose,
  onClose,
}: {
  readonly alias: string;
  readonly retry: TerminalRetry | undefined;
  /** The terminal ended by itself, rather than losing its connection. */
  readonly closed: boolean;
  readonly reason: string;
  readonly ko: boolean;
  readonly onReconnect: () => void;
  readonly onChoose?: (() => void) | undefined;
  readonly onClose: () => void;
}) {
  const count = retry ? ` (${retry.attempt}/${MAX_RETRIES})` : "";
  return (
    <div
      role="status"
      className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 scrollbar-gutter-both overflow-y-auto bg-background p-4 text-center"
    >
      <p className="text-sm font-semibold text-foreground">
        {retry
          ? ko
            ? "다시 연결하는 중이에요"
            : "Reconnecting"
          : closed
            ? ko
              ? "터미널이 종료됐어요"
              : "Terminal ended"
            : ko
              ? "연결하지 못했어요"
              : "Could not connect"}
      </p>
      <p className="text-xs wrap-anywhere text-foreground">{alias}</p>
      <p className="text-xs text-foreground tabular-nums">
        {!retry ? (
          reason
        ) : retry.at === null ? (
          (ko ? "연결하고 있어요" : "Connecting") + count
        ) : (
          <Countdown key={retry.at} at={retry.at} count={count} ko={ko} />
        )}
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Button type="button" size="sm" disabled={retry?.at === null} onClick={onReconnect}>
          {retry ? (ko ? "지금 연결" : "Connect now") : ko ? "다시 연결" : "Reconnect"}
        </Button>
        {onChoose ? (
          <Button type="button" size="sm" variant="outline" onClick={onChoose}>
            {ko ? "tmux 고르기" : "Choose tmux"}
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          {ko ? "닫기" : "Close"}
        </Button>
      </div>
    </div>
  );
}
