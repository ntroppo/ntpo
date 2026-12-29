import { gtFallback, useGT } from "gt-react";
import type { DesktopBridge, DesktopUpdateState } from "@ntpo/contracts";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { useContext } from "react";
import { desktopRestartTargetAtom } from "../state/desktopUpdate";

import {
  type DesktopUpdateTranslate,
  desktopVersionLabel,
  getDesktopUpdateActionError,
  getDesktopUpdateActionTooltip,
  getDesktopUpdateCheckError,
  getDesktopUpdateDisabledReason,
  getDesktopUpdateDownloadedVersion,
  getDesktopUpdateInstallError,
  installDesktopUpdate,
  resolveDesktopUpdateButtonAction,
  shouldToastDesktopUpdateActionResult,
  translateDesktopUpdateMessage,
} from "./desktopUpdate.logic";
import type { ReportLocalUpdateError } from "./sidebar/useUpdateEverything";
import { stackedThreadToast, toastManager } from "./ui/toast";

type DesktopUpdateShell = Pick<DesktopBridge, "openExternal">;

export async function openDesktopUpdateReleaseNotes(
  shell: DesktopUpdateShell | undefined,
  releaseUrl: string,
  gt: DesktopUpdateTranslate = gtFallback,
): Promise<void> {
  try {
    if (shell && (await shell.openExternal(releaseUrl))) return;
  } catch {}
  toastManager.add({ type: "error", title: gt("Unable to open release notes") });
}

export const toastUpdateError: ReportLocalUpdateError = (title, description) => {
  toastManager.add(stackedThreadToast({ type: "error", title, description }));
};

type UpdateCheckBridge = Pick<DesktopBridge, "checkForUpdate" | "getUpdateState" | "onUpdateState">;

async function waitForCheckOutcome(bridge: UpdateCheckBridge, checking: DesktopUpdateState) {
  const outcome = Promise.withResolvers<DesktopUpdateState | null>();
  const observe = (state: DesktopUpdateState) => {
    if (state.channel !== checking.channel) outcome.resolve(null);
    else if (state.status !== "checking" && (state.checkedAt ?? "") >= (checking.checkedAt ?? ""))
      outcome.resolve(state);
  };
  const unsubscribe = bridge.onUpdateState(observe);

  const timeout = window.setTimeout(outcome.reject, 120_000);
  try {
    void bridge.getUpdateState().then(observe, outcome.reject);
    return await outcome.promise;
  } finally {
    window.clearTimeout(timeout);
    unsubscribe();
  }
}

async function reportUpdateCheck(bridge: UpdateCheckBridge, gt: DesktopUpdateTranslate) {
  try {
    const result = await bridge.checkForUpdate();
    if (!result.checked) {
      toastUpdateError(
        gt("Could not check for updates"),
        getDesktopUpdateDisabledReason(result.state, gt) ??
          translateDesktopUpdateMessage(result.state.message, gt) ??
          gt("Update check failed."),
      );
      return;
    }
    const state =
      result.state.status === "checking"
        ? await waitForCheckOutcome(bridge, result.state)
        : result.state;
    if (!state) return;
    const error = getDesktopUpdateCheckError(state, gt);
    if (error) {
      toastUpdateError(gt("Could not check for updates"), error);
    } else if (state.status === "up-to-date") {
      toastManager.add(
        stackedThreadToast({
          type: "info",
          title: `ntpo ${desktopVersionLabel(state.currentVersion)}`,
          description: getDesktopUpdateActionTooltip(state, gt),
        }),
      );
    }
  } catch (error) {
    toastUpdateError(
      gt("Could not check for updates"),
      (error instanceof Error && translateDesktopUpdateMessage(error.message, gt)) ||
        gt("Update check failed."),
    );
  }
}

let pendingCheck: Promise<void> | undefined;

export function checkLocalUpdate(
  bridge: UpdateCheckBridge,
  gt: DesktopUpdateTranslate,
): Promise<void> {
  pendingCheck ??= reportUpdateCheck(bridge, gt).finally(() => {
    pendingCheck = undefined;
  });
  return pendingCheck;
}

export async function downloadLocalUpdate(
  bridge: DesktopBridge,
  gt: DesktopUpdateTranslate,
  reportError: ReportLocalUpdateError = toastUpdateError,
  expected?: DesktopUpdateState,
): Promise<boolean> {
  try {
    const result = await bridge.downloadUpdate();
    const actionError = shouldToastDesktopUpdateActionResult(result)
      ? translateDesktopUpdateMessage(getDesktopUpdateActionError(result), gt)
      : null;
    if (actionError) reportError(gt("Could not download update"), actionError);
    if (!result.accepted || !result.completed || actionError) return false;
    if (expected) {
      if (result.state.status !== "downloaded" || !result.state.downloadedVersion) {
        reportError(
          gt("Could not download update"),
          gt("Could not persist the downloaded update. Retry the download."),
        );
        return false;
      }
      if (
        result.state.channel !== expected.channel ||
        result.state.downloadedVersion !== expected.availableVersion
      ) {
        // A different build needs its own explicit click in the sidebar.
        return false;
      }
    }
    return true;
  } catch (error) {
    reportError(
      gt("Could not start update download"),
      (error instanceof Error && translateDesktopUpdateMessage(error.message, gt)) ||
        gt("An unexpected error occurred."),
    );
    return false;
  }
}

export async function installLocalUpdate(
  bridge: DesktopBridge,
  gt: DesktopUpdateTranslate,
  reportError: ReportLocalUpdateError = toastUpdateError,
): Promise<boolean> {
  try {
    const result = await installDesktopUpdate(bridge);
    const actionError = getDesktopUpdateInstallError(result);
    if (actionError || !result.accepted) {
      reportError(
        gt("Could not install update"),
        (actionError && translateDesktopUpdateMessage(actionError, gt)) || gt("Install failed."),
      );
      return false;
    }
    return true;
  } catch (error) {
    reportError(
      gt("Could not install update"),
      (error instanceof Error && translateDesktopUpdateMessage(error.message, gt)) ||
        gt("An unexpected error occurred."),
    );
    return false;
  }
}

// Only the click that requested the download may continue into installation.
// Keep ownership across sidebar remounts and block a second click in Settings.
export function useLocalUpdate() {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const pending = useAtomValue(desktopRestartTargetAtom) !== null;
  async function run(bridge: DesktopBridge, state: DesktopUpdateState) {
    const action = resolveDesktopUpdateButtonAction(state);
    const target =
      action === "download" ? state.availableVersion : getDesktopUpdateDownloadedVersion(state);
    if (action === "none" || !target || registry.get(desktopRestartTargetAtom) !== null) return;
    registry.set(desktopRestartTargetAtom, target);
    try {
      if (
        action === "download" &&
        !(await downloadLocalUpdate(bridge, gt, toastUpdateError, state))
      )
        return;
      await installLocalUpdate(bridge, gt);
    } finally {
      registry.set(desktopRestartTargetAtom, null);
    }
  }
  return { pending, run };
}
