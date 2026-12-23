import { assert, it } from "@effect/vitest";
import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as ElectronApp from "../electron/ElectronApp.ts";
import * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";
import { watchNativeLanguage } from "./watchNativeLanguage.ts";

it.effect("follows the system UI language and rebuilds only when the selected locale changes", () =>
  Effect.gen(function* () {
    const changes: string[] = [];
    const settings = yield* DesktopClientSettings.DesktopClientSettings;
    yield* watchNativeLanguage((locale) => changes.push(locale));
    yield* settings.set({ ...DEFAULT_CLIENT_SETTINGS, language: "zh" });
    yield* settings.set({ ...DEFAULT_CLIENT_SETTINGS, language: "zh", appearanceContrast: 70 });
    yield* settings.set({ ...DEFAULT_CLIENT_SETTINGS, language: "system" });
    assert.deepEqual(changes, ["pt-BR", "zh", "pt-BR"]);
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        DesktopClientSettings.layerTest(
          Option.some({ ...DEFAULT_CLIENT_SETTINGS, language: "system" }),
        ),
        Layer.mock(ElectronApp.ElectronApp, {
          preferredLanguages: Effect.succeed(["pt-BR", "en"]),
        }),
      ),
    ),
  ),
);

it.each([
  ["en-US", "en"],
  ["ko-KR", "ko"],
  ["it-IT", "en"],
])("uses system language %s without a settings file", (systemLanguage, expected) =>
  Effect.gen(function* () {
    const changes: string[] = [];
    yield* watchNativeLanguage((locale) => changes.push(locale));
    assert.deepEqual(changes, [expected]);
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        DesktopClientSettings.layerTest(),
        Layer.mock(ElectronApp.ElectronApp, {
          preferredLanguages: Effect.succeed([systemLanguage]),
        }),
      ),
    ),
    Effect.scoped,
    Effect.runPromise,
  ),
);
