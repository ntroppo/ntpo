import { useAtomValue } from "@effect/atom-react";
import { botManageFailure } from "@ntpo/client-runtime/ntpoBot";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import type { BotProfile } from "@ntpo/contracts";
import { createModelSelection } from "@ntpo/shared/model";
import { Atom } from "effect/reactivity";

import { channelEnvironment } from "~/state/channels";
import { useAtomCommand } from "~/state/use-atom-command";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { toastManager } from "../ui/toast";
import { useNtpoBotMemberModelEditable } from "./NtpoBotEditBotDialog";
import { useNtpoBotMainName } from "./ntpoBotMemberContext";
import { useNtpoBotChatPopupOpen } from "./ntpoBotLayout";
import { useNtpoBotModel } from "./useNtpoBotModel";

const NO_PERMISSION = Atom.make(false);

/** The model a member's next turn uses, switchable from its header where the server takes it. */
export function NtpoBotMemberModelPicker({ member }: { readonly member: BotProfile }) {
  const { selection, entries, options } = useNtpoBotModel(member.environmentId);
  const mainName = useNtpoBotMainName();
  const editable = useNtpoBotMemberModelEditable(member);
  const canEdit = useAtomValue(
    editable ? channelEnvironment.updateBot.permissionAtom(member.environmentId) : NO_PERMISSION,
  );
  const update = useAtomCommand(channelEnvironment.updateBot, { reportFailure: false });
  const [open, setOpen] = useNtpoBotChatPopupOpen();
  const shown = member.defaultModelSelection ?? selection;
  const modelName =
    entries
      .find((entry) => entry.instanceId === shown.instanceId)
      ?.models.find((entry) => entry.slug === shown.model)?.name ?? shown.model;
  return (
    <ProviderModelPicker
      environmentId={member.environmentId}
      activeInstanceId={shown.instanceId}
      model={shown.model}
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={options}
      popupAlign="end"
      open={open}
      onOpenChange={setOpen}
      triggerAriaLabel={`${member.name} model: ${modelName}${
        member.defaultModelSelection === null ? ` (same as ${mainName})` : ""
      }`}
      disabled={!canEdit}
      onInstanceModelChange={(instanceId, model) => {
        void update({
          environmentId: member.environmentId,
          input: {
            botId: member.botId,
            defaultModelSelection: createModelSelection(instanceId, model),
          },
        }).then((result) => {
          if (result._tag === "Failure")
            toastManager.add({
              type: "error",
              title: `Couldn't change ${member.name}'s model`,
              description: botManageFailure(squashAtomCommandFailure(result)),
            });
        });
      }}
    />
  );
}
