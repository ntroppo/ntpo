import { msg, useGT, useMessages } from "gt-react";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { DEFAULT_SERVER_SETTINGS } from "@ntpo/contracts";
import { AgentToolListing } from "@ntpo/contracts/agentSurface/listing";

import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { AgentWorkspaceTerminalSettings } from "./AgentWorkspaceTerminalSettings";

import {
  useScopedSettings,
  useScopedSettingsMixed,
  useScopedSettingsWriteAllowed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

const TOOL_LISTING_LABELS: Readonly<Record<AgentToolListing, string>> = {
  core: msg("Look up when needed"),
  full: msg("Show all from the start"),
  core_eval: msg("Look up and run several at once (trial)"),
};

export function AgentToolsSettings() {
  const gt = useGT();
  return (
    <SettingsSection
      id="agent-tools"
      title={gt("ntpo tools for agents")}
      description={gt("With all of these off, agents still do their work in their own folder.")}
    >
      <AgentWorkspaceTerminalSettings />
      <AgentThemeWritesSetting />
      <AgentToolListingSetting />
    </SettingsSection>
  );
}

function AgentThemeWritesSetting() {
  const gt = useGT();
  const { scope } = useSettingsScope();
  const settings = useScopedSettings();
  const update = useUpdateScopedSettings();
  const allowed = useScopedSettingsWriteAllowed();
  const projectScope = scope.kind === "project" || scope.kind === "checkout";
  return (
    <SettingsRow
      title={gt("Change the app's colors")}
      serverScoped
      settingKeys={["enableAgentThemeWrites"]}
      description={gt("Say “make the app darker” and an agent changes the theme.")}
      control={
        <ScopedSwitch
          settingKeys={["enableAgentThemeWrites"]}
          aria-label={gt("Change the app's colors")}
          checked={settings.enableAgentThemeWrites}
          disabled={!allowed || projectScope}
          onCheckedChange={(checked) => update({ enableAgentThemeWrites: Boolean(checked) })}
        />
      }
    />
  );
}

export function AgentToolListingSetting() {
  const gt = useGT();
  const localizedSetting = useTranslatedSearchableSetting();
  const settings = useScopedSettings();
  const m = useMessages();
  const mixed = useScopedSettingsMixed(["agentToolListing"]);
  const updateSettings = useUpdateScopedSettings();

  const shippedDefault = DEFAULT_SERVER_SETTINGS.agentToolListing;

  return (
    <SettingsRow
      serverScoped
      settingKeys={["agentToolListing"]}
      {...localizedSetting("agent-tool-listing")}
      description={gt("Showing every tool from the start uses more tokens when a thread begins.")}
      resetAction={
        mixed || settings.agentToolListing !== shippedDefault ? (
          <SettingResetButton
            label={gt("Tool list")}
            onClick={() => updateSettings({ agentToolListing: shippedDefault })}
          />
        ) : null
      }
      control={
        <Select
          value={mixed ? null : settings.agentToolListing}
          onValueChange={(value) => {
            const next = AgentToolListing.literals.find((literal) => literal === value);
            if (next !== undefined) updateSettings({ agentToolListing: next });
          }}
        >
          <SelectTrigger variant="soft" aria-label={gt("Tool list")}>
            <SelectValue>
              {mixed ? gt("Mixed") : m(TOOL_LISTING_LABELS[settings.agentToolListing])}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {AgentToolListing.literals.map((listing) => (
              <SelectItem hideIndicator key={listing} value={listing}>
                <span className="flex w-full items-center justify-between gap-5">
                  <span>{m(TOOL_LISTING_LABELS[listing])}</span>
                  {listing === shippedDefault ? (
                    <span className="text-xs text-muted-foreground">{gt("Default")}</span>
                  ) : null}
                </span>
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
