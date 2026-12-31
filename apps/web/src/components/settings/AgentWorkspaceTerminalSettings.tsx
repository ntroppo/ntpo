import { msg, useGT, useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { DEFAULT_SERVER_SETTINGS } from "@ntpo/contracts";
import { Atom } from "effect/reactivity";

import { serverEnvironment } from "../../state/server";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

const WORKSPACE_CHOICES = [
  { value: "off", label: msg("Off") },
  { value: "read", label: msg("Read") },
  { value: "read_write", label: msg("Read and write") },
] as const;
const TERMINAL_CHOICES = [
  { value: "off", label: msg("Off") },
  { value: "read", label: msg("Read") },
  { value: "operate", label: msg("Run commands") },
] as const;

export function AgentWorkspaceTerminalSettings() {
  return (
    <>
      <AccessSetting setting="agentWorkspaceAccess" choices={WORKSPACE_CHOICES} />
      <AccessSetting setting="agentTerminalAccess" choices={TERMINAL_CHOICES} />
    </>
  );
}

function AccessSetting({
  setting,
  choices,
}: {
  readonly setting: "agentWorkspaceAccess" | "agentTerminalAccess";
  readonly choices: readonly {
    readonly value: "off" | "read" | "read_write" | "operate";
    readonly label: string;
  }[];
}) {
  const gt = useGT();
  const m = useMessages();
  const localizedSetting = useTranslatedSearchableSetting();
  const { connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const mixed = useScopedSettingsMixed([setting]);
  const update = useUpdateScopedSettings();
  const allowed = useAtomValue(
    Atom.make(
      (get) =>
        connectedEnvironments.length > 0 &&
        connectedEnvironments.every(({ environmentId }) =>
          get(
            serverEnvironment.updateSettings.permissionAtom(environmentId, {
              patch: { [setting]: "off" },
            }),
          ),
        ),
    ),
  );
  const workspace = setting === "agentWorkspaceAccess";
  const row = localizedSetting(workspace ? "agent-workspace-access" : "agent-terminal-access");
  const value = settings[setting];
  const selected = choices.find((choice) => choice.value === value);
  return (
    <SettingsRow
      {...row}
      serverScoped
      settingKeys={[setting]}
      description={
        workspace
          ? gt("Reads or changes files in the working folder of another thread or project.")
          : gt("With “Run commands”, an agent can also reach other folders on that computer.")
      }
      resetAction={
        mixed || value !== DEFAULT_SERVER_SETTINGS[setting] ? (
          <SettingResetButton
            label={row.title}
            disabled={!allowed}
            onClick={() =>
              update(workspace ? { agentWorkspaceAccess: "off" } : { agentTerminalAccess: "off" })
            }
          />
        ) : null
      }
      control={
        <Select
          value={mixed ? null : value}
          disabled={!allowed}
          onValueChange={(next) => {
            if (workspace && (next === "off" || next === "read" || next === "read_write"))
              update({ agentWorkspaceAccess: next });
            if (!workspace && (next === "off" || next === "read" || next === "operate"))
              update({ agentTerminalAccess: next });
          }}
        >
          <SelectTrigger variant="soft" aria-label={row.title}>
            <SelectValue>
              {mixed ? gt("Mixed") : selected ? m(selected.label) : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {choices.map((choice) => (
              <SelectItem key={choice.value} value={choice.value}>
                {m(choice.label)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
