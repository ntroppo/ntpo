import { createPortal } from "react-dom";
import { useGT } from "gt-react";
import { useResearchLocale } from "~/research/i18n";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  sshRuntimeBuildOrder,
  sshRuntimeCanBeUpdated,
  sshRuntimePhaseText,
  sshKeyAuthInstructionText,
  sshRuntimeRecoveryText,
  sshRuntimeStatusText,
  sshRuntimeTargetKey,
} from "@ntpo/client-runtime/state/sshRuntime";
import {
  buildSshKeyAuthInstructions,
  type DesktopSshEnvironmentTarget,
  type DesktopSshPreparationProgress,
  type EnvironmentId,
  type SshRuntimeUpdateMode,
} from "@ntpo/contracts";
import { useContext, useEffect, useRef, useState } from "react";

import { sshRuntime } from "~/state/sshRuntime";
import { useCheckForUpdateWhenHostIsNewer } from "../sidebar/newerHostUpdateCheck";
import { preparationKo } from "../connectionProgressKo";
import { koreanRuntimeStatus } from "./ConnectionsSettings.logic";
import { Button } from "../ui/button";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";

type SshRuntimeSettingsRowProps = {
  readonly target: DesktopSshEnvironmentTarget;
  readonly environmentId: EnvironmentId;
  readonly enabled: boolean;
  readonly pendingAdd?: boolean;
  readonly refreshHost?: HTMLDivElement | null;
  readonly connecting?: boolean;

  readonly settled?: boolean;
  readonly preparationInSubtitle?: boolean;
  readonly preparationProgress?: Pick<DesktopSshPreparationProgress, "phase">;
  readonly originLabel?: string;
  readonly onRetry?: () => void;

  readonly onRefreshConnection?: (() => void) | undefined;
  readonly onReviewTrust?: () => void;
  readonly onOpenApproval?: () => void;
};

export function SshRuntimeSettingsRow(props: SshRuntimeSettingsRowProps) {
  return (
    <SshRuntimeSettingsRowContent
      key={`${sshRuntimeTargetKey(props)}:${props.enabled}`}
      {...props}
    />
  );
}

