import { resolveLocaleSelection } from "@ntpo/client-runtime/locales";
import { ClientSettingsSchema } from "@ntpo/contracts";
import * as Schema from "effect/Schema";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const settings = vi.hoisted(() => ({ language: "system" }));
const decodeClientSettings = Schema.decodeSync(ClientSettingsSchema);

vi.mock("gt-react", () => ({
  getTranslationsSnapshot: async (locale: string) => ({ [locale]: { greeting: locale } }),
}));
vi.mock("../hooks/useSettings", () => ({
  getClientSettings: () => settings,
  subscribeClientSettings: () => () => {},
  updateClientSettings: async (patch: { language?: string }) => {
    if (patch.language !== undefined) settings.language = patch.language;
    return true;
  },
}));
vi.mock("./initializeI18n", () => ({ initializeI18n: () => {} }));
vi.mock("./messages", () => ({ setActiveLocale: () => {} }));

describe("startI18n", () => {
  let languages: string[];

  beforeEach(() => {
    vi.resetModules();
    languages = ["en-US"];
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("navigator", {
      get languages() {
        return languages;
      },
    });
    vi.stubGlobal("document", { documentElement: { lang: "en" } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ["system", "en", "fr"],
    ["ko", "ko", "ko"],
    ["en", "en", "en"],
  ])(
    "with language %s, starts in %s and browser languagechange selects %s",
    async (language, initial, locale) => {
      settings.language = language;
      const { getI18nSnapshot, startI18n, whenLocaleReady } = await import("./runtime");
      startI18n();
      await whenLocaleReady();
      expect(getI18nSnapshot()).toMatchObject({ locale: initial });

      languages = ["fr-CA", "en-US"];
      window.dispatchEvent(new Event("languagechange"));
      await whenLocaleReady();

      expect(getI18nSnapshot()).toMatchObject({ locale });
      expect(document.documentElement.lang).toBe(locale);
    },
  );

  it.each([
    ["ko", ["en-US"], "ko"],
    ["en", ["ko-KR"], "en"],
    ["system", ["it-IT", "de-DE", "en-US"], "de"],
    ["system", ["en-US", "ko-KR"], "en"],
    ["it", ["fr-CA", "en-US"], "fr"],
    ["system", ["it-IT"], "en"],
  ])(
    "resolves saved language %s with browser languages %j to %s",
    async (language, browserLanguages, locale) => {
      settings.language = language;
      languages = browserLanguages;
      const { getI18nSnapshot, startI18n, whenLocaleReady } = await import("./runtime");
      startI18n();
      await whenLocaleReady();
      expect(getI18nSnapshot()).toMatchObject({ locale });
    },
  );
});

describe("app language defaults", () => {
  it.each([
    [{}, "en-US", "en", "en-US"],
    [{}, "ko-KR", "ko", "ko-KR"],
    [{}, "it-IT", "en", "it-IT"],
    [{ language: "ko" }, "en-US", "ko", "ko"],
  ])(
    "resolves saved settings %j with browser %s",
    async (saved, browser, catalogLocale, formattingLocale) => {
      const { DEFAULT_LOCALE, SUPPORTED_LOCALES } = await import("./locales");
      const decoded = decodeClientSettings(saved);
      expect(
        resolveLocaleSelection(decoded.language, [browser], SUPPORTED_LOCALES, DEFAULT_LOCALE),
      ).toEqual({ catalogLocale, formattingLocale });
    },
  );

  it.each([
    ["en-US", "en"],
    ["ko-KR", "ko"],
  ])("persists system on reset and follows browser %s", async (browser, locale) => {
    vi.resetModules();
    settings.language = locale === "ko" ? "en" : "ko";
    vi.stubGlobal("navigator", { languages: [browser] });
    vi.stubGlobal("document", { documentElement: { lang: "" } });
    try {
      const { getI18nSnapshot, resetAppLanguage, whenLocaleReady } = await import("./runtime");
      expect(await resetAppLanguage()).toBe(true);
      await whenLocaleReady();
      expect(settings.language).toBe("system");
      const { DEFAULT_LOCALE, SUPPORTED_LOCALES } = await import("./locales");
      expect(
        resolveLocaleSelection(settings.language, [browser], SUPPORTED_LOCALES, DEFAULT_LOCALE)
          .catalogLocale,
      ).toBe(locale);
      expect(getI18nSnapshot().locale).toBe(locale);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
