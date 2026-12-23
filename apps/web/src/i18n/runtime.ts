import { resolveLocale } from "@ntpo/client-runtime/locales";
import { getTranslationsSnapshot } from "gt-react";

import {
  getClientSettings,
  subscribeClientSettings,
  updateClientSettings,
} from "../hooks/useSettings";
import { setResearchLocale } from "../research/i18n";
import { initializeI18n } from "./initializeI18n";
import {
  DEFAULT_LANGUAGE_SETTING,
  DEFAULT_LOCALE,
  SOURCE_LOCALE,
  SUPPORTED_LOCALES,
} from "./locales";

type LocaleTranslations = Awaited<ReturnType<typeof getTranslationsSnapshot>>;

export interface I18nSnapshot {
  readonly locale: string;
  readonly translations: LocaleTranslations;
}

const loadedTranslations: LocaleTranslations = { [SOURCE_LOCALE]: {} };
const pendingLoads = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let snapshot: I18nSnapshot = { locale: SOURCE_LOCALE, translations: { ...loadedTranslations } };
let requestedLocale = DEFAULT_LOCALE;
let gtReady: Promise<unknown> = Promise.resolve();

function loadLocale(locale: string): Promise<void> {
  if (locale in loadedTranslations) return Promise.resolve();
  let load = pendingLoads.get(locale);
  if (!load) {
    // GT resolves a failed load to an empty catalog. Leave it uncached: English renders now
    // and the next request retries.
    load = gtReady
      .then(() => getTranslationsSnapshot(locale))
      .then((loaded) => {
        pendingLoads.delete(locale);
        const translations = loaded[locale];
        if (translations && Object.keys(translations).length > 0) {
          loadedTranslations[locale] = translations;
        }
      })
      .catch(() => {
        pendingLoads.delete(locale);
      });
    pendingLoads.set(locale, load);
  }
  return load;
}

function activateLocale(locale: string): void {
  if (requestedLocale !== locale) return;
  if (snapshot.locale === locale && snapshot.translations[locale] === loadedTranslations[locale]) {
    return;
  }
  snapshot = { locale, translations: { ...loadedTranslations } };
  if (document.documentElement) document.documentElement.lang = locale;
  setResearchLocale(locale === "ko" ? "ko" : "en");
  for (const listener of listeners) listener();
}

function applyLanguageSetting(): void {
  // Not desktopBridge.getSystemLocale(): that is the regional/time locale, not the UI language.
  requestedLocale = resolveLocale(
    getClientSettings().language,
    navigator.languages,
    SUPPORTED_LOCALES,
    DEFAULT_LOCALE,
  );
  void whenLocaleReady();
}

export function chooseAppLanguage(locale: string): Promise<boolean> {
  return updateClientSettings({ language: locale }).finally(applyLanguageSetting);
}

export function resetAppLanguage(): Promise<boolean> {
  return updateClientSettings({ language: DEFAULT_LANGUAGE_SETTING }).finally(applyLanguageSetting);
}

/** GT's own locale setters write the saved setting, which stays the only source of truth. */
export function persistGTLocale(locale: string): void {
  void chooseAppLanguage(locale);
}

export function startI18n(): void {
  gtReady = Promise.resolve(initializeI18n(persistGTLocale)).catch(() => undefined);
  subscribeClientSettings(applyLanguageSetting);
  window.addEventListener("languagechange", applyLanguageSetting);
  applyLanguageSetting();
}

/** Resolves once the requested locale's translations are ready; immediate for English. */
export function whenLocaleReady(): Promise<void> {
  const locale = requestedLocale;
  return loadLocale(locale).then(() => activateLocale(locale));
}

export function subscribeI18n(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getI18nSnapshot(): I18nSnapshot {
  return snapshot;
}
