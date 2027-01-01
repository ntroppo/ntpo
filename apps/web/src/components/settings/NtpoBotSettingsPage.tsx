import { localizeEnvironmentLabel } from "../BranchToolbar.logic";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentConnectionPhase } from "@ntpo/client-runtime/connection";
import { accessDenied } from "@ntpo/client-runtime/ntpoBot";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import type { BotProfile, EnvironmentId } from "@ntpo/contracts";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import * as Cause from "effect/Cause";
import { useState } from "react";

import { persistClientSettingsPatch, useClientSettings } from "../../hooks/useSettings";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { channelEnvironment } from "../../state/channels";
import { readEnvironment, useEnvironment } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { NtpoBotProfileDialog } from "../ntpoBot/NtpoBotProfileDialog";
import {
  readNtpoBotComputerReadable,
  useNtpoBotComputerReadable,
} from "../ntpoBot/useNtpoBotComputerReadable";
import { useNtpoBotEnabled } from "../ntpoBot/useNtpoBotSession";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { NtpoBotAlertSettings } from "./NtpoBotAlertSettings";
import { NtpoBotSettings } from "./NtpoBotSettings";
import { NtpoBotStatusSettings } from "./NtpoBotStatusSettings";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { SlackChannelSettings } from "./SlackChannelSettings";

function NtpoBotProfileSection() {
  const gt = useGT();
  const localizedSetting = useTranslatedSearchableSetting();
  const { environment } = useNtpoBotEnabled();
  const environmentId = environment?.environmentId ?? null;
  const presentation = useEnvironment(environmentId);
  const readable = useNtpoBotComputerReadable(environmentId);
  const supported =
    environment !== null &&
    presentation?.serverConfig?.environment.capabilities.ntpoBotProfileEdit === true;
  const profiles = useEnvironmentQuery(
    supported
      ? channelEnvironment.listBots({ environmentId: environment.environmentId, input: {} })
      : null,
  );

  const denied = accessDenied(profiles.failure);
  const refused = !readable || denied;

  const [seen, setSeen] = useState(() => ({
    environmentId,
    refused,
    hold: refused ? { held: profiles.successResult } : null,
  }));
  const sameComputer = seen.environmentId === environmentId;
  const hold = sameComputer ? seen.hold : null;
  const nextHold = refused
    ? (hold ?? { held: profiles.successResult })
    : hold !== null && profiles.successResult !== null && profiles.successResult !== hold.held
      ? null
      : hold;
  if (!sameComputer || seen.refused !== refused || nextHold !== hold) {
    setSeen({ environmentId, refused, hold: nextHold });
  }
  if (!supported) return null;
  const label =
    environment.label == null
      ? gt("this computer")
      : localizeEnvironmentLabel(environment.label, gt("this device"));
  const refusedLine = gt("ntpo on {device} did not accept this device", { device: label });
  const deniedLine = gt("ntpo on {device} did not let this device read the bot's profile", {
    device: label,
  });

  return (
    <SettingsSection id="ntpo-bot-profile" title={gt("Profile")}>
      {refused ? (
        <SettingsRow
          {...localizedSetting("ntpo-bot-profile")}
          title="ntpo bot"
          status={readable ? deniedLine : refusedLine}
        />
      ) : (
        <NtpoBotProfileRow
          key={environment.environmentId}
          environmentId={environment.environmentId}
          phase={presentation.connection.phase}
          instructionsEditable={
            presentation.serverConfig?.environment.capabilities.ntpoBotInstructions === true
          }
          holdBack={nextHold !== null}
          refusedLine={refusedLine}
          deniedLine={deniedLine}
        />
      )}
    </SettingsSection>
  );
}

