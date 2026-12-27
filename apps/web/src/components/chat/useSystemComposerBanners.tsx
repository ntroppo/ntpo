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
import { formatDiskFreeSummary, isDiskSpaceError, notableDiskPath } from "./remoteDiskGuard";
import {
  NO_THREAD_HOST_VALUE_ATOM,
  reportedDiskStateAtom,
  sshAliasAtom,
  telemetryDiskWarningAtom,
} from "./threadHost";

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
          title: "Could not reconnect environment",
          description: error instanceof Error ? error.message : "Failed to reconnect.",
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
            title: "Could not disconnect server",
            description: error instanceof Error ? error.message : "Failed to disconnect.",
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
      ? `${activeEnvironment?.label ?? serverConfig?.environment.label ?? activeThreadEnvironmentId} server`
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
  const reportedDiskState = useAtomValue(
    activeThreadEnvironmentId !== null && supportsStorageUsage
      ? reportedDiskStateAtom(activeThreadEnvironmentId)
      : NO_THREAD_HOST_VALUE_ATOM,
  );
  const telemetryDiskWarning = useAtomValue(
    activeThreadEnvironmentId !== null
      ? telemetryDiskWarningAtom(activeThreadEnvironmentId)
      : NO_THREAD_HOST_VALUE_ATOM,
  );
  // Telemetry is judged by default limits, so it never overrules what the server itself reports.
  const diskWarning =
    reportedDiskState === null || reportedDiskState.kind === "unavailable"
      ? telemetryDiskWarning
      : reportedDiskState.kind === "warning"
        ? reportedDiskState.warning
        : null;
  const [dismissedDiskWarningKey, setDismissedDiskWarningKey] = useState<string | null>(null);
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
      const { error, failureSuppressed } = unavailableConnection;
      const statusText = connectionStatusText(unavailableConnection);
      const diskFull = isDiskSpaceError(error) || isDiskSpaceError(statusText);
      const detail = error ?? (failureSuppressed ? statusText : null);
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
    const diskWarningKey =
      diskWarning !== null
        ? `${activeThreadEnvironmentId}:${diskWarning.level}:${diskWarning.path ?? ""}:${diskWarning.since ?? ""}`
        : null;
    if (
      !activeEnvironmentUnavailableState &&
      activeThreadEnvironmentId !== null &&
      diskWarning !== null &&
      dismissedDiskWarningKey !== diskWarningKey
    ) {
      const critical = diskWarning.level === "critical";
      const label =
        activeEnvironment?.label ?? serverConfig?.environment.label ?? activeThreadEnvironmentId;
      const summary = [notableDiskPath(diskWarning.path), formatDiskFreeSummary(diskWarning, ko)]
        .filter(Boolean)
        .join(" · ");
      const headline = critical
        ? ko
          ? "디스크가 거의 가득 찼어요"
          : "Disk almost full"
        : ko
          ? "디스크 여유 공간이 부족해요"
          : "Low disk space";
      items.push({
        id: `disk-warning:${diskWarningKey}`,
        variant: critical ? "error" : "warning",
        priority: critical ? "urgent" : "notice",
        icon: <HardDriveIcon />,
        title: `${label} · ${headline}`,
        description: ko
          ? `${summary} · 가득 차면 원격 연결이 끊길 수 있어요.`
          : `${summary} · Remote connection may fail if full.`,
        actions: (
          <>
            <OpenServerTerminalButton sshAlias={sshAlias} label={label} />
            {supportsStorageUsage ? (
              <Button
                size="xs"
                variant="ghost"
                onClick={() =>
                  void navigate({
                    to: "/settings/storage",
                    search: { machine: activeThreadEnvironmentId },
                  })
                }
              >
                {ko ? "저장소 관리" : "Storage"}
              </Button>
            ) : null}
          </>
        ),
        dismissLabel: ko ? "디스크 경고 닫기" : "Dismiss disk warning",
        onDismiss: () => setDismissedDiskWarningKey(diskWarningKey),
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
      items.push({
        id: `server-version:${serverUpdateEnvironmentId}`,
        variant: updateFailed ? "error" : "default",
        priority: updateInProgress ? "urgent" : "notice",
        icon: <ComposerServerUpdateIcon status={serverUpdateState.status} />,
        title:
          updateInProgress || updateFailed ? (
            `${updateFailed ? "Could not update" : "Updating"} ${versionMismatchServerLabel}`
          ) : versionMismatch ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    className="block max-w-full cursor-help truncate rounded-sm text-left"
                  >
                    Server update available
                  </button>
                }
              />
              <TooltipPopup side="top">
                {versionMismatchServerLabel} {versionMismatch.serverVersion}{" "}
                <span aria-hidden="true">→</span> {versionMismatch.clientVersion}
              </TooltipPopup>
            </Tooltip>
          ) : (
            "Server update available"
          ),
        description:
          serverUpdateState.status === "failed"
            ? serverUpdateState.message
            : serverUpdateState.status === "running"
              ? serverUpdateStageLabel(serverUpdateState.stage)
              : versionMismatchSelfUpdate !== null &&
                  (versionMismatchSelfUpdate !== "desktop-managed" ||
                    !versionMismatchDesktopAppUpdate)
                ? serverUpdateGuidance(versionMismatchSelfUpdate)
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
            label={updateFailed ? "Retry" : "Update"}
            variant="ghost"
          />
        ),
        ...(updateInProgress || (!updateFailed && !versionMismatchDismissKey)
          ? {}
          : {
              dismissLabel: "Dismiss update notice",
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
        title: `Restarting ${versionMismatchServerLabel} for ntpo ${runtimeDrain.targetVersion}`,
        description: runtimeDrain.forced
          ? "You can send new messages once it reconnects. Work still running at the deadline resumes after the restart."
          : "You can send new messages once it reconnects. Running work finishes first; if it runs too long, the restart is called off.",
      });
    }
    return items;
  })() as ComposerBannerStackItem[];
}
