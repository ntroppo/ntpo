import {
  keepAwakeMode,
  type ExecutionEnvironmentCapabilities,
  type KeepAwakeMode,
} from "@ntpo/contracts";
import { useGT } from "gt-react";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { ScopedSwitch } from "./ScopedSwitch";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsRow } from "./settingsLayout";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

const MODE_PATCH = {
  off: { keepAwakeWhileAgentsWork: false, keepAwakeAlways: false },
  working: { keepAwakeWhileAgentsWork: true, keepAwakeAlways: false },
  always: { keepAwakeWhileAgentsWork: true, keepAwakeAlways: true },
} as const satisfies Record<KeepAwakeMode, object>;

const isMode = (value: string | undefined): value is KeepAwakeMode =>
  value !== undefined && value in MODE_PATCH;

export function KeepAwakeSetting() {
  const gt = useGT();
  const searchable = useTranslatedSearchableSetting();
  const setting = searchable("keep-awake-while-agents-work");
  const displaySetting = searchable("keep-display-awake");
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["keepAwakeWhileAgentsWork", "keepAwakeAlways"]);
  const { connectedEnvironments } = useSettingsScope();
  const everyServer = (capability: keyof ExecutionEnvironmentCapabilities) =>
    connectedEnvironments.length > 0 &&
    connectedEnvironments.every(
      (environment) => environment.serverConfig?.environment.capabilities[capability] === true,
    );
  const supported = everyServer("keepAwakeWhileAgentsWork");
  const supportsModes = supported && everyServer("keepAwakeModes");
  const mode = keepAwakeMode(settings);
  return (
    <>
      <SettingsRow
        {...setting}
        serverScoped
        settingKeys={["keepAwakeWhileAgentsWork", "keepAwakeAlways"]}
        description={gt(
          "“Always” keeps it awake for as long as ntpo is running. Closing a laptop lid can still put it to sleep.",
        )}
        status={
          supportsModes
            ? undefined
            : supported
              ? gt("Update ntpo on the selected servers to use “Always”.")
              : gt("All selected connected servers must support this setting.")
        }
        control={
          <ToggleGroup
            aria-label={setting.title}
            variant="segmented"
            disabled={!supported}
            value={mixed ? [] : [mode]}
            onValueChange={([next]) => {
              if (!isMode(next)) return;
              const { keepAwakeWhileAgentsWork } = MODE_PATCH[next];
              updateSettings(supportsModes ? MODE_PATCH[next] : { keepAwakeWhileAgentsWork });
            }}
          >
            <Toggle value="off">{gt("Off", { $context: "Let the computer sleep" })}</Toggle>
            <Toggle value="working">{gt("While working")}</Toggle>
            <Toggle value="always" disabled={!supportsModes}>
              {gt("Always")}
            </Toggle>
          </ToggleGroup>
        }
      />
      <SettingsRow
        {...displaySetting}
        serverScoped
        settingKeys={["keepDisplayAwake"]}
        description={gt("The screen stays on while the computer is kept awake.")}
        control={
          <ScopedSwitch
            settingKeys={["keepDisplayAwake"]}
            checked={settings.keepDisplayAwake}
            disabled={!supportsModes || (!mixed && mode === "off")}
            onCheckedChange={(checked) => updateSettings({ keepDisplayAwake: Boolean(checked) })}
            aria-label={displaySetting.title}
          />
        }
      />
    </>
  );
}
