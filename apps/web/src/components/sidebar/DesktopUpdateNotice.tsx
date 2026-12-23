import type { DesktopUpdateState } from "@ntpo/contracts";
import { useGT } from "gt-react";
import { ChevronDownIcon, TriangleAlertIcon, XIcon } from "../solar";
import { Button } from "../ui/button";
import { desktopVersionLabel, translateDesktopUpdateMessage } from "../desktopUpdate.logic";

function VersionChange({ current, target }: { current: string; target: string }) {
  const from = desktopVersionLabel(current);
  const to = desktopVersionLabel(target);
  const pair = (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 tabular-nums">
      <span className="[overflow-wrap:anywhere]">{current}</span>
      <span>→</span>
      <span className="[overflow-wrap:anywhere]">{target}</span>
    </span>
  );
  if (from === current && to === target && current.length + target.length < 38) return pair;
  return (
    <details className="group">
      <summary className="inline-flex max-w-full cursor-pointer list-none items-center gap-1 rounded-sm transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="[overflow-wrap:anywhere]">{from === to ? to : from + " → " + to}</span>
        <ChevronDownIcon
          aria-hidden
          className="size-3.5 shrink-0 motion-safe:transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-1.5 grid gap-1 font-mono text-2xs leading-4 tabular-nums select-text">
        <span className="[overflow-wrap:anywhere]">{current}</span>
        <span className="text-foreground [overflow-wrap:anywhere]">→ {target}</span>
      </div>
    </details>
  );
}

export function DesktopUpdateNotice({
  state,
  target,
  preStageLabel,
  disabled,
  install,
  onClose,
  onAction,
}: {
  state: DesktopUpdateState;
  target: string;
  preStageLabel: string | null;
  disabled: boolean;
  install: boolean;
  onClose: () => void;
  onAction: () => void;
}) {
  const gt = useGT();
  const notice = translateDesktopUpdateMessage(state.installationNotice, gt);
  return (
    <aside
      aria-label={gt("Update available")}
      className="fixed right-3 bottom-12 z-40 w-86 max-w-[calc(100vw-1.5rem)] rounded-xl border border-foreground/10 bg-popover p-4 text-popover-foreground shadow-lg motion-safe:transition-all motion-safe:duration-150 starting:translate-y-1 starting:opacity-0 sm:right-5"
    >
      <div className="flex items-center gap-2.5">
        <TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
        <strong role="status" className="min-w-0 flex-1 text-sm font-semibold">
          {gt("Update failed")}
        </strong>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt("Close")}
          onClick={onClose}
        >
          <XIcon className="size-4" />
        </Button>
      </div>
      <div className="mt-2 text-xs leading-5 text-muted-foreground">
        <VersionChange current={state.currentVersion} target={target} />
      </div>
      {!install ? (
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          {gt("The app will restart when the download finishes.")}
        </p>
      ) : null}
      <Button
        type="button"
        size="sm"
        className="mt-3 w-full"
        disabled={disabled}
        onClick={onAction}
      >
        {gt("Retry")}
      </Button>
      {install &&
      (state.pendingRestartReason === "busy" || state.pendingRestartReason === "unknown") ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {gt("It also installs when you quit ntpo.")}
        </p>
      ) : null}
      {notice ? (
        <p className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{notice}</p>
      ) : null}
      {preStageLabel ? (
        <p className="mt-2 text-xs text-muted-foreground tabular-nums">{preStageLabel}</p>
      ) : null}
    </aside>
  );
}