function NtpoBotProfileRow({
  environmentId,
  phase,
  instructionsEditable,
  holdBack,
  refusedLine,
  deniedLine,
}: {
  readonly environmentId: EnvironmentId;
  readonly phase: EnvironmentConnectionPhase;
  readonly instructionsEditable: boolean;

  readonly holdBack: boolean;
  readonly refusedLine: string;
  readonly deniedLine: string;
}) {
  const gt = useGT();
  const localizedSetting = useTranslatedSearchableSetting();

  const profiles = useEnvironmentQuery(channelEnvironment.listBots({ environmentId, input: {} }));
  const mayEdit = useAtomValue(channelEnvironment.updateBot.permissionAtom(environmentId));
  const update = useAtomCommand(channelEnvironment.updateBot, { reportFailure: false });
  const [editing, setEditing] = useState<BotProfile | null>(null);
  const connected = phase === "connected";

  const starting = phase === "connecting";
  const offline = !connected && !starting;
  const canEdit = mayEdit && connected;
  const answer = holdBack ? null : profiles.data;
  const main = answer?.bots.find((bot) => bot.role === "main");
  return (
    <>
      <SettingsRow
        {...localizedSetting("ntpo-bot-profile")}
        title={main === undefined ? "ntpo bot" : [main.avatar, main.name].filter(Boolean).join(" ")}
        description={
          main !== undefined
            ? main.purpose || gt("No purpose yet.")
            : offline
              ? undefined
              : profiles.error
                ? gt("Could not load the bot's profile.")
                : answer === null && (starting || profiles.isPending || profiles.data !== null)
                  ? gt("Loading…")
                  : gt("The profile appears once ntpo bot has started.")
        }
        status={offline ? gt("Offline") : undefined}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={main === undefined || !canEdit}
            onClick={() => setEditing(main ?? null)}
          >
            {gt("Edit")}
          </Button>
        }
      />
      {editing !== null ? (
        <NtpoBotProfileDialog
          initial={editing}
          instructionsEditable={instructionsEditable}
          canSubmit={canEdit}
          unavailableReason={
            connected ? undefined : gt("{name}'s computer isn't connected.", { name: editing.name })
          }
          onClose={() => setEditing(null)}
          onSubmit={async (changes) => {
            if (!readNtpoBotComputerReadable(environmentId)) return refusedLine;
            const read = appAtomRegistry.get(
              channelEnvironment.listBots({ environmentId, input: {} }),
            );
            if (read._tag === "Failure" && accessDenied(Cause.squash(read.cause)))
              return deniedLine;
            if (readEnvironment(environmentId)?.connection.phase !== "connected") {
              return gt("{name}'s computer isn't connected.", { name: editing.name });
            }
            const result = await update({
              environmentId,
              input: { botId: editing.botId, ...changes },
            });
            if (result._tag === "Success") return null;
            const failure = squashAtomCommandFailure(result);
            return failure instanceof Error ? failure.message : gt("Could not save the profile.");
          }}
        />
      ) : null}
    </>
  );
}

export function NtpoBotSettingsPanel() {
  const gt = useGT();
  const besideChat = useClientSettings((settings) => settings.ntpoBotTaskThreadsBesideChat);
  return (
    <SettingsPageContainer>
      <NtpoBotStatusSettings />
      <NtpoBotProfileSection />
      <NtpoBotSettings />
      <NtpoBotAlertSettings />
      <SettingsSection title={gt("Task threads")}>
        <SettingsRow
          title={gt("Open task threads beside the main chat")}
          description={gt(
            "Show task conversations beside the main chat when there is enough space.",
          )}
          control={
            <Switch
              aria-label={gt("Open task threads beside the main chat")}
              checked={besideChat}
              onCheckedChange={(checked) =>
                void persistClientSettingsPatch({ ntpoBotTaskThreadsBesideChat: Boolean(checked) })
              }
            />
          }
        />
      </SettingsSection>
      {isNtpoFeatureEnabled("botChannels") ? <NtpoBotChannelSettings /> : null}
    </SettingsPageContainer>
  );
}

function NtpoBotChannelSettings() {
  const localizedSetting = useTranslatedSearchableSetting();
  const gt = useGT();
  const suggestionsHidden = useClientSettings((settings) => settings.ntpoBotSuggestedHidden);
  return (
    <>
      <SettingsSection id="ntpo-bot-suggestions" title={gt("Home")}>
        <SettingsRow
          {...localizedSetting("ntpo-bot-suggestions")}
          title={gt("Suggestions on the bot's home")}
          description={gt(
            "Offer things ntpo can set up for the bot, such as reaching it from Slack. Applies to this device.",
          )}
          control={
            <Switch
              aria-label={gt("Suggestions on the bot's home")}
              checked={!suggestionsHidden}
              onCheckedChange={(checked) =>
                void persistClientSettingsPatch({ ntpoBotSuggestedHidden: !checked })
              }
            />
          }
        />
      </SettingsSection>
      <SlackChannelSettings />
      <SettingsSection id="imessage" title="iMessage">
        <SettingsRow
          {...localizedSetting("imessage-channel")}
          title={gt("Set up in Terminal")}
          description={
            <>
              {gt(
                "On the Mac that runs ntpo bot, give ntpo Full Disk Access. Run this command, then restart ntpo.",
              )}{" "}
              <code className="rounded bg-muted px-1 py-px text-2xs whitespace-nowrap">
                ntpo imessage enable --allow &lt;phone or email&gt;
              </code>{" "}
              {gt("From that phone, send a text message with the code returned by this command.")}{" "}
              <code className="rounded bg-muted px-1 py-px text-2xs whitespace-nowrap">
                ntpo imessage link-code
              </code>
            </>
          }
        />
      </SettingsSection>
    </>
  );
}
