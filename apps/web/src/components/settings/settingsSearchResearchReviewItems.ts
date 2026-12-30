import { msg } from "gt-react";
import type { SettingsSearchItem } from "./settingsSearch";

export const RESEARCH_REVIEW_SETTINGS_SEARCH_ITEMS = [
  {
    id: "research-review-model",
    title: msg("Default experiment review model"),
    to: "/settings/models",
    scope: "environment-defaults",
    searchTerms: ["research study verification reviewer independent check 검수 검증"],
  },
  {
    id: "research-review-start",
    title: msg("Start experiment reviews"),
    to: "/settings/models",
    scope: "environment-defaults",
    searchTerms: ["research study automatic manual per study 자동 검수"],
  },
  {
    id: "research-review-hides-conclusion",
    title: msg("Hide the author's conclusion"),
    to: "/settings/models",
    scope: "environment-defaults",
    searchTerms: ["research study blind independent review 블라인드 검수"],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;
