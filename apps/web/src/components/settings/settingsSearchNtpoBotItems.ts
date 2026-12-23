import { msg } from "gt-react";
import type { SettingsSearchItem } from "./settingsSearch";
export const NTPO_BOT_SEARCH_ITEMS = [
  {
    id: "ntpo-bot-alerts",
    title: msg("Bot alerts"),
    to: "/settings/ntpo-bot",
    targetId: "ntpo-bot-alerts",
    searchTerms: ["bot notification approval question sign in finished off"],
  },
  {
    id: "ntpo-bot-suggestions",
    title: msg("Suggestions on the bot's home"),
    to: "/settings/ntpo-bot",
    targetId: "ntpo-bot-suggestions",
    searchTerms: ["ntpo bot home suggested connect slack hide show"],
  },
  {
    id: "ntpo-bot-profile",
    title: msg("Name, avatar and purpose"),
    to: "/settings/ntpo-bot",
    targetId: "ntpo-bot-profile",
    searchTerms: ["ntpo bot profile name rename avatar emoji purpose persona identity"],
  },
  {
    id: "channel-auto-placement",
    title: msg("Automatically choose a worker computer"),
    to: "/settings/ntpo-bot",
    targetId: "ntpo-bot",
    searchTerms: ["channel placement quota ssh host worker automatic"],
  },
  {
    id: "ntpo-bot-session-routing",
    title: msg("Answer with the bot session"),
    to: "/settings/ntpo-bot",
    targetId: "ntpo-bot",
    searchTerms: ["ntpo bot session reception routing"],
  },
  {
    id: "ntpo-bot-model",
    title: msg("ntpo bot model"),
    to: "/settings/ntpo-bot",
    targetId: "ntpo-bot",
    searchTerms: ["ntpo bot model provider llm assistant turns"],
  },
  {
    id: "slack-connection",
    title: msg("Slack connection"),
    to: "/settings/ntpo-bot",
    targetId: "slack-channel",
    environmentOnly: true,
    searchTerms: ["slack socket mode bot app token mention direct message dm channel thread reply"],
  },
  {
    id: "imessage-channel",
    title: msg("iMessage"),
    to: "/settings/ntpo-bot",
    searchTerms: ["ntpo bot imessage messages text sms phone mac link code"],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;
