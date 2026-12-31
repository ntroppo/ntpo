import { getResearchLocale } from "~/research/i18n";

/** Tab titles are read outside React, so this follows the locale the other panel tabs use. */
export const taskMapTitle = () => (getResearchLocale() === "ko" ? "작업" : "Tasks");
