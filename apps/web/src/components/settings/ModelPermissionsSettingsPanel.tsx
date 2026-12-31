import { useGT } from "gt-react";
import { AgentAuthoritySetting } from "./AgentAuthoritySetting";
import { AgentMemoryLimitSetting } from "./AgentMemoryLimitSetting";
import { ProjectDefaultsSettings } from "./ProjectDefaultsSettings";
import { ProviderUpdateChecksSetting } from "./ProviderUpdateChecksSetting";
import { ResearchReviewSettings } from "./ResearchReviewSettings";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";

export function ModelPermissionsSettingsPanel() {
  const gt = useGT();
  return (
    <SettingsPageContainer>
      <ProjectDefaultsSettings category="general" />
      <AgentAuthoritySetting />
      <ResearchReviewSettings />
      <SettingsSection title={gt("Agent maintenance")}>
        <ProviderUpdateChecksSetting />
        <AgentMemoryLimitSetting />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
