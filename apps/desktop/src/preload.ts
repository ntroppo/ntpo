import type { DesktopBridge, DeviceTerminalEvent, DesktopSnapShotEvent } from "@ntpo/contracts";
import {
  DesktopWindowMaterialState,
  DesktopSshPreparationProgressEventSchema,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { uuidV4Unsafe } from "effect/crypto/SecureRandom";
import * as Option from "effect/Option";
import { isNtpoConnectEnabled } from "@ntpo/shared/ntpoConnect";
import { exposeClerkBridge } from "@clerk/electron/preload";
import { contextBridge, ipcRenderer, webFrame, webUtils } from "electron";

import * as IpcChannels from "./ipc/channels.ts";

const decodeWindowMaterialState = Schema.decodeUnknownOption(DesktopWindowMaterialState);

const SNAP_SHOT_EVENT_TYPES = new Set([
  "requested",
  "started",
  "ready",
  "failed",
  "shortcut-changed",
]);
function isSnapShotEvent(value: unknown): value is DesktopSnapShotEvent {
  if (typeof value !== "object" || value === null) return false;
  const { type, id } = value as { type?: unknown; id?: unknown };
  return (
    typeof type === "string" &&
    SNAP_SHOT_EVENT_TYPES.has(type) &&
    (id === undefined || typeof id === "string")
  );
}

import type {
  Bridge,
  Command,
  ReviewAction,
} from "../../../packages/research-workbench-core/src/model.ts";
const offline = process.argv.includes("--ntpo-offline");
let flushReview: (() => Promise<boolean>) | undefined;
ipcRenderer.on("ntpo:closing", async () => {
  const saved = !flushReview || (await flushReview().catch(() => false));
  ipcRenderer.send(saved ? "ntpo:flushed" : "ntpo:blocked");
});
contextBridge.exposeInMainWorld("reviewBridge", {
  offline,
  onMenu: (fn: (action: ReviewAction) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: ReviewAction) => {
      if (offline && (action === "open" || action === "settings")) fn(action);
    };
    ipcRenderer.on("ntpo:review-menu", listener);
    return () => {
      ipcRenderer.off("ntpo:review-menu", listener);
    };
  },
  onWatchChanged: (
    fn: (
      candidate: import("../../../packages/research-workbench-core/src/model.ts").WatchCandidate,
    ) => void,
  ) => {
    const listener = (_event: Electron.IpcRendererEvent, candidate: Parameters<typeof fn>[0]) =>
      fn(candidate);
    ipcRenderer.on("ntpo:watch-changed", listener);
    return () => {
      ipcRenderer.off("ntpo:watch-changed", listener);
    };
  },
  onClose: (flush: () => Promise<boolean>) => {
    flushReview = flush;
    ipcRenderer.send("ntpo:review-ready");
    return () => {
      if (flushReview === flush) flushReview = undefined;
    };
  },
  call: (command: Command) => ipcRenderer.invoke("ntpo:review", command),
} satisfies Bridge);
if (!offline && isNtpoConnectEnabled()) exposeClerkBridge({ passkeys: true });

const platformArgument = "--ntpo-client-platform=";
const clientPlatform = process.argv
  .find((argument) => argument.startsWith(platformArgument))
  ?.slice(platformArgument.length);

if (clientPlatform === "darwin") {
  const syncWindowControlInset = () => {
    document.documentElement.style.setProperty(
      "--desktop-window-controls-inset",
      `${90 / webFrame.getZoomFactor()}px`,
    );
  };
  window.addEventListener("DOMContentLoaded", syncWindowControlInset, { once: true });
  window.addEventListener("resize", syncWindowControlInset);
}

const syncHtmlFullscreen = () => {
  const element = document.fullscreenElement;
  void ipcRenderer.invoke(
    IpcChannels.SYNC_HTML_FULLSCREEN_CHANNEL,
    element !== null && element.tagName !== "WEBVIEW",
  );
};
if (!offline) syncHtmlFullscreen();
if (!offline) document.addEventListener("fullscreenchange", syncHtmlFullscreen);

