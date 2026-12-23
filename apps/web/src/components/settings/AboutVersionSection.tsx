import { useGT } from "gt-react";
import { useState } from "react";

import { useCheckProviderUpdates } from "../ProviderUpdatesAction";
import { checkLocalUpdate, useLocalUpdate } from "../desktopUpdate.toast";
import {
  desktopDownloadPercent,
  canCheckForUpdate,
  getDesktopUpdateButtonTooltip,
  getDesktopUpdateIdleDescription,
  getDesktopUpdateStatusText,
  isDesktopUpdateButtonDisabled,
  resolveDesktopUpdateButtonAction,
  translateDesktopUpdateMessage,
} from "../desktopUpdate.logic";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { AboutVersionTitle } from "./AboutVersionTitle";
import { CliCommandSettingsRow } from "./CliCommandSettingsRow";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { SettingsRow } from "./settingsLayout";
import { RefreshCwIcon, DownloadIcon, CheckIcon } from "../solar";
import { DesktopUpdateProgress } from "../DesktopUpdateProgress";
import { useDesktopUpdateState } from "../../state/desktopUpdate";

export function AboutVersionSection() {
  const setting = useTranslatedSearchableSetting();
  const gt = useGT();
  const updateState = useDesktopUpdateState();
  const localUpdate = useLocalUpdate();
  const [isChangingUpdatePolicy, setIsChangingUpdatePolicy] = useState(false);
  const [isUpdateActionPending, setIsUpdateActionPending] = useState(false);
  const checkProviderUpdates = useCheckProviderUpdates();
  const hasDesktopBridge = typeof window !== "undefined" && Boolean(window.desktopBridge);
  const desktopUpdates = hasDesktopBridge && updateState?.enabled === true;
  const handleButtonClick = async () => {
    const bridge = window.desktopBridge;
    if (!bridge) return;
    const action = updateState ? resolveDesktopUpdateButtonAction(updateState) : "none";
    if (localUpdate.pending) return;
    if (updateState && action !== "none") {
      if (!isUpdateActionPending) await localUpdate.run(bridge, updateState);
      return;
    }
    if (isUpdateActionPending || typeof bridge.checkForUpdate !== "function") return;
    setIsUpdateActionPending(true);
    void checkProviderUpdates();
    await checkLocalUpdate(bridge, gt).finally(() => setIsUpdateActionPending(false));
  };
  const action = updateState ? resolveDesktopUpdateButtonAction(updateState) : "none";
  const buttonTooltip = updateState ? getDesktopUpdateButtonTooltip(updateState, gt) : null;
  const buttonDisabled =
    action === "none"
      ? !canCheckForUpdate(updateState)
      : isDesktopUpdateButtonDisabled(updateState);
  const actionLabel: Record<string, string> = {
    download: gt("Update and Restart"),
    install: gt("Update and Restart"),
  };
  const statusLabel: Record<string, string> = {
    checking: gt("Checking…"),
    downloading: gt("Downloading…"),
    "up-to-date": gt("Up to Date"),
  };
  const downloading = updateState?.status === "downloading";
  const checking =
    updateState?.status === "checking" ||
    (action === "none" && !downloading && isUpdateActionPending);
  const percent = desktopDownloadPercent(updateState?.downloadPercent ?? null);
  const ActionIcon = checking
    ? RefreshCwIcon
    : downloading || action === "download"
      ? DownloadIcon
      : updateState?.status === "up-to-date"
        ? CheckIcon
        : RefreshCwIcon;
  const buttonLabel = checking
    ? gt("Checking…")
    : (actionLabel[action] ?? statusLabel[updateState?.status ?? ""] ?? gt("Check for Updates"));
  const description =
    (updateState?.installationNotice
      ? translateDesktopUpdateMessage(updateState.installationNotice, gt)
      : null) ??
    (action === "download" || action === "install"
      ? gt("Update available.")
      : updateState?.status === "error" || updateState?.status === "disabled"
        ? getDesktopUpdateIdleDescription(updateState, gt)
        : undefined);

  return (
    <>
      <SettingsRow
        id={setting("app-version").id}
        title={
          <AboutVersionTitle version={desktopUpdates ? updateState.currentVersion : undefined} />
        }
        status={
          desktopUpdates && downloading ? (
            <DesktopUpdateProgress value={updateState.downloadPercent} />
          ) : null
        }
        description={desktopUpdates ? description : undefined}
        control={
          desktopUpdates ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={buttonDisabled || isUpdateActionPending || localUpdate.pending}
                    onClick={handleButtonClick}
                  >
                    <ActionIcon
                      aria-hidden
                      className={checking ? "size-4 motion-safe:animate-spin" : "size-4"}
                    />
                    {buttonLabel}
                    {downloading && percent !== undefined ? (
                      <span className="tabular-nums">{percent}%</span>
                    ) : null}
                  </Button>
                }
              />
              {buttonTooltip ? <TooltipPopup>{buttonTooltip}</TooltipPopup> : null}
            </Tooltip>
          ) : undefined
        }
      />
      {desktopUpdates &&
      hasDesktopBridge &&
      updateState &&
      typeof window.desktopBridge?.setUpdateInstallPolicy === "function" ? (
        <SettingsRow
          id={setting("update-install-policy").id}
          title={gt("Update installation")}
          description={getDesktopUpdateStatusText(updateState, gt)}
          control={
            <Select
              value={updateState.installPolicy}
              onValueChange={(value) => {
                if (
                  value !== "restart-when-idle" &&
                  value !== "install-on-quit" &&
                  value !== "paused"
                )
                  return;
                const bridge = window.desktopBridge;
                if (
                  !bridge ||
                  typeof bridge.setUpdateInstallPolicy !== "function" ||
                  value === updateState.installPolicy
                )
                  return;
                setIsChangingUpdatePolicy(true);
                void bridge
                  .setUpdateInstallPolicy(value)
                  .catch((error: unknown) => {
                    toastManager.add(
                      stackedThreadToast({
                        type: "error",
                        title: gt("Could not change update installation"),
                        description:
                          error instanceof Error
                            ? error.message
                            : gt("Update policy change failed."),
                      }),
                    );
                  })
                  .finally(() => setIsChangingUpdatePolicy(false));
              }}
            >
              <SelectTrigger
                variant="soft"
                aria-label={gt("Update installation")}
                disabled={isChangingUpdatePolicy || localUpdate.pending}
              >
                <SelectValue>
                  {updateState.installPolicy === "restart-when-idle"
                    ? gt("Restart when idle")
                    : updateState.installPolicy === "install-on-quit"
                      ? gt("Install on quit")
                      : gt("Paused")}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="restart-when-idle">
                  {gt("Restart when idle")}
                </SelectItem>
                <SelectItem hideIndicator value="install-on-quit">
                  {gt("Install on quit")}
                </SelectItem>
                <SelectItem hideIndicator value="paused">
                  {gt("Paused")}
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />
      ) : null}
      {hasDesktopBridge ? <CliCommandSettingsRow /> : null}
    </>
  );
}
