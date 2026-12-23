import type { EnvironmentId } from "@ntpo/contracts";
import { createModelSelection } from "@ntpo/shared/model";

import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { toastManager } from "../ui/toast";
import { useNtpoBotMainName, useNtpoBotName } from "./ntpoBotMemberContext";
import { useNtpoBotChatPopupOpen } from "./ntpoBotLayout";
import { useNtpoBotHomeSettings } from "./useNtpoBotHome";
import { useNtpoBotModel } from "./useNtpoBotModel";

/** ntpo bot's model, switchable from its header. Hidden until the bot's home computer is connected. */
export function NtpoBotModelPicker() {
  const { resolution } = useNtpoBotHomeSettings();
  if (resolution.state !== "claimed" || !resolution.homeConnected) return null;
  return (
    <NtpoBotHomeModelPicker
      key={resolution.claim.environmentId}
      environmentId={resolution.claim.environmentId}
    />
  );
}

function NtpoBotHomeModelPicker({ environmentId }: { environmentId: EnvironmentId }) {
  const { activeEntry, selection, separate, entries, options, allowed, save } =
    useNtpoBotModel(environmentId);
  const botName = useNtpoBotName();
  const mainName = useNtpoBotMainName();
  const [open, setOpen] = useNtpoBotChatPopupOpen();
  const modelName =
    activeEntry?.models.find((model) => model.slug === selection.model)?.name ?? selection.model;
  return (
    <ProviderModelPicker
      environmentId={environmentId}
      activeInstanceId={selection.instanceId}
      model={selection.model}
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={options}
      popupAlign="end"
      open={open}
      onOpenChange={setOpen}
      triggerAriaLabel={`${botName} model: ${modelName}${separate ? "" : " (automatic)"}`}
      disabled={!allowed}
      onInstanceModelChange={(instanceId, model) => {
        void save({ ntpoBotModelSelection: createModelSelection(instanceId, model) }).then(
          (saved) => {
            if (!saved)
              toastManager.add({ type: "error", title: `Couldn't change ${mainName}'s model` });
          },
        );
      }}
    />
  );
}
