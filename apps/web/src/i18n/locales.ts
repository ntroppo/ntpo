import gtConfig from "../../gt.config.json";

export const SOURCE_LOCALE = gtConfig.defaultLocale;
export const DEFAULT_LANGUAGE_SETTING = "system";
export const DEFAULT_LOCALE = "en";
export const SUPPORTED_LOCALES: ReadonlyArray<string> = [SOURCE_LOCALE, ...gtConfig.locales];
