import { MAC_PERMISSION_SETTINGS_URLS, type MacPermission } from "../permissions/MacPermission.ts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as Electron from "electron";

export function parseSafeExternalUrl(rawUrl: unknown): Option.Option<string> {
  if (typeof rawUrl !== "string") return Option.none();
  const url = URL.parse(rawUrl);
  return url &&
    (url.protocol === "http:" || url.protocol === "https:") &&
    !url.username &&
    !url.password
    ? Option.some(url.href)
    : Option.none();
}

export const parseWebExternalUrl = parseSafeExternalUrl;

export class ElectronShell extends Context.Service<
  ElectronShell,
  {
    readonly openExternal: (rawUrl: unknown) => Effect.Effect<boolean>;
    readonly openSystemSettings: (pane: MacPermission) => Effect.Effect<boolean>;
    readonly copyText: (text: string) => Effect.Effect<void>;
  }
>()("@ntpo/desktop/electron/ElectronShell") {}

const confirmExternal = (url: string) =>
  Effect.tryPromise(async () => {
    const { response } = await Electron.dialog.showMessageBox({
      type: "question",
      message: "Open this link outside ntpo?",
      detail: url,
      buttons: ["Cancel", "Open"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (response !== 1) return false;
    await Electron.shell.openExternal(url);
    return true;
  }).pipe(Effect.orElseSucceed(() => false));

export const make = ElectronShell.of({
  openExternal: Effect.fn("ElectronShell.openExternal")(function (rawUrl) {
    return Option.match(parseSafeExternalUrl(rawUrl), {
      onNone: () => Effect.succeed(false),
      onSome: confirmExternal,
    });
  }),
  openSystemSettings: Effect.fn("ElectronShell.openSystemSettings")(function (pane) {
    return confirmExternal(MAC_PERMISSION_SETTINGS_URLS[pane]);
  }),
  copyText: Effect.fn("ElectronShell.copyText")(function (text) {
    return Effect.promise(() => Electron.clipboard.writeText(text).catch(() => undefined));
  }),
});

export const layer = Layer.succeed(ElectronShell, make);

export const openLogsPath = Effect.fn("ElectronShell.openLogsPath")(function* (path: string) {
  const error = yield* Effect.promise(() => Electron.shell.openPath(path));
  if (error.length > 0) yield* Effect.logError("Could not open server logs", { path });
});
