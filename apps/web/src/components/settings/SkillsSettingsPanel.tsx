import { AgentOwnSkills } from "./AgentOwnSkills";
import { GlobalSkillsSettings } from "./GlobalSkillsSettings";
import { SettingsPageContainer } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";

export function SkillsSettingsPanel() {
  const { environment } = useSettingsScope();
  return (
    <SettingsPageContainer>
      <GlobalSkillsSettings />
      {environment ? (
        <AgentOwnSkills key={environment.environmentId} environmentId={environment.environmentId} />
      ) : null}
    </SettingsPageContainer>
  );
}
