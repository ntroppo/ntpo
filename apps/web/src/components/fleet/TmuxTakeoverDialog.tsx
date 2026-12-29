import type { DesktopTmuxPane } from "@ntpo/contracts";
import { useState, useSyncExternalStore } from "react";

import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogAction,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { toastManager } from "~/components/ui/toast";
import { useDeviceActions } from "./deviceTasks";
import {
  canOpenTerminalWorkspaces,
  useTerminalWorkspaceLauncher,
} from "./terminalWorkspaceRequest";
import { tmuxPaneTitle } from "./terminalWorkspacesStore";
import { canSafelyCloseTmuxPane } from "./tmuxChatTakeover";

const SKIP_IDLE_STORAGE_KEY = "ntpo.fleet.skipIdleTmuxTakeoverModal";

export interface TmuxTakeoverGuideRequest {
  readonly pane: DesktopTmuxPane;
  readonly sshAlias: string | null;
  readonly serverLabel: string;
  readonly ko: boolean;
  readonly hasSiblingPanes: boolean;
}

interface TmuxTakeoverGuideState {
  readonly open: boolean;
  readonly request: TmuxTakeoverGuideRequest | null;
}

let state: TmuxTakeoverGuideState = { open: false, request: null };
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): TmuxTakeoverGuideState {
  return state;
}

