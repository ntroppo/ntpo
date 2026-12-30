import type { DesktopTmuxCloseResult } from "@ntpo/contracts";
import { useState } from "react";

import { TrashIcon } from "../solar";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { readablePanes, terminalState, useDeviceTasks } from "./deviceTasks";
import { deviceTerminalErrors } from "./deviceTerminalErrors";
import { programOf } from "./fleetTopologyModel";

type FailureCode = Extract<DesktopTmuxCloseResult, { kind: "error" }>["code"];

function failureText(code: FailureCode, ko: boolean): string {
  if (code === "stale")
    return ko
      ? "세션이 바뀌어서 삭제하지 않았어요."
      : "The session changed, so it was not deleted.";
  if (code === "ssh" || code === "timeout")
    return ko
      ? "연결이 끊겨서 삭제됐는지 확인하지 못했어요."
      : "The connection dropped, so the deletion is not confirmed.";
  return deviceTerminalErrors[code][ko ? 0 : 1];
}

/** Ends one tmux session after a confirmation that names what still runs in it. */
export function TmuxSessionDelete({
  alias,
  session,
  name,
  ko,
}: {
  readonly alias: string;
  readonly session: string;
  readonly name: string;
  readonly ko: boolean;
}) {
  const { devices, refresh } = useDeviceTasks();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeSession = window.desktopBridge?.closeTmuxSession;
  if (!closeSession) return null;

  const snapshot = devices.get(alias);
  const reading = snapshot?.kind === "loading";
  // The whole session ends, so panes that a filter hides from the list count too.
  const panes = (readablePanes(snapshot) ?? []).filter(
    (pane) => pane.session === session && !pane.jobState,
  );
  const running = new Set(
    panes.flatMap((pane) => {
      const state = terminalState(pane);
      return state === "running" || state === "unknown" ? [programOf(pane.command)] : [];
    }),
  );
  const programs = [...running].filter(Boolean).join(", ");
  const label = ko ? `${name} 세션 삭제` : `Delete session ${name}`;

  const ask = () => {
    setError(null);
    setOpen(true);
    // The list can be minutes old, and the confirmation says what ends with the session.
    void refresh(alias);
  };
  const remove = async () => {
    const pane = panes[0];
    if (!pane) return;
    setDeleting(true);
    setError(null);
    let result: DesktopTmuxCloseResult;
    try {
      result = await closeSession({ alias, pane: pane.key });
    } catch {
      result = { kind: "error", code: "ssh" };
    }
    setDeleting(false);
    if (result.kind === "closed") setOpen(false);
    else setError(failureText(result.code, ko));
    if (result.kind === "closed" || result.code === "stale") void refresh(alias);
  };

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={label}
              disabled={reading || deleting}
              onClick={ask}
            />
          }
        >
          <TrashIcon aria-hidden />
        </TooltipTrigger>
        <TooltipPopup>{ko ? "세션 삭제" : "Delete session"}</TooltipPopup>
      </Tooltip>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!deleting) setOpen(next);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ko ? `${name} 세션을 삭제할까요?` : `Delete session ${name}?`}
            </AlertDialogTitle>
            {programs ? (
              <AlertDialogDescription>
                {ko ? `실행 중인 ${programs}도 함께 종료돼요.` : `This also ends ${programs}.`}
              </AlertDialogDescription>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive-foreground">
                {error}
              </p>
            ) : null}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" disabled={deleting} />}>
              {ko ? "취소" : "Cancel"}
            </AlertDialogClose>
            <Button
              variant="destructive"
              disabled={reading || deleting || panes.length === 0}
              aria-busy={deleting}
              onClick={() => void remove()}
            >
              {ko ? "삭제" : "Delete"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
