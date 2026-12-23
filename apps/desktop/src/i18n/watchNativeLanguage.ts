import { resolveLocale } from "@ntpo/client-runtime/locales";
import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as ElectronApp from "../electron/ElectronApp.ts";
import * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";
import { nativeLocales, type NativeLocale } from "./nativeMessages.ts";

export const watchNativeLanguage = Effect.fn("desktop.watchNativeLanguage")(function* (
  onLanguage: (locale: NativeLocale) => void,
) {
  const settings = yield* DesktopClientSettings.DesktopClientSettings;
  const app = yield* ElectronApp.ElectronApp;
  const systemLanguages = yield* app.preferredLanguages;
  let last: NativeLocale | undefined;
  const update = (language: string) => {
    const locale = resolveLocale(language, systemLanguages, nativeLocales, "en") as NativeLocale;
    if (last === locale) return;
    last = locale;
    onLanguage(locale);
  };
  yield* settings.onCommitted((value) => update(value.language));
  const stored = yield* settings.get.pipe(Effect.orElseSucceed(() => Option.none()));
  if (last === undefined)
    update(Option.getOrUndefined(stored)?.language ?? DEFAULT_CLIENT_SETTINGS.language);
});