function readSkipIdlePreference(): boolean {
  try {
    return window.localStorage.getItem(SKIP_IDLE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeSkipIdlePreference(skip: boolean): void {
  try {
    if (skip) window.localStorage.setItem(SKIP_IDLE_STORAGE_KEY, "1");
    else window.localStorage.removeItem(SKIP_IDLE_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

/**
 * Opens the post-takeover guidance modal. Returns false when the person opted out for idle panes
 * so the caller can fall back to a lightweight toast. Active/unknown warnings are never skipped.
 */
export function openTmuxTakeoverGuide(request: TmuxTakeoverGuideRequest): boolean {
  if (canSafelyCloseTmuxPane(request.pane) && readSkipIdlePreference()) {
    return false;
  }
  state = { open: true, request };
  notify();
  return true;
}

function closeTmuxTakeoverGuide(): void {
  if (!state.open) return;
  state = { open: false, request: state.request };
  notify();
}

export function resetTmuxTakeoverGuideForTest(): void {
  state = { open: false, request: null };
  writeSkipIdlePreference(false);
  notify();
}

export function TmuxTakeoverDialogHost() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const { refresh } = useDeviceActions();
  const launcher = useTerminalWorkspaceLauncher();
  const request = snapshot.request;
  const [trackedRequest, setTrackedRequest] = useState<TmuxTakeoverGuideRequest | null>(request);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [skipIdle, setSkipIdle] = useState(false);
  const [forcedActive, setForcedActive] = useState(false);
  const [recheckedPane, setRecheckedPane] = useState<DesktopTmuxPane | null>(null);

  if (request !== trackedRequest) {
    setTrackedRequest(request);
    setClosing(false);
    setError(null);
    setSkipIdle(false);
    setForcedActive(false);
    setRecheckedPane(null);
  }

  const ko = request?.ko ?? true;
  const effectivePane = recheckedPane ?? request?.pane ?? null;
  const isSafe =
    request !== null &&
    effectivePane !== null &&
    !forcedActive &&
    canSafelyCloseTmuxPane(effectivePane);
  const needsApproval = effectivePane?.agentState === "needs_approval";
  const closeFn = typeof window === "undefined" ? undefined : window.desktopBridge?.closeTmuxPane;
  const canCloseNow =
    isSafe && request !== null && request.sshAlias !== null && closeFn !== undefined;
  const canOpenTerminal =
    request !== null && request.sshAlias !== null && canOpenTerminalWorkspaces();

  const dismiss = () => {
    closeTmuxTakeoverGuide();
  };

  const handleKeepOpen = () => {
    if (isSafe && skipIdle) {
      writeSkipIdlePreference(true);
    }
    dismiss();
  };

  const handleOpenTerminal = () => {
    if (request === null || request.sshAlias === null) return;
    launcher.openTerminal({
      target: { alias: request.sshAlias, mode: "attach", pane: request.pane.key },
      title: tmuxPaneTitle(request.pane),
    });
    dismiss();
  };

  const handleClosePane = async () => {
    if (request === null || request.sshAlias === null || closeFn === undefined || closing) return;
    const activeRequest = request;
    const isStaleRequest = () => state.request !== activeRequest;
    const alias = request.sshAlias;
    const targetPane = request.pane;
    setClosing(true);
    setError(null);
    try {
      const readTmux = window.desktopBridge?.readTmux;
      if (readTmux !== undefined) {
        const check = await readTmux({ alias });
        if (isStaleRequest()) return;
        if (check.kind === "list") {
          const latest = check.panes.find((candidate) => candidate.key === targetPane.key);
          if (latest === undefined || latest.dead) {
            void refresh(alias);
            if (latest?.dead) {
              dismiss();
              toastManager.add({
                type: "info",
                title: ko ? "이미 종료된 tmux 창이에요" : "tmux pane already exited",
                description: ko ? "대화는 여기서 계속됩니다." : "Your chat continues here.",
              });
              return;
            }
            setError(
              ko
                ? "창 정보가 바뀌어 닫지 않았어요. 터미널에서 확인해 주세요."
                : "The pane changed or already closed. Check it in the terminal.",
            );
            return;
          }
          if (!canSafelyCloseTmuxPane(latest)) {
            setRecheckedPane(latest);
            setForcedActive(true);
            setError(
              latest.agentState === "needs_approval"
                ? ko
                  ? "tmux에서 승인을 기다리고 있어 창을 닫지 않았어요."
                  : "tmux is waiting for approval, so the pane was not closed."
                : ko
                  ? "tmux에서 작업이 다시 시작돼 창을 닫지 않았어요."
                  : "Work resumed in tmux, so the pane was not closed.",
            );
            return;
          }
        } else {
          setError(
            check.kind === "error" && check.code === "busy"
              ? ko
                ? "tmux 상태를 조회하는 중이에요. 잠시 후 다시 시도해 주세요."
                : "Checking tmux state. Try again in a moment."
              : ko
                ? "서버에 연결하지 못해 창 상태를 확인할 수 없어요. 창은 닫지 않았습니다."
                : "Could not reach the server to verify the pane state. The pane was not closed.",
          );
          return;
        }
      }

      const result = await closeFn({ alias, pane: targetPane.key });
      if (isStaleRequest()) return;
      if (result.kind === "closed") {
        if (skipIdle) writeSkipIdlePreference(true);
        void refresh(alias);
        dismiss();
        toastManager.add({
          type: "success",
          title: ko ? "tmux 창을 닫았어요" : "Closed tmux pane",
          description: ko ? "대화는 여기서 계속됩니다." : "Your chat continues here.",
        });
        return;
      }
      if (result.code === "stale") {
        setError(
          ko
            ? "창 정보가 바뀌어 닫지 않았어요. 터미널에서 확인해 주세요."
            : "The pane changed or already closed. Check it in the terminal.",
        );
        return;
      }
      setError(
        ko
          ? "서버에 연결하지 못해 창이 닫혔는지 확인할 수 없어요."
          : "Could not reach the server to confirm the pane closed.",
      );
    } catch {
      if (isStaleRequest()) return;
      setError(
        ko
          ? "서버에 연결하지 못해 창이 닫혔는지 확인할 수 없어요."
          : "Could not reach the server to confirm the pane closed.",
      );
    } finally {
      if (!isStaleRequest()) setClosing(false);
    }
  };

  const title =
    request === null
      ? ""
      : isSafe
        ? ko
          ? "이제 tmux 없이도 대화가 유지돼요"
          : "This chat now persists without tmux"
        : needsApproval
          ? ko
            ? "tmux에서 승인을 기다리고 있어요"
            : "tmux is waiting for approval"
          : ko
            ? "tmux에서 아직 작업 중이에요"
            : "tmux is still running";

  const description =
    request === null
      ? ""
      : isSafe
        ? ko
          ? `대화가 ${request.serverLabel}의 NTPO에 저장됐어요. 기존 ${request.pane.name} 창은 닫아도 됩니다. 열어 두면 여기서 나눈 새 대화가 tmux에 표시되지 않고, 양쪽에서 입력하면 대화가 갈라질 수 있어요.`
          : `This conversation is saved on NTPO (${request.serverLabel}). You can close the old ${request.pane.name} pane. If kept open, new messages here won't appear in tmux, and typing in both can diverge the session.`
        : ko
          ? `가져온 대화는 ${request.serverLabel}의 NTPO에 저장됐어요. 다만 지금 ${request.pane.name} 창을 닫으면 실행 중인 작업이 중단됩니다. 작업이 끝난 뒤 닫아 주세요.`
          : `The imported conversation is saved on NTPO (${request.serverLabel}). Closing the ${request.pane.name} pane now would interrupt the running work. Please close it after it finishes.`;

  const closeButtonLabel =
    request?.hasSiblingPanes === true
      ? ko
        ? "이 tmux 패널 닫기"
        : "Close this tmux pane"
      : ko
        ? "tmux 창 닫기"
        : "Close tmux pane";

  const terminalButtonLabel = needsApproval
    ? ko
      ? "터미널에서 승인하기"
      : "Approve in terminal"
    : ko
      ? "터미널에서 확인"
      : "Check in terminal";

  return (
    <Dialog
      open={snapshot.open && request !== null}
      onOpenChange={(open) => {
        if (!open && !closing) handleKeepOpen();
      }}
    >
      <DialogPopup showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {isSafe || error !== null ? (
          <DialogPanel>
            {error !== null ? (
              <p role="alert" className="text-sm text-destructive-foreground">
                {error}
              </p>
            ) : null}
            {isSafe ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <Checkbox
                  checked={skipIdle}
                  onCheckedChange={(checked) => setSkipIdle(checked === true)}
                />
                <span>{ko ? "대기 중일 때 다시 보지 않기" : "Don't show again when idle"}</span>
              </label>
            ) : null}
          </DialogPanel>
        ) : null}
        <DialogFooter>
          {isSafe ? (
            <>
              <DialogAction variant="outline" disabled={closing} onClick={handleKeepOpen}>
                {ko ? "열어 두기" : "Keep open"}
              </DialogAction>
              {canCloseNow ? (
                <Button
                  variant="default"
                  disabled={closing}
                  aria-busy={closing}
                  onClick={() => void handleClosePane()}
                >
                  {closing ? (ko ? "tmux 창 닫는 중…" : "Closing tmux pane…") : closeButtonLabel}
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <DialogAction variant="outline" onClick={dismiss}>
                {ko ? "채팅 계속하기" : "Continue chatting"}
              </DialogAction>
              {canOpenTerminal ? (
                <Button variant="default" onClick={handleOpenTerminal}>
                  {terminalButtonLabel}
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