let primaryPasteEnabled = true;
try {
  if (!offline)
    primaryPasteEnabled =
      ipcRenderer.sendSync(IpcChannels.GET_PRIMARY_PASTE_ENABLED_CHANNEL) !== false;
} catch {}

if (!primaryPasteEnabled) {
  window.addEventListener(
    "mouseup",
    (event) => {
      if (event.button === 1) event.preventDefault();
    },
    true,
  );
}

function unwrapEnsureSshEnvironmentResult(
  result: unknown,
): Awaited<ReturnType<DesktopBridge["ensureSshEnvironment"]>> {
  if (
    typeof result === "object" &&
    result !== null &&
    "type" in result &&
    result.type === IpcChannels.SSH_PASSWORD_PROMPT_CANCELLED_RESULT
  ) {
    const message =
      "message" in result && typeof result.message === "string"
        ? result.message
        : "SSH authentication cancelled.";
    throw new Error(message);
  }
  return result as Awaited<ReturnType<DesktopBridge["ensureSshEnvironment"]>>;
}

const decodeSshPreparationProgress = Schema.decodeUnknownOption(
  DesktopSshPreparationProgressEventSchema,
);

ipcRenderer.on("ntpo:loop-ready", () => {
  if (window.location.hash !== "#/" && window.location.hash !== "") window.location.hash = "/";
  window.dispatchEvent(new Event("ntpo-loop-ready"));
});
if (!offline)
  contextBridge.exposeInMainWorld("ntpoLoops", {
    pins: () => ipcRenderer.invoke("ntpo:pins"),
    pin: (token: string, alias: string, key: string | null) =>
      ipcRenderer.invoke("ntpo:pin", token, alias, key),
    save: (rows: unknown) => ipcRenderer.invoke("ntpo:save-loops", rows),
    target: () => ipcRenderer.invoke("ntpo:loop-target"),
  });
