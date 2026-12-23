import { botPictureKey } from "./BotPicture";
import { botManageFailure, replaceCreatedBot } from "@ntpo/client-runtime/ntpoBot";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import type { BotProfile } from "@ntpo/contracts";
import { modelSelectionsEqual } from "@ntpo/shared/model";
import { useState, type ComponentProps } from "react";

import { channelEnvironment } from "~/state/channels";
import { useEnvironment } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";
import { NtpoBotToolsField } from "./NtpoBotToolsField";
import { NtpoBotModelField } from "./NtpoBotModelField";
import { NtpoBotProfileDialog } from "./NtpoBotProfileDialog";
import { useNtpoBotMainName } from "./ntpoBotMemberContext";

/** Edits a bot's profile, and a member's model where its server takes one. */
export function NtpoBotEditBotDialog({
  bot,
  canSubmit,
  onClose,
  draftName,
  finalFocus,
}: {
  readonly bot: BotProfile;
  readonly canSubmit: boolean;
  readonly onClose: () => void;
} & Pick<ComponentProps<typeof NtpoBotProfileDialog>, "draftName" | "finalFocus">) {
  const update = useAtomCommand(channelEnvironment.updateBot, { reportFailure: false });
  const mainName = useNtpoBotMainName();
  const presentation = useEnvironment(bot.environmentId);
  const modelEditable = useNtpoBotMemberModelEditable(bot);
  const colorEditable = useNtpoBotMemberColorEditable(bot);
  const [tools, setTools] = useState(bot.tools);
  const toolsEditable = presentation?.serverConfig?.environment.capabilities.ntpoBotTools === true;
  const toolsChanged = toolsEditable && JSON.stringify(tools) !== JSON.stringify(bot.tools);
  const [model, setModel] = useState(bot.defaultModelSelection);
  const modelChanged = modelEditable && !sameModel(model, bot.defaultModelSelection);
  return (
    <NtpoBotProfileDialog
      initial={bot}
      photoKey={botPictureKey(bot.environmentId, bot.sessionThreadId)}
      draftName={draftName}
      finalFocus={finalFocus}
      canSubmit={canSubmit}
      extraChanged={modelChanged || toolsChanged}
      colorEditable={colorEditable}
      instructionsEditable={
        presentation?.serverConfig?.environment.capabilities.ntpoBotInstructions === true
      }
      onClose={onClose}
      onSubmit={async (changes) => {
        const result = await update({
          environmentId: bot.environmentId,
          input: {
            botId: bot.botId,
            ...changes,
            ...(toolsChanged && tools !== undefined ? { tools } : {}),
            ...(modelChanged ? { defaultModelSelection: model } : {}),
          },
        });
        if (result._tag === "Failure") return botManageFailure(squashAtomCommandFailure(result));
        replaceCreatedBot(bot.environmentId, result.value.bot);
        return null;
      }}
    >
      {toolsEditable ? (
        <NtpoBotToolsField
          importedNames={bot.importedToolNames}
          value={tools ?? { mcpServers: "all", skills: "all" }}
          onChange={setTools}
        />
      ) : null}
      {modelEditable ? (
        <NtpoBotModelField
          environmentId={bot.environmentId}
          model={model}
          onChange={setModel}
          mainName={mainName}
          label={`${bot.name} model`}
        />
      ) : null}
    </NtpoBotProfileDialog>
  );
}

/** A member's model can change only on a server that reads it; the main bot's is a setting. */
export function useNtpoBotMemberModelEditable(bot: BotProfile): boolean {
  const presentation = useEnvironment(bot.environmentId);
  return (
    bot.role === "member" &&
    presentation?.serverConfig?.environment.capabilities.ntpoBotMemberModelEdit === true
  );
}

/** A member's color goes only to a server that stores one; older servers drop the key. */
function useNtpoBotMemberColorEditable(bot: {
  readonly role: BotProfile["role"];
  readonly environmentId: BotProfile["environmentId"];
}): boolean {
  const presentation = useEnvironment(bot.environmentId);
  return (
    bot.role === "member" &&
    presentation?.serverConfig?.environment.capabilities.ntpoBotProfileColor === true
  );
}

function sameModel(
  left: BotProfile["defaultModelSelection"],
  right: BotProfile["defaultModelSelection"],
): boolean {
  return left === null || right === null ? left === right : modelSelectionsEqual(left, right);
}
