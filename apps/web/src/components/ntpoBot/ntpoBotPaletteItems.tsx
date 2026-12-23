import { useAtomValue } from "@effect/atom-react";
import { ntpoBotMemberPicture } from "@ntpo/client-runtime/ntpoBot";
import { AuthSettingsWriteScope, type BotProfile } from "@ntpo/contracts";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import type { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";

import { BotIcon } from "~/components/solar";
import { dispatchMenuAction } from "~/shortcuts/dispatcher";
import { channelEnvironment } from "~/state/channels";
import { useServerConfigs } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../CommandPalette.logic";
import { useNtpoBotEnabled } from "./useNtpoBotSession";

type BotNavigate = ReturnType<typeof useNavigate>;
const NO_PERMISSION = Atom.make(false);

export function useNtpoBotPaletteBots(): ReadonlyArray<BotProfile> {
  const { environment } = useNtpoBotEnabled();
  const environmentId = environment?.environmentId ?? null;
  const configs = useServerConfigs();
  const supported =
    isNtpoFeatureEnabled("inAppBot") &&
    environmentId !== null &&
    configs.get(environmentId)?.environment.capabilities.ntpoBotProfiles === true;
  const profiles = useEnvironmentQuery(
    supported ? channelEnvironment.listBots({ environmentId, input: {} }) : null,
  );
  return (profiles.data?.bots ?? []).filter((bot) => bot.state !== "deleted");
}

export function useNtpoBotPaletteNewBotSource() {
  const { environment } = useNtpoBotEnabled();
  const environmentId = environment?.environmentId ?? null;
  const configs = useServerConfigs();
  const capabilities =
    environmentId === null ? undefined : configs.get(environmentId)?.environment.capabilities;
  const supported =
    isNtpoFeatureEnabled("inAppBot") &&
    environmentId !== null &&
    capabilities?.ntpoBotMembers === true;
  const mayConfigure = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const canCreate = useAtomValue(
    supported ? channelEnvironment.createBot.permissionAtom(environmentId) : NO_PERMISSION,
  );
  const profiles = useEnvironmentQuery(
    supported && canCreate
      ? channelEnvironment.listBots({ environmentId, input: { includeDeleted: true } })
      : null,
  );
  const send = useAtomCommand(channelEnvironment.createBot, { reportFailure: false });
  const listed = profiles.data?.bots;
  return !supported || listed === undefined
    ? null
    : {
        environmentId,
        listed,
        send,
        supportsLocation: capabilities.ntpoBotProject === true,
        supportsTemplates: mayConfigure && capabilities.ntpoBotTemplates === true,
      };
}

export function ntpoBotPaletteItems(
  bots: ReadonlyArray<BotProfile>,
  navigate: BotNavigate,
): {
  readonly actions: CommandPaletteActionItem[];
  readonly search: CommandPaletteActionItem[];
} {
  const main = bots.find((bot) => bot.role === "main");
  const actions: CommandPaletteActionItem[] = [
    {
      kind: "action",
      value: "action:ntpo-bot",
      searchTerms: ["ntpo bot", "bot", "assistant", "helper", ...(main ? [main.name] : [])],
      title: `Open ${main?.name ?? "ntpo bot"}`,
      icon: <BotIcon className={ITEM_ICON_CLASS} />,
      run: () => navigate({ to: "/bot" }),
    },
  ];
  actions.push({
    kind: "action",
    value: "action:ntpo-bot-next-ask",
    searchTerms: ["needs you", "waiting", "question", "approval"],
    title: "Open next bot ask",
    icon: <BotIcon className={ITEM_ICON_CLASS} />,
    shortcutCommand: "ntpoBot.nextAsk",
    run: async () => dispatchMenuAction("ntpoBot.nextAsk"),
  });
  const search: CommandPaletteActionItem[] = [];
  for (const bot of bots) {
    if (bot.role !== "member") continue;
    search.push({
      kind: "action",
      value: `action:ntpo-bot:${bot.botId}`,
      searchTerms: [bot.name, "bot", ...(bot.purpose ? [bot.purpose] : [])],
      title: `Open ${bot.name}`,
      icon: (
        <span
          aria-hidden
          className={`${ITEM_ICON_CLASS} flex items-center justify-center rounded-full border border-border text-3xs leading-none`}
        >
          {ntpoBotMemberPicture(bot)}
        </span>
      ),
      run: () => navigate({ to: "/bot", search: { bot: bot.botId } }),
    });
  }
  return { actions, search };
}
