import { useGT } from "gt-react";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

export function SnoozeSettingsSections() {
  const setting = useTranslatedSearchableSetting();
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsSection id="usage-limits" title={gt("Usage limits")}>
      <SettingsRow
        serverScoped
        {...setting("auto-resume-limited-threads")}
        description={gt(
          "Automatically resume threads when their usage limits reset. You can cancel auto-resume in each thread.",
        )}
        settingKeys={["autoResumeLimitedThreads"]}
        control={
          <ScopedSwitch
            settingKeys={["autoResumeLimitedThreads"]}
            checked={settings.autoResumeLimitedThreads}
            onCheckedChange={(checked) =>
              updateSettings({ autoResumeLimitedThreads: Boolean(checked) })
            }
            aria-label={gt("Resume after usage limits")}
          />
        }
      />
    </SettingsSection>
  );
}