if (!offline)
  contextBridge.exposeInMainWorld("desktopBridge", {
    getAppBranding: () => {
      const result = ipcRenderer.sendSync(IpcChannels.GET_APP_BRANDING_CHANNEL);
      if (typeof result !== "object" || result === null) {
        return null;
      }
      return result as ReturnType<DesktopBridge["getAppBranding"]>;
    },
    getRelayTelemetryEnabled: () =>
      ipcRenderer.sendSync(IpcChannels.GET_RELAY_TELEMETRY_ENABLED_CHANNEL) === true,
    getPathForFile: (file: File) => webUtils.getPathForFile(file),
    ...(clientPlatform === "darwin"
      ? {
          startFileDrag: (input: Parameters<NonNullable<DesktopBridge["startFileDrag"]>>[0]) =>
            ipcRenderer.invoke(IpcChannels.START_FILE_DRAG_CHANNEL, input),
        }
      : {}),
    ...(clientPlatform && { getClientPlatform: () => clientPlatform }),
    setNotificationBadge: (badge) =>
      ipcRenderer.invoke(IpcChannels.SET_NOTIFICATION_BADGE_CHANNEL, badge),
    onNotificationBadgeClear: (listener) => {
      const handler = () => listener();
      ipcRenderer.on(IpcChannels.SET_NOTIFICATION_BADGE_CHANNEL, handler);
      return () => ipcRenderer.removeListener(IpcChannels.SET_NOTIFICATION_BADGE_CHANNEL, handler);
    },
    setTrayMenu: (menu) => ipcRenderer.invoke(IpcChannels.SET_TRAY_MENU_CHANNEL, menu),
    onTrayAction: (listener) => {
      const decode = Schema.decodeUnknownOption(
        Schema.Union([
          Schema.Struct({
            kind: Schema.Literal("open-thread"),
            environmentId: Schema.String,
            threadId: Schema.String,
          }),
          Schema.Struct({ kind: Schema.Literal("new-thread") }),
          Schema.Struct({
            kind: Schema.Literal("stop-computer-use"),
            appId: Schema.NullOr(
              Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(1024)),
            ),
          }),
          Schema.Struct({ kind: Schema.Literal("stop-all-computer-use") }),
        ]),
      );
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => {
        const action = decode(raw);
        if (action._tag === "Some") listener(action.value);
      };
      ipcRenderer.on(IpcChannels.TRAY_ACTION_CHANNEL, handler);
      return () => ipcRenderer.removeListener(IpcChannels.TRAY_ACTION_CHANNEL, handler);
    },
    onTrackpadScrollBegin: (listener) => {
      const handler = () => listener();
      ipcRenderer.on(IpcChannels.TRACKPAD_SCROLL_BEGIN_CHANNEL, handler);
      return () => ipcRenderer.removeListener(IpcChannels.TRACKPAD_SCROLL_BEGIN_CHANNEL, handler);
    },
    onTrackpadScrollEnd: (listener) => {
      const handler = () => listener();
      ipcRenderer.on(IpcChannels.TRACKPAD_SCROLL_END_CHANNEL, handler);
      return () => ipcRenderer.removeListener(IpcChannels.TRACKPAD_SCROLL_END_CHANNEL, handler);
    },
    revealWindow: () => ipcRenderer.invoke(IpcChannels.REVEAL_WINDOW_CHANNEL),
    getPrimaryPasteEnabled: () => primaryPasteEnabled,
    getSystemLocale: () => {
      const result = ipcRenderer.sendSync(IpcChannels.GET_SYSTEM_LOCALE_CHANNEL);
      return typeof result === "string" ? result : null;
    },
    getLocalEnvironmentBootstraps: () => {
      const result = ipcRenderer.sendSync(IpcChannels.GET_LOCAL_ENVIRONMENT_BOOTSTRAPS_CHANNEL);
      if (!Array.isArray(result)) {
        return [];
      }
      return result as ReturnType<DesktopBridge["getLocalEnvironmentBootstraps"]>;
    },
    getLocalEnvironmentBearerToken: () =>
      ipcRenderer.invoke(IpcChannels.GET_LOCAL_ENVIRONMENT_BEARER_TOKEN_CHANNEL),
    getHostEnvironmentId: () => ipcRenderer.invoke(IpcChannels.GET_HOST_ENVIRONMENT_ID_CHANNEL),
    getLocalEnvironmentEnabled: () =>
      ipcRenderer.sendSync(IpcChannels.GET_LOCAL_ENVIRONMENT_ENABLED_CHANNEL) !== false,
    setLocalEnvironmentEnabled: (enabled) =>
      ipcRenderer.invoke(IpcChannels.SET_LOCAL_ENVIRONMENT_ENABLED_CHANNEL, enabled),
    getHeadlessServerAttachEnabled: () =>
      ipcRenderer.sendSync(IpcChannels.GET_HEADLESS_SERVER_ATTACH_ENABLED_CHANNEL) !== false,
    setHeadlessServerAttachEnabled: (enabled) =>
      ipcRenderer.invoke(IpcChannels.SET_HEADLESS_SERVER_ATTACH_ENABLED_CHANNEL, enabled),
    getClientSettings: () => ipcRenderer.invoke(IpcChannels.GET_CLIENT_SETTINGS_CHANNEL),
    setClientSettings: (settings) =>
      ipcRenderer.invoke(IpcChannels.SET_CLIENT_SETTINGS_CHANNEL, settings),
    requestSnapShotPermissions: (includeAccessibility) =>
      ipcRenderer.invoke(IpcChannels.REQUEST_SNAP_SHOT_PERMISSIONS_CHANNEL, includeAccessibility),
    getSnapShotState: () => ipcRenderer.invoke(IpcChannels.GET_SNAP_SHOT_STATE_CHANNEL),
    setupSnapShot: (action) => ipcRenderer.invoke(IpcChannels.SETUP_SNAP_SHOT_CHANNEL, action),
    previewSnapShotConfig: (request) =>
      ipcRenderer.invoke(IpcChannels.PREVIEW_SNAP_SHOT_CONFIG_CHANNEL, request),
    applySnapShotConfig: (id) => ipcRenderer.invoke(IpcChannels.APPLY_SNAP_SHOT_CONFIG_CHANNEL, id),
    checkSnapShotShortcut: (shortcut) =>
      ipcRenderer.invoke(IpcChannels.CHECK_SNAP_SHOT_SHORTCUT_CHANNEL, shortcut),
    setSnapShotShortcutSuppressed: (suppressed) =>
      ipcRenderer.invoke(IpcChannels.SET_SNAP_SHOT_SHORTCUT_SUPPRESSED_CHANNEL, suppressed),
    listPendingSnapShots: () => ipcRenderer.invoke(IpcChannels.LIST_PENDING_SNAP_SHOTS_CHANNEL),
    readSnapShot: (id) => ipcRenderer.invoke(IpcChannels.READ_SNAP_SHOT_CHANNEL, id),
    setSnapShotAnimationDestination: (destination) =>
      ipcRenderer.invoke(IpcChannels.SET_SNAP_SHOT_ANIMATION_DESTINATION_CHANNEL, destination),
    dismissSnapShotAnimation: (id) =>
      ipcRenderer.invoke(IpcChannels.DISMISS_SNAP_SHOT_ANIMATION_CHANNEL, id),
    acknowledgeSnapShot: (id) => ipcRenderer.invoke(IpcChannels.ACKNOWLEDGE_SNAP_SHOT_CHANNEL, id),
    getConnectionCatalog: () => ipcRenderer.invoke(IpcChannels.GET_CONNECTION_CATALOG_CHANNEL),
    setConnectionCatalog: (catalog, expectedCatalog) =>
      ipcRenderer.invoke(IpcChannels.SET_CONNECTION_CATALOG_CHANNEL, { catalog, expectedCatalog }),
    getConnectionCatalogUnreadable: () =>
      ipcRenderer.invoke(IpcChannels.GET_CONNECTION_CATALOG_UNREADABLE_CHANNEL),
    clearConnectionCatalog: () => ipcRenderer.invoke(IpcChannels.CLEAR_CONNECTION_CATALOG_CHANNEL),
    openDeviceTerminal: (input) => ipcRenderer.invoke(IpcChannels.DEVICE_TERMINAL_CHANNEL, input),
    deviceTerminalAction: (input) =>
      ipcRenderer.invoke(IpcChannels.DEVICE_TERMINAL_ACTION_CHANNEL, input),
    onDeviceTerminal: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, message: DeviceTerminalEvent) =>
        listener(message);
      ipcRenderer.on(IpcChannels.DEVICE_TERMINAL_EVENT_CHANNEL, receive);
      return () => {
        ipcRenderer.off(IpcChannels.DEVICE_TERMINAL_EVENT_CHANNEL, receive);
      };
    },
    readTmux: (input) => ipcRenderer.invoke(IpcChannels.SSH_TMUX_READ_CHANNEL, input),
    closeTmuxPane: (input) => ipcRenderer.invoke(IpcChannels.SSH_TMUX_CLOSE_CHANNEL, input),
    closeTmuxSession: (input) =>
      ipcRenderer.invoke(IpcChannels.SSH_TMUX_CLOSE_SESSION_CHANNEL, input),
    discoverSshHosts: () => ipcRenderer.invoke(IpcChannels.DISCOVER_SSH_HOSTS_CHANNEL),
    resolveSshHost: (alias) => ipcRenderer.invoke(IpcChannels.RESOLVE_SSH_HOST_CHANNEL, alias),
    supportsSshEnvironmentProgress: true,
    supportsSshPreparationPhases: true,
    ensureSshEnvironment: async (target, options) => {
      const requestId = uuidV4Unsafe();
      const { onHostAnswered, onPreparationProgress, caller, attemptContext, ...ensureOptions } =
        options ?? {};
      const answered = (_event: Electron.IpcRendererEvent, id: unknown) => {
        if (id === requestId) {
          ipcRenderer.removeListener(IpcChannels.SSH_ENVIRONMENT_ANSWERED_CHANNEL, answered);
          try {
            onHostAnswered?.();
          } catch {}
        }
      };
      const progress = (_event: Electron.IpcRendererEvent, value: unknown) => {
        const decoded = decodeSshPreparationProgress(value);
        if (decoded._tag === "None" || decoded.value.requestId !== requestId) return;
        const { requestId: _requestId, ...preparation } = decoded.value;
        try {
          onPreparationProgress?.(preparation);
        } catch {}
      };
      ipcRenderer.on(IpcChannels.SSH_ENVIRONMENT_ANSWERED_CHANNEL, answered);
      try {
        ipcRenderer.on(IpcChannels.SSH_ENVIRONMENT_PROGRESS_CHANNEL, progress);
        return unwrapEnsureSshEnvironmentResult(
          await ipcRenderer.invoke(IpcChannels.ENSURE_SSH_ENVIRONMENT_CHANNEL, {
            requestId,
            target,
            ...(options === undefined ? {} : { options: ensureOptions }),
            ...(caller === undefined ? {} : { caller }),
            ...(attemptContext === undefined ? {} : { attemptContext }),
          }),
        );
      } finally {
        ipcRenderer.removeListener(IpcChannels.SSH_ENVIRONMENT_ANSWERED_CHANNEL, answered);
        ipcRenderer.removeListener(IpcChannels.SSH_ENVIRONMENT_PROGRESS_CHANNEL, progress);
      }
    },
    getSshHostStatus: (target) =>
      ipcRenderer.invoke(IpcChannels.SSH_HOST_STATUS_CHANNEL, { target }),
    updateSshRuntime: (target, mode) =>
      ipcRenderer.invoke(IpcChannels.SSH_RUNTIME_UPDATE_CHANNEL, {
        target,
        ...(mode === undefined ? {} : { mode }),
      }),
    disconnectSshEnvironment: (target) =>
      ipcRenderer.invoke(IpcChannels.DISCONNECT_SSH_ENVIRONMENT_CHANNEL, target),
    fetchSshEnvironmentDescriptor: (httpBaseUrl) =>
      ipcRenderer.invoke(IpcChannels.FETCH_SSH_ENVIRONMENT_DESCRIPTOR_CHANNEL, { httpBaseUrl }),
    bootstrapSshBearerSession: (httpBaseUrl, credential) =>
      ipcRenderer.invoke(IpcChannels.BOOTSTRAP_SSH_BEARER_SESSION_CHANNEL, {
        httpBaseUrl,
        credential,
      }),
    fetchSshSessionState: (httpBaseUrl, bearerToken) =>
      ipcRenderer.invoke(IpcChannels.FETCH_SSH_SESSION_STATE_CHANNEL, { httpBaseUrl, bearerToken }),
    issueSshWebSocketTicket: (httpBaseUrl, bearerToken) =>
      ipcRenderer.invoke(IpcChannels.ISSUE_SSH_WEBSOCKET_TOKEN_CHANNEL, {
        httpBaseUrl,
        bearerToken,
      }),
    onSshPasswordPrompt: (listener) => {
      const wrappedListener = (_event: Electron.IpcRendererEvent, request: unknown) => {
        if (typeof request !== "object" || request === null) return;
        listener(request as Parameters<typeof listener>[0]);
      };

      ipcRenderer.on(IpcChannels.SSH_PASSWORD_PROMPT_CHANNEL, wrappedListener);
      return () => {
        ipcRenderer.removeListener(IpcChannels.SSH_PASSWORD_PROMPT_CHANNEL, wrappedListener);
      };
    },
    onSshPasswordPromptSettled: (listener) => {
      const wrappedListener = (_event: Electron.IpcRendererEvent, requestId: unknown) => {
        if (typeof requestId !== "string") return;
        listener(requestId);
      };

      ipcRenderer.on(IpcChannels.SSH_PASSWORD_PROMPT_SETTLED_CHANNEL, wrappedListener);
      return () => {
        ipcRenderer.removeListener(
          IpcChannels.SSH_PASSWORD_PROMPT_SETTLED_CHANNEL,
          wrappedListener,
        );
      };
    },
    resolveSshPasswordPrompt: (requestId, password) =>
      ipcRenderer.invoke(IpcChannels.RESOLVE_SSH_PASSWORD_PROMPT_CHANNEL, { requestId, password }),
    getServerExposureState: () => ipcRenderer.invoke(IpcChannels.GET_SERVER_EXPOSURE_STATE_CHANNEL),
    setServerExposureMode: (mode) =>
      ipcRenderer.invoke(IpcChannels.SET_SERVER_EXPOSURE_MODE_CHANNEL, mode),
    setTailscaleServeEnabled: (input) =>
      ipcRenderer.invoke(IpcChannels.SET_TAILSCALE_SERVE_ENABLED_CHANNEL, input),
    getAdvertisedEndpoints: () => ipcRenderer.invoke(IpcChannels.GET_ADVERTISED_ENDPOINTS_CHANNEL),
    getWslState: () => ipcRenderer.invoke(IpcChannels.GET_WSL_STATE_CHANNEL),
    setWslBackendEnabled: (enabled) =>
      ipcRenderer.invoke(IpcChannels.SET_WSL_BACKEND_ENABLED_CHANNEL, enabled),
    setWslDistro: (distro) => ipcRenderer.invoke(IpcChannels.SET_WSL_DISTRO_CHANNEL, distro),
    setWslOnly: (enabled) => ipcRenderer.invoke(IpcChannels.SET_WSL_ONLY_CHANNEL, enabled),
    pickFolder: (options) => ipcRenderer.invoke(IpcChannels.PICK_FOLDER_CHANNEL, options),
    toLocalBackendPath: (backendId, path) =>
      ipcRenderer.invoke(IpcChannels.TO_LOCAL_BACKEND_PATH_CHANNEL, { backendId, path }),
    pickProjectFavicon: (initialPath) =>
      ipcRenderer.invoke(IpcChannels.PICK_PROJECT_FAVICON_CHANNEL, initialPath),
    pickThemeFiles: () => ipcRenderer.invoke(IpcChannels.PICK_THEME_FILES_CHANNEL, undefined),
    setTheme: (theme) => ipcRenderer.invoke(IpcChannels.SET_THEME_CHANNEL, theme),
    showContextMenu: (items, position, source) =>
      ipcRenderer.invoke(IpcChannels.CONTEXT_MENU_CHANNEL, {
        items,
        ...(position === undefined ? {} : { position }),
        ...(source === undefined ? {} : { source }),
      }),
    receiveProviderAuthCallback: (url: string) =>
      ipcRenderer.invoke(IpcChannels.RECEIVE_PROVIDER_AUTH_CALLBACK_CHANNEL, url),
    cancelProviderAuthCallback: (url: string) =>
      ipcRenderer.invoke(IpcChannels.CANCEL_PROVIDER_AUTH_CALLBACK_CHANNEL, url),
    openExternal: (url: string) => ipcRenderer.invoke(IpcChannels.OPEN_EXTERNAL_CHANNEL, url),
    checkSystemPermission: (pane: string) =>
      ipcRenderer.invoke(IpcChannels.CHECK_SYSTEM_PERMISSION_CHANNEL, pane),
    openSystemSettings: (pane: string) =>
      ipcRenderer.invoke(IpcChannels.OPEN_SYSTEM_SETTINGS_CHANNEL, pane),
    requestMicrophoneAccess: () =>
      ipcRenderer.invoke(IpcChannels.REQUEST_MICROPHONE_ACCESS_CHANNEL, undefined),
    restartAudioService: () =>
      ipcRenderer.invoke(IpcChannels.RESTART_AUDIO_SERVICE_CHANNEL, undefined),
    probeRemoteEditors: () =>
      ipcRenderer.invoke(IpcChannels.PROBE_REMOTE_EDITORS_CHANNEL, undefined),
    pasteAsText: () => ipcRenderer.invoke(IpcChannels.PASTE_AS_TEXT_CHANNEL, undefined),
    onMenuAction: (listener) => {
      const wrappedListener = (_event: Electron.IpcRendererEvent, action: unknown) => {
        if (typeof action !== "string") return;
        listener(action);
      };

      ipcRenderer.on(IpcChannels.MENU_ACTION_CHANNEL, wrappedListener);
      return () => {
        ipcRenderer.removeListener(IpcChannels.MENU_ACTION_CHANNEL, wrappedListener);
      };
    },
    onSnapShotEvent: (listener) => {
      const wrappedListener = (_event: Electron.IpcRendererEvent, event: unknown) => {
        if (!isSnapShotEvent(event)) return;
        listener(event);
      };

      ipcRenderer.on(IpcChannels.SNAP_SHOT_EVENT_CHANNEL, wrappedListener);
      return () => {
        ipcRenderer.removeListener(IpcChannels.SNAP_SHOT_EVENT_CHANNEL, wrappedListener);
      };
    },
    onSystemWake: (listener) => {
      const wrappedListener = (_event: Electron.IpcRendererEvent, wake: unknown) => {
        if (typeof wake !== "object" || wake === null || !("reason" in wake)) return;
        if (
          wake.reason !== "suspend" &&
          wake.reason !== "resume" &&
          wake.reason !== "unlock-screen"
        )
          return;
        const asleepMs = "asleepMs" in wake ? wake.asleepMs : null;
        listener({
          reason: wake.reason,
          asleepMs: typeof asleepMs === "number" && Number.isFinite(asleepMs) ? asleepMs : null,
        });
      };

      ipcRenderer.on(IpcChannels.SYSTEM_WAKE_CHANNEL, wrappedListener);
      return () => {
        ipcRenderer.removeListener(IpcChannels.SYSTEM_WAKE_CHANNEL, wrappedListener);
      };
    },
    onQuitShortcut: (listener) => {
      const wrappedListener = (_event: Electron.IpcRendererEvent, hint: unknown) => {
        if (typeof hint !== "object" || hint === null || !("state" in hint)) return;
        if (hint.state === "up") {
          listener({ state: "up" });
          return;
        }
        if (
          hint.state === "down" &&
          "mode" in hint &&
          (hint.mode === "hold" || hint.mode === "double-click")
        ) {
          listener({ state: "down", mode: hint.mode });
        }
      };

      ipcRenderer.on(IpcChannels.QUIT_SHORTCUT_CHANNEL, wrappedListener);
      return () => {
        ipcRenderer.removeListener(IpcChannels.QUIT_SHORTCUT_CHANNEL, wrappedListener);
      };
    },
    getWindowMaterialState: async () => {
      const decoded = decodeWindowMaterialState(
        await ipcRenderer.invoke(IpcChannels.GET_WINDOW_MATERIAL_STATE_CHANNEL),
      );
      if (Option.isNone(decoded)) throw new Error("Invalid desktop window material state.");
      return decoded.value;
    },
    onWindowMaterialStateChanged: (listener) => {
      const wrappedListener = (_event: Electron.IpcRendererEvent, value: unknown) => {
        const decoded = decodeWindowMaterialState(value);
        if (Option.isSome(decoded)) listener(decoded.value);
      };
      ipcRenderer.on(IpcChannels.WINDOW_MATERIAL_STATE_CHANNEL, wrappedListener);
      return () =>
        ipcRenderer.removeListener(IpcChannels.WINDOW_MATERIAL_STATE_CHANNEL, wrappedListener);
    },
    relaunchForWindowMaterial: () =>
      ipcRenderer.invoke(IpcChannels.RELAUNCH_FOR_WINDOW_MATERIAL_CHANNEL, undefined),
    getWindowFullscreenState: () =>
      ipcRenderer.sendSync(IpcChannels.GET_WINDOW_FULLSCREEN_STATE_CHANNEL) === true,
    getWindowZoomFactor: () => webFrame.getZoomFactor(),
    onWindowFullscreenStateChange: (listener) => {
      const wrappedListener = (_event: Electron.IpcRendererEvent, fullscreen: unknown) => {
        if (typeof fullscreen !== "boolean") return;
        listener(fullscreen);
      };

      ipcRenderer.on(IpcChannels.WINDOW_FULLSCREEN_STATE_CHANNEL, wrappedListener);
      return () => {
        ipcRenderer.removeListener(IpcChannels.WINDOW_FULLSCREEN_STATE_CHANNEL, wrappedListener);
      };
    },
    getUpdateState: () => ipcRenderer.invoke(IpcChannels.UPDATE_GET_STATE_CHANNEL),
    setUpdateInstallPolicy: (policy) =>
      ipcRenderer.invoke(IpcChannels.UPDATE_SET_INSTALL_POLICY_CHANNEL, policy),
    checkForUpdate: () => ipcRenderer.invoke(IpcChannels.UPDATE_CHECK_CHANNEL),
    downloadUpdate: () => ipcRenderer.invoke(IpcChannels.UPDATE_DOWNLOAD_CHANNEL),
    installUpdate: () => ipcRenderer.invoke(IpcChannels.UPDATE_INSTALL_CHANNEL),
    cliCommand: {
      getState: () => ipcRenderer.invoke(IpcChannels.CLI_COMMAND_GET_STATE_CHANNEL),
      install: () => ipcRenderer.invoke(IpcChannels.CLI_COMMAND_INSTALL_CHANNEL),
      uninstall: () => ipcRenderer.invoke(IpcChannels.CLI_COMMAND_UNINSTALL_CHANNEL),
    },
    onUpdateState: (listener) => {
      const wrappedListener = (_event: Electron.IpcRendererEvent, state: unknown) => {
        if (typeof state !== "object" || state === null) return;
        listener(state as Parameters<typeof listener>[0]);
      };

      ipcRenderer.on(IpcChannels.UPDATE_STATE_CHANNEL, wrappedListener);
      return () => {
        ipcRenderer.removeListener(IpcChannels.UPDATE_STATE_CHANNEL, wrappedListener);
      };
    },
    webLinks: {
      setReady: (ready) => ipcRenderer.invoke(IpcChannels.WEB_LINK_READY_CHANNEL, ready),
      onOpen: (listener) => {
        const wrappedListener = (_event: Electron.IpcRendererEvent, url: unknown) => {
          if (typeof url === "string") listener(url);
        };
        ipcRenderer.on(IpcChannels.WEB_LINK_OPEN_CHANNEL, wrappedListener);
        return () => {
          ipcRenderer.removeListener(IpcChannels.WEB_LINK_OPEN_CHANNEL, wrappedListener);
        };
      },
    },
    appActivation: {
      setReady: (ready) =>
        ipcRenderer.invoke(IpcChannels.DESKTOP_APP_ACTIVATION_READY_CHANNEL, ready),
      complete: (response) =>
        ipcRenderer.invoke(IpcChannels.DESKTOP_APP_ACTIVATION_COMPLETE_CHANNEL, response),
      onRequest: (listener) => {
        const wrappedListener = (_event: Electron.IpcRendererEvent, request: unknown) => {
          if (typeof request !== "object" || request === null) return;
          listener(request as Parameters<typeof listener>[0]);
        };
        ipcRenderer.on(IpcChannels.DESKTOP_APP_ACTIVATION_REQUEST_CHANNEL, wrappedListener);
        return () => {
          ipcRenderer.removeListener(
            IpcChannels.DESKTOP_APP_ACTIVATION_REQUEST_CHANNEL,
            wrappedListener,
          );
        };
      },
    },
  } satisfies DesktopBridge);