function SshRuntimeSettingsRowContent({
  target,
  environmentId,
  enabled,
  onRetry,
  onRefreshConnection,
  refreshHost,
  originLabel,
  pendingAdd,
  connecting,
  settled,
  preparationProgress,
  preparationInSubtitle,
  onReviewTrust,
  onOpenApproval,
}: SshRuntimeSettingsRowProps) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const ko = useResearchLocale() === "ko";
  const { alias, hostname, username, port } = target;
  const [input] = useState(() => ({ environmentId, target: { alias, hostname, username, port } }));
  const result = useAtomValue(sshRuntime.statusAtom(input));
  const stale = settled === true && result?.status?.state === "preparing";
  const status = stale ? undefined : result?.status;
  useCheckForUpdateWhenHostIsNewer([status?.runtimeVersion]);
  const phase =
    preparationProgress !== undefined
      ? preparationProgress.phase
      : status?.state === "preparing"
        ? (status.phase ?? "connecting")
        : null;
  const phaseText =
    enabled && phase !== null ? (ko ? preparationKo[phase] : sshRuntimePhaseText(phase, gt)) : null;
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const lifetime = useRef(0);

  useEffect(() => {
    lifetime.current += 1;
    if (enabled) void sshRuntime.refresh.run(registry, input);
    else {
      sshRuntime.forget(registry, input);
    }
    return () => {
      lifetime.current += 1;
      sshRuntime.invalidate(registry, input);
    };
  }, [registry, input, enabled]);

  useEffect(() => {
    if (!enabled || (settled === true && !busy)) return;
    const state = result?.status?.state;
    const delay =
      connecting || busy || state === "preparing"
        ? 1_000
        : state === "update_waiting"
          ? 10_000
          : null;
    if (delay === null) return;
    const timer = setTimeout(() => void sshRuntime.refresh.run(registry, input), delay);
    return () => clearTimeout(timer);
  }, [registry, input, result, enabled, busy, connecting, settled]);

  const wasConnecting = useRef(connecting);
  useEffect(() => {
    if (wasConnecting.current && !connecting && enabled)
      void sshRuntime.refresh.run(registry, input);
    wasConnecting.current = connecting;
  }, [registry, input, enabled, connecting]);

  const update = async (mode: SshRuntimeUpdateMode) => {
    if (!enabled || busy) return;
    const generation = lifetime.current;
    setBusy(true);
    setCommandError(null);
    const outcome = await sshRuntime.update.run(registry, { ...input, mode });
    if (generation === lifetime.current) {
      setBusy(false);
      if (outcome._tag === "Failure")
        setCommandError(
          gt("Couldn't update the runtime on {host}. Try again.", {
            host: target.alias || target.hostname,
          }),
        );
    }
  };
  const canUpdate =
    !connecting &&
    status !== undefined &&
    sshRuntimeCanBeUpdated(status) &&
    (status.state === "update_waiting" ||
      status.state === "failed" ||
      status.state === "stopped" ||
      (status.state === "ready" && (sshRuntimeBuildOrder(status) ?? 0) < 0));
  const authInstructions =
    status?.keyAuth ??
    (status?.state === "auth_failed" && originLabel
      ? buildSshKeyAuthInstructions({
          originLabel,
          host: target.alias || target.hostname,
          user: target.username ?? "your SSH user",
          port: target.port ?? 22,
          ...(status.publicKey ? { publicKey: status.publicKey, generatedKey: true } : {}),
        })
      : null);
  const recovery =
    (result?.kind === "error" && result.code === "host_unreachable") ||
    (status?.state === "untrusted" && onReviewTrust)
      ? null
      : authInstructions
        ? sshKeyAuthInstructionText(authInstructions.instruction, gt)
        : status === undefined
          ? null
          : sshRuntimeRecoveryText(status, gt);
  const fix = result?.kind === "error" ? result.fix : status?.failure?.fix;
  const copyCommand = authInstructions?.command ?? fix?.command;
  const showRetry =
    onRetry !== undefined &&
    (status?.state === "auth_failed" || result?.kind === "error" || status?.state === "failed");
  const publicKey = status?.keyAuth?.publicKey ?? status?.publicKey;
  const copyText = publicKey ?? copyCommand;
  const errorMessage =
    result?.kind === "error"
      ? result.code === "host_unreachable"
        ? ko
          ? `${target.alias || target.hostname}에 연결할 수 없어요. 장비와 네트워크를 확인한 뒤 다시 시도해 주세요.`
          : `Can't reach ${target.alias || target.hostname}. Check that it's running and reachable, then try again.`
        : result.message
      : null;

  const refresh = !showRetry ? (
    <Button
      variant="ghost"
      size="sm"
      disabled={!enabled || busy}
      onClick={() => {
        void sshRuntime.refresh.run(registry, input);
        onRefreshConnection?.();
      }}
    >
      {ko ? "상태 새로고침" : "Refresh status"}
    </Button>
  ) : null;
  return (
    <div className="max-w-lg space-y-1 text-sm text-muted-foreground">
      {!preparationInSubtitle ? (
        <p role="status" aria-live="polite">
          {phaseText}
        </p>
      ) : null}
      {status ? (
        <div>
          {pendingAdd && status.state !== "preparing" && phaseText === null ? (
            <p>{ko ? koreanRuntimeStatus(status, gt) : sshRuntimeStatusText(status, gt)}</p>
          ) : null}
          {recovery && status.state !== "trust_pending" && phaseText === null ? (
            <p>
              {recovery}
              {status.state === "auth_failed" ? ` ${gt("ntpo connects with SSH keys only.")}` : ""}
            </p>
          ) : null}
          {status.state === "trust_pending" ? (
            onOpenApproval ? (
              <Button variant="link" size="xs" onClick={onOpenApproval}>
                {ko ? "호스트 승인 카드 열기" : "Open the host approval card"}
              </Button>
            ) : (
              <p>
                {ko
                  ? "원래 대화에서 요청을 확인해 주세요."
                  : "Review the request in its original thread."}
              </p>
            )
          ) : null}
        </div>
      ) : null}
      {errorMessage && phaseText === null ? <p role="alert">{errorMessage}</p> : null}
      {result?.kind === "error" &&
      result.code !== "host_unreachable" &&
      fix &&
      recovery === null &&
      phaseText === null ? (
        <p>{fix.instruction}</p>
      ) : null}
      {commandError && result?.kind !== "error" && phaseText === null ? (
        <p role="alert">{commandError}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {status?.state === "untrusted" && onReviewTrust ? (
          <Button variant="outline" size="xs" disabled={busy} onClick={onReviewTrust}>
            {ko ? "지문 확인" : "Review fingerprint"}
          </Button>
        ) : null}
        {showRetry ? (
          <Button variant="outline" size="xs" disabled={busy} onClick={onRetry}>
            {ko ? "다시 시도" : "Retry"}
          </Button>
        ) : null}
        {canUpdate ? (
          status?.state === "update_waiting" ? (
            <Button
              variant="outline"
              size="xs"
              disabled={!enabled || busy}
              onClick={() => setConfirmOpen(true)}
            >
              {ko ? "지금 업데이트" : "Update now"}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="xs"
              disabled={!enabled || busy}
              onClick={() => void update("when_idle")}
            >
              {ko ? "런타임 업데이트" : "Update runtime"}
            </Button>
          )
        ) : null}
        {refreshHost === undefined
          ? refresh
          : refreshHost && refresh
            ? createPortal(refresh, refreshHost)
            : null}
        {copyText && !(result?.kind === "error" && result.code === "host_unreachable") ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={() =>
              void navigator.clipboard
                .writeText(copyText)
                .catch(() =>
                  setCommandError(
                    publicKey
                      ? gt("Could not copy the public key. Try again.")
                      : gt("Could not copy the command. Try again."),
                  ),
                )
            }
          >
            {publicKey
              ? ko
                ? "공개 키 복사"
                : "Copy public key"
              : ko
                ? "설정 명령 복사"
                : "Copy setup command"}
          </Button>
        ) : null}
      </div>
      <AlertDialog
        open={confirmOpen && enabled && status?.state === "update_waiting"}
        onOpenChange={setConfirmOpen}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{ko ? "지금 업데이트" : "Update now"}</AlertDialogTitle>
            <AlertDialogDescription>
              {gt(
                "Running agent work gets up to a minute to finish, then continues on the new version.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              {gt("Cancel")}
            </AlertDialogClose>
            <Button
              disabled={!enabled || busy || status?.state !== "update_waiting"}
              onClick={() => {
                setConfirmOpen(false);
                void update("now");
              }}
            >
              {ko ? "지금 업데이트" : "Update now"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
