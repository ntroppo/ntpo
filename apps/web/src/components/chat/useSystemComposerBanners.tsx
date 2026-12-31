import { useStableCallback } from "../../hooks/useStableCallback";
import { type EnvironmentId } from "@ntpo/contracts";
import { type EnvironmentConnectionPresentation } from "@ntpo/client-runtime/connection";
import { useAtomValue } from "@effect/atom-react";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import { CopyIcon, HardDriveIcon, WifiOffIcon } from "~/components/solar";
import { useResearchLocale } from "~/research/i18n";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { environmentCatalog } from "../../connection/catalog";
import { ConnectionDiagnosisHeadline } from "../settings/ConnectionDiagnosisDetails";
import { isDesktopLocalConnectionTarget } from "../../connection/desktopLocal";
import {
  useEnvironmentDisconnectDelay,
  useEnvironmentStateHeldFor,
} from "../../hooks/useEnvironmentDisconnectDelay";
import { serverEnvironment } from "../../state/server";
import { type EnvironmentPresentation } from "../../state/environments";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";
import { ENVIRONMENT_RECONNECT_WARNING_GRACE_MS } from "../ChatView.logic";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ServerUpdateAction, serverUpdateStageLabel } from "../ServerUpdateAction";
import { useAutoBalanceUpdateBanner } from "./useAutoBalanceUpdateBanner";
import { ComposerServerUpdateIcon } from "./ComposerServerUpdateStatus";
import {
  buildVersionMismatchDismissalKey,
  dismissServerUpdateFailure,
  dismissVersionMismatch,
  isServerUpdateFailureDismissed,
  isVersionMismatchDismissed,
  resolveServerConfigVersionMismatch,
  resolveServerSelfUpdateCapability,
  serverUpdateGuidance,
  supportsDesktopAppUpdate,
  supportsServerUpdateThreadContinuation,
} from "../../versionSkew";
import { EnvironmentConnectionProgressLabel } from "../EnvironmentConnectionProgress";
import { connectionStatusText } from "@ntpo/client-runtime/connection";
import { runtimeDrainAtom } from "../../state/server";
import { useCopyConnectionDiagnostic } from "../../hooks/useCopyConnectionDiagnostic";
import { reconcileSshConnectionPresentation } from "@ntpo/client-runtime/connection";
import { OpenServerTerminalButton } from "./OpenServerTerminalButton";
import { useDiskSpaceNotice } from "../DiskSpaceNotice";
import { isDiskSpaceError } from "./remoteDiskGuard";
import { NO_THREAD_HOST_VALUE_ATOM, sshAliasAtom, telemetryDiskWarningAtom } from "./threadHost";

export type EnvironmentUnavailableState = {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly connection: EnvironmentConnectionPresentation;
};

interface SystemComposerBannersInput {
  readonly activeEnvironment: EnvironmentPresentation | null;
  readonly activeEnvironmentUnavailable: boolean;
  readonly activeEnvironmentUnavailableState: EnvironmentUnavailableState | null;
  readonly activeThreadEnvironmentId: EnvironmentId | null;
  readonly serverConfig: EnvironmentPresentation["serverConfig"] | null;
  readonly hasMultipleRegisteredEnvironments: boolean;
  readonly automaticEnvironment: boolean;
  readonly autoUpdateEnvironments: ReadonlyArray<EnvironmentPresentation>;
}

