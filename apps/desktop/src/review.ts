// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalTimers:off - Electron IPC uses native file handles, expiry timers and worker threads.
import { isCloudMachineAlias } from "@ntpo/contracts";
import { discoverSshHosts } from "@ntpo/ssh/config";
import { resolveSshCommand } from "@ntpo/ssh/command";
import * as Effect from "effect/Effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { fetchRemoteFiles, source } from "./ssh/remoteImport.ts";
import { app, type BrowserWindow, ipcMain, dialog, clipboard } from "electron";
import * as NodeFS from "node:fs";
import type { RemoteSource } from "./ssh/remoteImport.ts";
import * as NodePath from "node:path";
import * as NodeWorkerThreads from "node:worker_threads";
import * as NodeCrypto from "node:crypto";
import { loopFile, readLoops, loopTarget, loopToken } from "./loopSnapshot.ts";
import { executionOrbit } from "../../../packages/research-workbench-core/src/execution.ts";

import { WatchService, validateStage } from "./workbench/watchService.ts";
import { reviewMethodAllowed, validReviewCommand } from "./workbench/offline.ts";
import { watchError } from "./workbench/localWatch.ts";
import type {
  Command,
  LocalWatchBookmark,
  Response,
} from "../../../packages/research-workbench-core/src/model.ts";

type Target = ReturnType<typeof loopTarget>;
let target: Target = null;
let mainContents: Electron.WebContents | undefined;
export function isReviewMain(sender: Electron.WebContents) {
  return mainContents === sender && !sender.isDestroyed();
}
export function takeTarget() {
  const value = target;
  target = null;
  return value;
}
export function reviewOrigin(raw: string) {
  const url = URL.parse(raw);
  const dev = process.env.VITE_DEV_SERVER_URL;
  return (
    !!url &&
    (((url.protocol === "ntpo:" || url.protocol === "ntpo-dev:") && url.host === "app") ||
      !!(
        !app.isPackaged &&
        dev &&
        /^https?:$/u.test(url.protocol) &&
        url.origin === URL.parse(dev)?.origin
      ))
  );
}
const remote = {
  source,
  fetchRemoteFiles,
  hosts: async () => {
    const hosts = await Effect.runPromise(
      discoverSshHosts({ homeDir: app.getPath("home") }).pipe(Effect.provide(NodeServices.layer)),
    );
    return hosts
      .filter((h) => h.source === "ssh-config" && !isCloudMachineAlias(h.alias))
      .map((h) => h.alias);
  },
  command: () => Effect.runPromise(resolveSshCommand),
};
const cancelled = { ok: false, code: "CANCELLED", message: "취소", retryable: false };
const unavailable = {
  ok: false as const,
  code: "STORE_UNAVAILABLE",
  message: "저장소를 열 수 없습니다",
  retryable: false,
};

