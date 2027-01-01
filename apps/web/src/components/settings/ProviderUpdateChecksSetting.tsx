import { useGT } from "gt-react";
import { DEFAULT_UNIFIED_SETTINGS } from "@ntpo/contracts/settings";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
export function ProviderUpdateChecksSetting() {
  const setting = useTranslatedSearchableSetting();
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      serverScoped
      settingKeys={["enableProviderUpdateChecks"]}
      {...setting("provider-update-checks")}
      description={gt(
        "Shows an Update button in Settings → Providers when a newer version is out.",
      )}
      resetAction={
        settings.enableProviderUpdateChecks !==
        DEFAULT_UNIFIED_SETTINGS.enableProviderUpdateChecks ? (
          <SettingResetButton
            label={gt("provider update checks")}
            onClick={() =>
              updateSettings({
                enableProviderUpdateChecks: DEFAULT_UNIFIED_SETTINGS.enableProviderUpdateChecks,
              })
            }
          />
        ) : null
      }
      control={
        <ScopedSwitch
          settingKeys={["enableProviderUpdateChecks"]}
          checked={settings.enableProviderUpdateChecks}
          onCheckedChange={(checked) =>
            updateSettings({ enableProviderUpdateChecks: Boolean(checked) })
          }
          aria-label={gt("Check provider versions")}
        />
      }
    />
  );
}