export function useSystemComposerBanners(input: SystemComposerBannersInput) {
  const {
    activeEnvironment,
    activeEnvironmentUnavailable,
    activeEnvironmentUnavailableState,
    activeThreadEnvironmentId,
    serverConfig,
    hasMultipleRegisteredEnvironments,
    automaticEnvironment,
    autoUpdateEnvironments,
  } = input;
  const ko = useResearchLocale() === "ko";
  const navigate = useNavigate();
  const copyConnectionDiagnostic = useCopyConnectionDiagnostic(activeEnvironment);
  const retryEnvironment = useAtomCommand(environmentCatalog.retryNow, { reportFailure: false });
  const setEnvironmentEnabled = useAtomCommand(environmentCatalog.setEnabled, {
    reportFailure: false,
  });
  const activeEnvironmentConnectionPhase = activeEnvironment?.connection.phase ?? "available";
  const activeReconnectingEnvironmentId =
    activeEnvironmentConnectionPhase === "connecting" ||
    activeEnvironmentConnectionPhase === "reconnecting"
      ? (activeEnvironment?.environmentId ?? null)
      : null;

  const reconnectWarningGraceElapsed = useEnvironmentStateHeldFor(
    activeReconnectingEnvironmentId,
    ENVIRONMENT_RECONNECT_WARNING_GRACE_MS,
  );
  const handleReconnectActiveEnvironment = async (environmentId: EnvironmentId) => {
    const result =
      activeEnvironment?.entry.enabled === false
        ? await setEnvironmentEnabled({ environmentId, enabled: true })
        : await retryEnvironment(environmentId);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: ko ? "다시 연결하지 못했어요" : "Could not reconnect environment",
          description:
            error instanceof Error
              ? error.message
              : ko
                ? "잠시 후 다시 시도해 주세요."
                : "Failed to reconnect.",
        }),
      );
    }
  };
  const handleReconnectActiveEnvironmentStable = useStableCallback(
    handleReconnectActiveEnvironment,
  );
  const disconnectDelayElapsed = useEnvironmentDisconnectDelay(
    activeEnvironmentUnavailable && activeEnvironment ? activeEnvironment.environmentId : null,
  );
  const canDisconnectActiveEnvironment =
    disconnectDelayElapsed &&
    activeEnvironment !== null &&
    activeEnvironment.entry.target._tag !== "PrimaryConnectionTarget" &&
    !isDesktopLocalConnectionTarget(activeEnvironment.entry.target);
  const [disconnectingEnvironment, setDisconnectingEnvironment] = useState(false);
  const handleDisconnectActiveEnvironment = async (environmentId: EnvironmentId) => {
    setDisconnectingEnvironment(true);
    const result = await setEnvironmentEnabled({ environmentId, enabled: false });
    setDisconnectingEnvironment(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: ko ? "연결을 해제하지 못했어요" : "Could not disconnect server",
            description:
              error instanceof Error
                ? error.message
                : ko
                  ? "잠시 후 다시 시도해 주세요."
                  : "Failed to disconnect.",
          }),
        );
      }
      return;
    }
    void navigate({ to: "/", replace: true });
  };
  const handleDisconnectActiveEnvironmentStable = useStableCallback(
    handleDisconnectActiveEnvironment,
  );
  const autoBalanceUpdateBanner = useAutoBalanceUpdateBanner(autoUpdateEnvironments);
  const versionMismatch = resolveServerConfigVersionMismatch(serverConfig);
  const versionMismatchDismissKey =
    versionMismatch && activeThreadEnvironmentId !== null
      ? buildVersionMismatchDismissalKey(activeThreadEnvironmentId, versionMismatch)
      : null;
  const [dismissedVersionMismatchKey, setDismissedVersionMismatchKey] = useState<string | null>(
    null,
  );
  const versionMismatchDismissed =
    versionMismatchDismissKey === dismissedVersionMismatchKey ||
    isVersionMismatchDismissed(versionMismatchDismissKey);
  const showVersionMismatchBanner =
    versionMismatch !== null && versionMismatchDismissKey !== null && !versionMismatchDismissed;
  const versionMismatchServerLabel =
    hasMultipleRegisteredEnvironments && activeThreadEnvironmentId !== null
      ? `${activeEnvironment?.label ?? serverConfig?.environment.label ?? activeThreadEnvironmentId}${ko ? " 서버" : " server"}`
      : ko
        ? "서버"
        : "server";
  const serverUpdateEnvironmentId = activeThreadEnvironmentId;
  const versionMismatchSelfUpdate = resolveServerSelfUpdateCapability(serverConfig);
  const versionMismatchInstallation = serverConfig?.environment.capabilities.serverInstallation;
  const versionMismatchDesktopAppUpdate = supportsDesktopAppUpdate(serverConfig);
  const versionMismatchThreadContinuation = supportsServerUpdateThreadContinuation(serverConfig);
  const serverUpdateState = useAtomValue(
    serverEnvironment.updateStateAtom(serverUpdateEnvironmentId),
  );
  const [dismissedServerUpdateState, setDismissedServerUpdateState] = useState<
    typeof serverUpdateState | null
  >(null);
  const runtimeDrain = useAtomValue(runtimeDrainAtom(serverUpdateEnvironmentId));
  const serverUpdateFailureDismissed =
    serverUpdateState === dismissedServerUpdateState ||
    isServerUpdateFailureDismissed(serverUpdateState);
  const supportsStorageUsage = serverConfig?.environment.capabilities.storageUsage === true;
  // A server that reports its own disk is watched for the whole app, by its own limits.
  const telemetryDiskWarning = useAtomValue(
    activeThreadEnvironmentId !== null && serverConfig !== null && !supportsStorageUsage
      ? telemetryDiskWarningAtom(activeThreadEnvironmentId)
      : NO_THREAD_HOST_VALUE_ATOM,
  );
  useDiskSpaceNotice(
    activeThreadEnvironmentId,
    activeEnvironment?.label ?? serverConfig?.environment.label ?? activeThreadEnvironmentId ?? "",
    telemetryDiskWarning,
    false,
  );
  const targetId =
    activeEnvironmentUnavailableState?.environmentId ??
    activeThreadEnvironmentId ??
    activeEnvironment?.environmentId ??
    null;
  const sshAlias = useAtomValue(
    targetId === null ? NO_THREAD_HOST_VALUE_ATOM : sshAliasAtom(targetId),
  );
  return (() => {
    const items: ComposerBannerStackItem[] = [];
    const updateRunning = serverUpdateState.status === "running";
    const unavailableConnection = activeEnvironmentUnavailableState
      ? reconcileSshConnectionPresentation(activeEnvironmentUnavailableState.connection)
      : null;
    const disconnectAction =
      canDisconnectActiveEnvironment && activeEnvironmentUnavailableState ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="xs"
                variant="ghost"
                disabled={disconnectingEnvironment}
                onClick={() =>
                  void handleDisconnectActiveEnvironmentStable(
                    activeEnvironmentUnavailableState.environmentId,
                  )
                }
              />
            }
          >
            {ko ? "연결 해제" : "Disconnect server"}
          </TooltipTrigger>
          <TooltipPopup side="top">
            {ko
              ? "이 서버의 대화를 숨겨요. 연결 설정에서 다시 켤 수 있어요."
              : "Hide this server's threads. Switch it on again in Connections."}
          </TooltipPopup>
        </Tooltip>
      ) : undefined;
    const environmentReconnecting =
      unavailableConnection !== null &&
      (unavailableConnection.phase === "connecting" ||
        unavailableConnection.phase === "reconnecting");
    const suppressUnavailableBanner =
      environmentReconnecting && (updateRunning || !reconnectWarningGraceElapsed);
    if (activeEnvironmentUnavailableState && unavailableConnection && !suppressUnavailableBanner) {
      const { label } = activeEnvironmentUnavailableState;
      const { error, failureSuppressed, sshPreparation } = unavailableConnection;
      const statusText = connectionStatusText(unavailableConnection);
      const diskFull = isDiskSpaceError(error) || isDiskSpaceError(statusText);
      // The title already names a setup step, so only a runtime that is ready adds something here.
      const runtimeReady = failureSuppressed && sshPreparation === undefined;
      const detail = error ?? (runtimeReady ? (ko ? "런타임 준비 완료" : statusText) : null);
      const describe = () => {
        if (diskFull) {
          return ko
            ? "서버 디스크가 가득 차서 ntpo 런타임을 시작할 수 없어요. 터미널에서 용량을 정리한 뒤 다시 연결해 주세요."
            : "The server disk is full, so the ntpo runtime cannot start. Open a terminal to free space, then reconnect.";
        }
        if (unavailableConnection.unreachable) {
          return ko
            ? "서버가 절전 상태이거나 네트워크에 연결되지 않았을 수 있어요. 자동으로 다시 시도해요."
            : "The host may be asleep or off the network. ntpo keeps trying.";
        }
        // Without an error the attempt is still running, so nothing has failed to explain.
        if (sshAlias !== null && error !== null && unavailableConnection.phase !== "unsupported") {
          return ko
            ? `원격 런타임에 연결하지 못했어요. 디스크 용량·권한을 확인하거나 터미널로 바로 접속할 수 있어요. · ${error}`
            : `Could not reach the remote runtime. Check disk space or permissions, or open a terminal. · ${error}`;
        }
        return activeEnvironment ? (
          <ConnectionDiagnosisHeadline environment={activeEnvironment} detail={detail} />
        ) : (
          detail
        );
      };
      const copyLabel = ko ? "진단 복사" : "Copy diagnostic";
      const retryLabel = environmentReconnecting
        ? ko
          ? "다시 시도"
          : "Retry now"
        : ko
          ? "다시 연결"
          : "Reconnect";
      items.push({
        id: `environment-unavailable:${activeEnvironmentUnavailableState.environmentId}`,

        variant:
          diskFull || unavailableConnection.phase === "error"
            ? "error"
            : unavailableConnection.unreachable
              ? "default"
              : "warning",
        icon: diskFull ? <HardDriveIcon /> : <WifiOffIcon />,
        title: diskFull ? (
          `${label} · ${ko ? "디스크 공간 부족" : "Out of disk space"}`
        ) : (
          <>
            {label} · <EnvironmentConnectionProgressLabel connection={unavailableConnection} />
          </>
        ),
        description: describe(),
        actions: (
          <>
            <OpenServerTerminalButton sshAlias={sshAlias} label={label} />
            <Button
              size="xs"
              variant="ghost"
              onClick={() =>
                void handleReconnectActiveEnvironmentStable(
                  activeEnvironmentUnavailableState.environmentId,
                )
              }
            >
              {retryLabel}
            </Button>
            {disconnectAction}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={copyLabel}
                    onClick={copyConnectionDiagnostic}
                  />
                }
              >
                <CopyIcon />
              </TooltipTrigger>
              <TooltipPopup side="top">{copyLabel}</TooltipPopup>
            </Tooltip>
          </>
        ),
      });
    }
    if (
      !automaticEnvironment &&
      serverUpdateEnvironmentId &&
      (serverUpdateState.status === "idle"
        ? showVersionMismatchBanner
        : !serverUpdateFailureDismissed)
    ) {
      const updateInProgress = serverUpdateState.status === "running";
      const updateFailed = serverUpdateState.status === "failed";
      const updateAvailable = ko ? "서버 업데이트가 있어요" : "Server update available";
      items.push({
        id: `server-version:${serverUpdateEnvironmentId}`,
        variant: updateFailed ? "error" : "default",
        priority: updateInProgress ? "urgent" : "notice",
        icon: <ComposerServerUpdateIcon status={serverUpdateState.status} />,
        title:
          updateInProgress || updateFailed ? (
            ko ? (
              `${versionMismatchServerLabel} ${updateFailed ? "업데이트 실패" : "업데이트 중"}`
            ) : (
              `${updateFailed ? "Could not update" : "Updating"} ${versionMismatchServerLabel}`
            )
          ) : versionMismatch ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    className="block max-w-full cursor-help truncate rounded-sm text-left"
                  >
                    {updateAvailable}
                  </button>
                }
              />
              <TooltipPopup side="top">
                {versionMismatchServerLabel} {versionMismatch.serverVersion}{" "}
                <span aria-hidden="true">→</span> {versionMismatch.clientVersion}
              </TooltipPopup>
            </Tooltip>
          ) : (
            updateAvailable
          ),
        description:
          serverUpdateState.status === "failed"
            ? serverUpdateState.message
            : serverUpdateState.status === "running"
              ? serverUpdateStageLabel(serverUpdateState.stage, ko)
              : versionMismatchSelfUpdate !== null &&
                  (versionMismatchSelfUpdate !== "desktop-managed" ||
                    !versionMismatchDesktopAppUpdate)
                ? serverUpdateGuidance(versionMismatchSelfUpdate, ko)
                : undefined,
        actions: updateInProgress ? (
          disconnectAction
        ) : !versionMismatch ||
          (versionMismatchSelfUpdate === "desktop-managed" &&
            !versionMismatchDesktopAppUpdate) ? undefined : (
          <ServerUpdateAction
            environmentId={serverUpdateEnvironmentId}
            serverLabel={versionMismatchServerLabel}
            selfUpdate={versionMismatchSelfUpdate}
            installation={versionMismatchInstallation}
            desktopAppUpdate={versionMismatchDesktopAppUpdate}
            threadContinuation={versionMismatchThreadContinuation}
            targetVersion={versionMismatch.clientVersion}
            label={
              ko ? (updateFailed ? "다시 시도" : "업데이트") : updateFailed ? "Retry" : "Update"
            }
            variant="ghost"
          />
        ),
        ...(updateInProgress || (!updateFailed && !versionMismatchDismissKey)
          ? {}
          : {
              dismissLabel: ko ? "업데이트 알림 닫기" : "Dismiss update notice",
              onDismiss: () => {
                if (updateFailed) {
                  dismissServerUpdateFailure(serverUpdateState);
                  setDismissedServerUpdateState(serverUpdateState);
                }
                dismissVersionMismatch(versionMismatchDismissKey);
                setDismissedVersionMismatchKey(versionMismatchDismissKey);
              },
            }),
      });
    }
    if (autoBalanceUpdateBanner) items.push(autoBalanceUpdateBanner);

    if (runtimeDrain?.status === "draining" && serverUpdateEnvironmentId) {
      items.push({
        id: `runtime-drain:${serverUpdateEnvironmentId}`,
        variant: "warning",
        priority: "urgent",
        icon: <ComposerServerUpdateIcon status="running" />,
        title: ko
          ? `ntpo ${runtimeDrain.targetVersion} 업데이트로 ${versionMismatchServerLabel} 다시 시작 중`
          : `Restarting ${versionMismatchServerLabel} for ntpo ${runtimeDrain.targetVersion}`,
        description: ko
          ? runtimeDrain.forced
            ? "다시 연결되면 메시지를 보낼 수 있어요. 끝나지 않은 작업은 다시 시작한 뒤 이어져요."
            : "다시 연결되면 메시지를 보낼 수 있어요. 진행 중인 작업을 먼저 끝내고, 너무 오래 걸리면 다시 시작하지 않아요."
          : runtimeDrain.forced
            ? "You can send new messages once it reconnects. Work still running at the deadline resumes after the restart."
            : "You can send new messages once it reconnects. Running work finishes first; if it runs too long, the restart is called off.",
      });
    }
    return items;
  })() as ComposerBannerStackItem[];
}