export function registerReviewService(win: BrowserWindow, offline = false) {
  const contents = win.webContents;
  if (!offline) mainContents = contents;
  const openChat = (next: Target) => {
    if (win.isDestroyed()) return;
    target = next;
    contents.send("ntpo:loop-ready");
  };
  const home = process.env.NTPO_HOME || NodePath.join(app.getPath("home"), ".ntpo");
  const root = NodePath.join(
    home,
    !app.isPackaged && process.env.VITE_DEV_SERVER_URL ? "review-dev" : "review",
  );
  const worker = new NodeWorkerThreads.Worker(
    NodePath.join(__dirname, "workbench/reviewWorker.cjs"),
    { workerData: root },
  );
  const pending = new Map<string, (value: Response<unknown>) => void>();
  let stopped = false;
  let navigation = 0;
  const stop = () => {
    stopped = true;
    watches.close();
    for (const resolve of pending.values()) resolve(unavailable);
    pending.clear();
  };
  worker.on("error", stop);
  worker.on("exit", stop);
  worker.on(
    "message",
    async ({
      id,
      result,
      copy,
      signal,
    }: {
      id: string;
      result: Response<unknown>;
      copy?: string;
      signal?: Int32Array;
    }) => {
      if (!pending.has(id)) return;
      if (signal && typeof copy === "string") {
        try {
          await clipboard.writeText(copy);
          Atomics.store(signal, 0, (await clipboard.readText()) === copy ? 1 : -1);
        } catch {
          Atomics.store(signal, 0, -1);
        }
        Atomics.notify(signal, 0);
        return;
      }
      pending.get(id)?.(result);
      pending.delete(id);
    },
  );
  const handles = new Map<
    string,
    {
      paths: string[];
      until: number;
      project: string;
      folder?: boolean;
      remote?: RemoteSource;
      localWatch?: LocalWatchBookmark;
    }
  >();
  const execute = (command: Command, access: object = {}) =>
    new Promise<Response<unknown>>((resolve) => {
      if (stopped) return resolve(unavailable);
      const id = NodeCrypto.randomUUID();
      pending.set(id, resolve);
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Node worker thread channel, not a window.
      worker.postMessage({ id, command, access });
    });
  const watches = new WatchService(
    execute,
    async () => (await dialog.showOpenDialog(win, { properties: ["openDirectory"] })).filePaths[0],
    handles,
    (c) => {
      if (!stopped && !contents.isDestroyed() && reviewOrigin(contents.getURL()))
        contents.send("ntpo:watch-changed", c);
    },
  );
  const controller = new AbortController();
  let transferring = false;
  let stage = "";
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const discard = () => {
    watches.discard();
    handles.clear();
    clearTimeout(expiry);
    if (stage) {
      NodeFS.rm(stage, { recursive: true, force: true }, () => {});
      stage = "";
    }
  };
  const trusted = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) =>
    !contents.isDestroyed() &&
    event.sender === contents &&
    event.senderFrame === contents.mainFrame &&
    (offline
      ? event.senderFrame.url.startsWith("ntpo://app/")
      : reviewOrigin(event.senderFrame.url));
  ipcMain.handle("ntpo:review", async (event, command: unknown) => {
    if (
      !trusted(event) ||
      !validReviewCommand(command) ||
      !reviewMethodAllowed(command.method, offline)
    )
      return unavailable;
    const generation = navigation;
    const { method, input } = command;
    const file = loopFile(app.getPath("home"));
    if (method === "loops.snapshot")
      return {
        ok: true,
        revision: command.expectedRevision,
        data: readLoops(file).map((s) => ({ ...executionOrbit(s), token: loopToken(s) })),
      };
    if (method === "mode.chat") {
      if (offline) return unavailable;
      const target =
        typeof input.token === "string" ? loopTarget(file, input.token, input.panel) : null;
      if (input.token !== undefined && !target) return unavailable;
      openChat(target);
      return { ok: true, data: true, revision: command.expectedRevision };
    }
    if (method === "draft.copy" && typeof input.text === "string") {
      await clipboard.writeText(input.text);
      return { ok: true, revision: command.expectedRevision, data: true };
    }
    if (stopped) return unavailable;
    if (typeof method === "string" && method.startsWith("watch.")) return watches.call(command);
    if (method === "remote.hosts" || method === "remote.fetch") {
      if (transferring) return { ...cancelled, code: "BUSY" };
      transferring = true;
      try {
        if (process.env.VITE_DEV_SERVER_URL && process.env.NTPO_DEV_SSH !== "on")
          throw Error("SSH_DISABLED");
        const aliases = await remote.hosts();
        if (method === "remote.hosts")
          return { ok: true, revision: command.expectedRevision, data: aliases };
        const spec = remote.source(input);
        if (!aliases.includes(spec.alias)) throw Error("INVALID_PATH");
        const answer = await dialog.showMessageBox(win, {
          message: "SSH 결과를 읽기 전용으로 가져올까요?",
          detail:
            spec.alias +
            " · " +
            spec.dir +
            " · " +
            spec.pattern +
            "\n허용된 자료만 임시로 내려받습니다. 가져오기를 확정하면 이 위치도 프로젝트에 저장됩니다.",
          buttons: ["취소", "결과 확인"],
          defaultId: 0,
          cancelId: 0,
        });
        if (answer.response !== 1 || stopped) return cancelled;
        const result = await remote.fetchRemoteFiles(
          await remote.command(),
          spec,
          controller.signal,
        );
        discard();
        stage = result.stage;
        if (stopped) {
          discard();
          return cancelled;
        }
        const handle = NodeCrypto.randomUUID();
        handles.set(handle, {
          paths: result.paths,
          until: Date.now() + 600000,
          project: command.projectId,
          remote: spec,
        });
        expiry = setTimeout(discard, 600000);
        return {
          ok: true,
          revision: command.expectedRevision,
          data: { handle, names: result.paths.map((p) => NodePath.basename(p)) },
        };
      } catch (e) {
        const code =
          e instanceof Error &&
          [
            "INVALID_PATH",
            "FILE_COUNT",
            "TOTAL_LIMIT",
            "HOST_KEY",
            "SSH_DISABLED",
            "SOURCE_CHANGED",
            "INVALID_FILE",
          ].includes(e.message)
            ? e.message
            : "SFTP_FAILED";
        return { ...cancelled, code };
      } finally {
        transferring = false;
      }
    }
    const access: {
      remote?: RemoteSource;
      localWatch?: LocalWatchBookmark;
      paths?: string[];
      destination?: string;
      build: string;
      os: string;
    } = {
      build: app.getVersion(),
      // oxlint-disable-next-line ntpo/no-global-process-runtime -- Standalone review bootstrap supplies the worker's OS label without an Effect runtime.
      os: process.platform,
    };
    if (method === "sync.choose") {
      const dir = await dialog.showOpenDialog(win, { properties: ["openDirectory"] });
      if (!dir.filePaths[0]) return cancelled;
      const handle = NodeCrypto.randomUUID();
      handles.clear();
      handles.set(handle, {
        paths: dir.filePaths,
        until: Date.now() + 600000,
        project: command.projectId,
        folder: true,
      });
      return { ok: true, revision: command.expectedRevision, data: handle };
    }
    if (method === "sync.import" || method === "sync.export") {
      const item = handles.get(String(input.handle));
      handles.delete(String(input.handle));
      if (!item?.folder || item.project !== command.projectId || item.until < Date.now())
        return { ...cancelled, code: "HANDLE_EXPIRED" };
      if (
        method === "sync.export" &&
        (
          await dialog.showMessageBox(win, {
            message: "팀 폴더에 검토 기록을 추가할까요?",
            detail:
              item.paths[0] +
              "\n주장과 근거 원문, 판단, 질문, 응답과 스냅샷 정보를 포함합니다. Git 전송은 직접 진행하세요.",
            buttons: ["취소", "기록 추가"],
            defaultId: 0,
            cancelId: 0,
          })
        ).response !== 1
      )
        return cancelled;
      if (!item.paths[0]) return cancelled;
      access.destination = item.paths[0];
    }
    if (method === "imports.choose") {
      const files = await dialog.showOpenDialog(win, {
        properties: ["openFile", "multiSelections"],
        filters: [
          {
            name: "연구 자료",
            extensions: ["md", "txt", "markdown", "csv", "json", "png", "jpg", "jpeg"],
          },
        ],
      });
      if (files.canceled) return cancelled;
      const handle = NodeCrypto.randomUUID();
      handles.clear();
      handles.set(handle, {
        paths: files.filePaths,
        until: Date.now() + 600000,
        project: command.projectId,
      });
      return {
        ok: true,
        revision: command.expectedRevision,
        data: { handle, names: files.filePaths.map((f) => NodePath.basename(f)) },
      };
    }
    if (method === "imports.preview" && input.handle) {
      const item = handles.get(String(input.handle));
      if (!item || item.folder || item.until < Date.now() || item.project !== command.projectId)
        return { ...cancelled, code: "HANDLE_EXPIRED" };
      if (item.localWatch) {
        try {
          validateStage(item.localWatch);
        } catch (error) {
          return { ...cancelled, code: watchError(error) };
        }
        access.localWatch = item.localWatch;
      }
      access.paths = item.paths;
      if (item.remote) access.remote = item.remote;
    }
    if (method === "imports.cancel") discard();
    if (method === "storage.backup" || method === "storage.restore") {
      const dir = await dialog.showOpenDialog(win, { properties: ["openDirectory"] });
      const choice = dir.filePaths[0];
      if (!choice) return cancelled;
      if (
        method === "storage.restore" &&
        (
          await dialog.showMessageBox(win, {
            message: "검토 자료를 선택한 백업으로 교체할까요?",
            detail: "현재 검토 자료가 교체됩니다. 채팅과 원본 파일은 유지됩니다.",
            buttons: ["취소", "복원"],
            defaultId: 0,
            cancelId: 0,
          })
        ).response !== 1
      )
        return cancelled;
      access.destination = choice;
    }
    if (method === "report.export") {
      const file = await dialog.showSaveDialog(win, {
        defaultPath: "ntpo-report.md",
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      if (file.canceled || !file.filePath) return cancelled;
      access.destination = file.filePath;
    }
    if (method === "packets.export") {
      const file = await dialog.showSaveDialog(win, {
        defaultPath: "review.ntpo-review.html",
        filters: [{ name: "ntpo 검토 패킷", extensions: ["html"] }],
      });
      if (file.canceled || !file.filePath) return cancelled;
      access.destination = file.filePath;
    }
    if (
      method === "pilot.export" ||
      method === "plans.export" ||
      (method === "diagnostics.export" && input.save)
    ) {
      const file = await dialog.showSaveDialog(win, {
        defaultPath:
          method === "plans.export"
            ? input.markdown
              ? "next-plan.md"
              : "next-plan.json"
            : method === "pilot.export"
              ? "ntpo-pilot.json"
              : "ntpo-diagnostics.json",
      });
      if (!file.filePath) return cancelled;
      access.destination = file.filePath;
    }
    const result = await execute(command, access);
    if (generation === navigation && result.ok) {
      if (method === "imports.commit" || method === "storage.restore") discard();
      if (
        ["imports.commit", "storage.restore", "projects.delete", "projects.update"].includes(
          method,
        ) &&
        !stopped
      )
        await watches.scan(command, method === "storage.restore");
    }
    return result;
  });
  let ready = false;
  let flushed = false;
  let closing = false;
  let quitting = false;
  const close = (event: Electron.Event) => {
    if (flushed) {
      if (!quitting) flushed = false;
      return;
    }
    if (
      !ready ||
      contents.isDestroyed() ||
      contents.isCrashed() ||
      !reviewOrigin(contents.getURL())
    )
      return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    contents.send("ntpo:closing");
  };
  const beforeQuit = (event: Electron.Event) => {
    quitting = true;
    close(event);
  };
  const listening = (event: Electron.IpcMainEvent) => {
    if (trusted(event)) ready = true;
  };
  const reset = () => {
    navigation++;
    ready = closing = quitting = false;
    watches.close();
    discard();
  };
  contents.on("did-start-navigation", (event) => {
    if (event.isMainFrame && !event.isSameDocument) {
      reset();
    }
  });
  contents.on("render-process-gone", reset);
  const validReply = (event: Electron.IpcMainEvent) => closing && trusted(event);
  const blocked = (event: Electron.IpcMainEvent) => {
    if (!validReply(event)) return;
    closing = quitting = false;
    if (!win.isVisible()) win.show();
    win.focus();
  };
  const saved = (event: Electron.IpcMainEvent) => {
    if (!validReply(event)) return;
    flushed = true;
    closing = false;
    if (quitting) {
      app.quit();
      flushed = quitting = false;
    } else win.close();
  };
  const exited = Promise.withResolvers<void>();
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    win.off("closed", dispose);
    win.off("close", close);
    app.off("before-quit", beforeQuit);
    ipcMain.off("ntpo:review-ready", listening);
    ipcMain.off("ntpo:blocked", blocked);
    ipcMain.off("ntpo:flushed", saved);

    controller.abort();
    discard();
    stop();
    void worker.terminate().then(() => exited.resolve(), exited.reject);
    ipcMain.removeHandler("ntpo:review");
    if (mainContents === contents) mainContents = undefined;
    target = null;
  };
  app.prependListener("before-quit", beforeQuit);
  ipcMain.on("ntpo:review-ready", listening);
  ipcMain.on("ntpo:blocked", blocked);
  ipcMain.on("ntpo:flushed", saved);
  win.prependListener("close", close);
  win.once("closed", dispose);
  return exited.promise;
}
