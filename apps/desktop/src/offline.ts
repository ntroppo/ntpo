import { app, BrowserWindow, dialog, Menu, session } from "electron";
import type { ReviewAction } from "../../../packages/research-workbench-core/src/model.ts";
import { offlineWindows } from "./workbench/offline.ts";
type Client = { clientAssetsDir: string; preloadPath: string };
import * as Effect from "effect/Effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  serveDesktopAsset,
  getDesktopOrigin,
  getDesktopScheme,
} from "./electron/ElectronProtocol.ts";
import { registerReviewService } from "./review.ts";

// oxlint-disable-next-line ntpo/no-global-process-runtime -- Electron's offline bootstrap runs before the platform layer.
const mac = process.platform === "darwin";
function configureSession(client: Client) {
  const scheme = getDesktopScheme(false);
  const origin = getDesktopOrigin(false);
  const ses = session.fromPartition("offline");
  ses.setPermissionRequestHandler((_wc, _perm, respond) => respond(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setSpellCheckerEnabled(false);
  ses.webRequest.onBeforeRequest((details, done) =>
    done({
      cancel: !details.url.startsWith(origin + "/") && !details.url.startsWith("data:image/"),
    }),
  );
  ses.protocol.handle(scheme, async (request) => {
    const response = await Effect.runPromise(
      serveDesktopAsset(request, client.clientAssetsDir).pipe(Effect.provide(NodeServices.layer)),
    );
    response.headers.set(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'",
    );
    if (response.headers.get("content-type")?.startsWith("text/html")) {
      const html = (await response.text()).replaceAll(/<script>[\s\S]*?<\/script>/gu, "");
      return new Response(html, { headers: response.headers, status: response.status });
    }
    return response;
  });
  return ses;
}

function openOffline(client: Client, ses: Electron.Session) {
  const win = new BrowserWindow({
    title: "ntpo",
    width: 1340,
    height: 884,
    minWidth: 640,
    minHeight: 480,
    autoHideMenuBar: true,
    webPreferences: {
      session: ses,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
      preload: client.preloadPath,
      additionalArguments: ["--ntpo-offline"],
    },
  });
  if (!mac) win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  const disposed = registerReviewService(win, true);
  const loaded = win.loadURL(getDesktopOrigin(false) + "/#/review");
  return { win, loaded, disposed };
}

function installMacMenu(send: (action: ReviewAction) => void) {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: "about" },
          { type: "separator" },
          {
            id: "review-settings",
            label: "프로젝트 설정…",
            accelerator: "Cmd+,",
            click: () => send("settings"),
          },
          { type: "separator" },
          { role: "services" },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit", accelerator: "Cmd+Q" },
        ],
      },
      {
        label: "파일",
        submenu: [
          {
            id: "review-open",
            label: "보고서 열기…",
            accelerator: "Cmd+O",
            click: () => send("open"),
          },
          { type: "separator" },
          { role: "close", accelerator: "Cmd+W" },
        ],
      },
      { role: "editMenu" },
      { role: "windowMenu" },
    ]),
  );
}
const boot = globalThis as typeof globalThis & {
  ntpoBoot?: {
    normal: boolean;
    normalLaunch: (argv: readonly string[]) => boolean;
  };
};
export function awaitChat(client: Client) {
  const launch = boot.ntpoBoot;
  if (!launch) return Promise.resolve();
  let notifying = false;
  const conflict = async () => {
    if (notifying) return;
    notifying = true;
    try {
      await app.whenReady();
      await dialog.showMessageBox({
        type: "info",
        title: "ntpo",
        message: launch.normal
          ? "현재 ntpo가 일반 모드로 실행 중입니다."
          : "현재 ntpo가 오프라인 모드로 실행 중입니다.",
        detail: "모드를 바꾸려면 실행 중인 ntpo를 종료한 뒤 다시 열어 주세요.",
        buttons: ["확인"],
      });
    } finally {
      notifying = false;
    }
  };
  app.on("second-instance", (_event, argv) => {
    if (launch.normalLaunch(argv) !== launch.normal) void conflict();
  });
  if (launch.normal) return Promise.resolve();
  app.on("open-url", (event) => {
    event.preventDefault();
    void conflict();
  });
  app.on("window-all-closed", () => {
    if (!mac) app.quit();
  });
  const failed = () => {
    dialog.showErrorBox("ntpo", "검토 화면을 열 수 없습니다.");
    app.quit();
  };
  // One protocol, native menu and activation listener for the entire offline session.
  void app
    .whenReady()
    .then(() => {
      const ses = configureSession(client);
      const windows = offlineWindows(() => openOffline(client, ses));
      const activate = () => {
        void windows.present().catch(failed);
      };
      app.once("will-quit", windows.stop);
      if (mac) {
        app.on("activate", activate);
        installMacMenu((action) => {
          void windows
            .present()
            .then(() => {
              windows.current()?.webContents.send("ntpo:review-menu", action);
            })
            .catch(failed);
        });
      }
      app.on("second-instance", (_event, argv) => {
        if (!launch.normalLaunch(argv)) activate();
      });
      activate();
    })
    .catch(failed);
  return new Promise<void>(() => {});
}
