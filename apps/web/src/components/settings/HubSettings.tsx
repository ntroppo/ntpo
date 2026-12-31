import { msg, useGT, useMessages } from "gt-react";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  type EnvironmentId,
  HubCloudHolder,
  type HubSettings as HubSettingsValue,
} from "@ntpo/contracts";
import { useContext, useState } from "react";

import { useEnvironmentSettings } from "~/hooks/useSettings";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";

const CLOUD_HOLDER_LABEL: Record<HubSettingsValue["cloudHolder"], string> = {
  hub: msg("On this hub"),
  auto: msg("Wherever signed in"),
};

export function HubSettings() {
  const gt = useGT();
  const setting = useTranslatedSearchableSetting();
  const { environment } = useSettingsScope();
  const connected =
    environment?.connection.phase === "connected" && environment.serverConfig !== null;
  return (
    <SettingsPageContainer>
      {connected && environment ? (
        <HubControls
          key={environment.environmentId}
          environmentId={environment.environmentId}
          label={environment.label}
        />
      ) : (
        <SettingsSection id="hub" title={gt("Hub")}>
          <SettingsRow
            {...setting("hub-enabled")}
            description={gt(
              "Connect an environment to choose whether it runs your fleet as the hub.",
            )}
          />
        </SettingsSection>
      )}
    </SettingsPageContainer>
  );
}

function useHubSettings(environmentId: EnvironmentId) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const settings = useEnvironmentSettings(environmentId, (value) => value.hub);
  const canConfigure = useAtomValue(serverEnvironment.updateSettings.permissionAtom(environmentId));
  const update = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (hub: Partial<HubSettingsValue>) => {
    if (!registry.get(serverEnvironment.updateSettings.permissionAtom(environmentId))) return null;
    setSaving(true);
    setError(null);
    const result = await update({ environmentId, input: { patch: { hub } } });
    setSaving(false);
    if (result._tag === "Failure") {
      setError(gt("Could not save the setting. Try again."));
      return null;
    }
    return result.value;
  };
  return {
    settings,
    canConfigure,
    saving,
    error,
    save,
  };
}

function HubControls({
  environmentId,
  label,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const setting = useTranslatedSearchableSetting();
  const hub = useHubSettings(environmentId);

  return (
    <>
      <SettingsSection id="hub" title={gt("Hub")}>
        <SettingsRow
          {...setting("hub-enabled")}
          serverScoped
          settingKeys={["hub"]}
          description={gt("{machine} runs your fleet and holds cloud runs.", { machine: label })}
          status={
            hub.error ? (
              <span role="alert" className="text-destructive">
                {hub.error}
              </span>
            ) : undefined
          }
          control={
            <Switch
              aria-label={setting("hub-enabled").title}
              checked={hub.settings.enabled}
              disabled={hub.saving || !hub.canConfigure}
              onCheckedChange={(enabled) => void hub.save({ enabled })}
            />
          }
        />
        <SettingsRow
          {...setting("hub-cloud-holder")}
          serverScoped
          settingKeys={["hub"]}
          description={gt("Where Claude Cloud and Cursor Cloud runs start by default.")}
          control={
            <Select
              value={hub.settings.cloudHolder}
              disabled={hub.saving || !hub.canConfigure || !hub.settings.enabled}
              onValueChange={(value) => {
                if (value === "hub" || value === "auto") void hub.save({ cloudHolder: value });
              }}
            >
              <SelectTrigger variant="soft" aria-label={setting("hub-cloud-holder").title}>
                <SelectValue>
                  {(value: HubSettingsValue["cloudHolder"]) => m(CLOUD_HOLDER_LABEL[value])}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {HubCloudHolder.literals.map((value) => (
                  <SelectItem key={value} value={value}>
                    {m(CLOUD_HOLDER_LABEL[value])}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>
    </>
  );
}
