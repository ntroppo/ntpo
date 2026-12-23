import {
  NtpoGlobalSkillSettingsFields,
  NtpoGlobalSkillSettingsPatchFields,
} from "./globalSkills.ts";
import { NtpoMcpServerSettingsFields, NtpoMcpServerSettingsPatchFields } from "./mcpServers.ts";
import {
  OfferedSourceControlProviderSettingsFields,
  OfferedSourceControlProviderSettingsPatchFields,
} from "./offeredSourceControlProviders.ts";
import { PenServerSettingsFields, PenServerSettingsPatchFields } from "./penSettings.ts";

export const NtpoSettingsFields = {
  ...NtpoMcpServerSettingsFields,
  ...NtpoGlobalSkillSettingsFields,
  ...OfferedSourceControlProviderSettingsFields,
  ...PenServerSettingsFields,
};
export const NtpoSettingsPatchFields = {
  ...NtpoMcpServerSettingsPatchFields,
  ...NtpoGlobalSkillSettingsPatchFields,
  ...OfferedSourceControlProviderSettingsPatchFields,
  ...PenServerSettingsPatchFields,
};
