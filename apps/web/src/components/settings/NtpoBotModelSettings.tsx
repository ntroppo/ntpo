import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { useGT } from "gt-react";
import type { EnvironmentId } from "@ntpo/contracts";
import { createModelSelection, pickModelSelection } from "@ntpo/shared/model";

import { selectsPlanAgent } from "../../modelSelection";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { useNtpoBotHomeSettings } from "../ntpoBot/useNtpoBotHome";
import { useNtpoBotModel } from "../ntpoBot/useNtpoBotModel";
import { Switch } from "../ui/switch";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME, SettingsRow } from "./settingsLayout";

export function NtpoBotModelSettings() {
  const { resolution } = useNtpoBotHomeSettings();
  if (resolution.state !== "claimed" || !resolution.homeConnected) return null;
  return <NtpoBotModelRow environmentId={resolution.claim.environmentId} />;
}

function NtpoBotModelRow({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const localizedSetting = useTranslatedSearchableSetting();
  const {
    activeEntry,
    automaticLabel,
    initialSelection,
    selection,
    separate,
    settings,
    entries,
    options,
    allowed,
    message,
    save,
  } = useNtpoBotModel(environmentId);
  return (
    <>
      <SettingsRow
        {...localizedSetting("ntpo-bot-model")}
        description={gt(
          "The model ntpo bot uses when it looks into something itself. Automatic follows the default model for new threads.",
        )}
        control={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {!separate ? (
              <span className="text-sm text-muted-foreground">{automaticLabel}</span>
            ) : null}
            {separate ? (
              <>
                <ProviderModelPicker
                  environmentId={environmentId}
                  activeInstanceId={selection.instanceId}
                  model={selection.model}
                  lockedProvider={null}
                  instanceEntries={entries}
                  modelOptionsByInstance={options}
                  triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                  triggerAriaLabel={gt("ntpo bot model")}
                  disabled={!allowed}
                  onInstanceModelChange={(instanceId, model) =>
                    save({
                      ntpoBotModelSelection: pickModelSelection(
                        settings.ntpoBotModelSelection,
                        instanceId,
                        model,
                        selection,
                      ),
                    })
                  }
                />
                {activeEntry ? (
                  <TraitsPicker
                    provider={activeEntry.driverKind}
                    models={activeEntry.models}
                    model={selection.model}
                    modelOptions={selection.options ?? []}
                    allowPromptInjectedEffort={false}
                    planModeEnabled={
                      settings.planModeEnabled || selectsPlanAgent(selection.options)
                    }
                    triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                    disabled={!allowed}
                    onModelOptionsChange={(modelOptions) =>
                      save({
                        ntpoBotModelSelection: createModelSelection(
                          selection.instanceId,
                          selection.model,
                          modelOptions,
                        ),
                      })
                    }
                  />
                ) : null}
              </>
            ) : null}
            <Switch
              aria-label={gt("Choose a model for ntpo bot")}
              checked={separate}
              disabled={!allowed || (!separate && initialSelection === null)}
              onCheckedChange={(checked) =>
                save({
                  ntpoBotModelSelection: !checked ? null : initialSelection,
                })
              }
            />
          </div>
        }
        status={message ? <span role="alert">{message}</span> : undefined}
      />
      <SettingsRow
        {...localizedSetting("ntpo-bot-session-routing")}
        description={gt(
          "Use the bot session to understand and answer messages. Turn off to use reception first.",
        )}
        control={
          <Switch
            aria-label={gt("Answer with the bot session")}
            checked={settings.ntpoBotSessionRouting === "session"}
            disabled={!allowed}
            onCheckedChange={(checked) =>
              save({ ntpoBotSessionRouting: checked ? "session" : "reception" })
            }
          />
        }
      />
      <SettingsRow
        {...localizedSetting("channel-auto-placement")}
        description={gt(
          "Let channel workers use connected SSH computers with the same repository and requested model, based on quota and active work. Worker instructions, notes and named skills go to the selected computer. Off keeps unnamed work here.",
        )}
        control={
          <Switch
            aria-label={gt("Automatically choose a worker computer")}
            checked={settings.channelAutoPlacement}
            disabled={!allowed}
            onCheckedChange={(checked) => save({ channelAutoPlacement: checked })}
          />
        }
      />
    </>
  );
}
