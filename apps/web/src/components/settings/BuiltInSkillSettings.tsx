import { useGT } from "gt-react";
import {
  AuthSettingsWriteScope,
  environmentDeliversBuiltInSkill,
  resolveProjectBuiltInSkillEnabled,
  type BuiltInSkillName,
} from "@ntpo/contracts";
import {
  builtInSkillEnvironmentPatch,
  builtInSkillProjectPatch,
} from "@ntpo/client-runtime/built-in-skill-settings";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { SettingsRow } from "./settingsLayout";
import type { SettingsSearchItemId } from "./settingsSearch";
import { useSettingsScope } from "./SettingsScopeContext";
import { SkillControls } from "./SkillControls";
import { matchesSkillSearch } from "./skillsSettings.logic";
import { useScopedSettingsWriteAllowed, writeScopedSettings } from "./useScopedSettings";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";

interface BuiltInSkill {
  readonly name: BuiltInSkillName;
  readonly label: string;
  readonly searchId: SettingsSearchItemId;
  readonly description: string;
}

export function useBuiltInSkills(query: string): ReadonlyArray<BuiltInSkill> {
  const gt = useGT();
  const skills: ReadonlyArray<BuiltInSkill> = [
    {
      name: "ntpo-docs",
      label: gt("ntpo guide"),
      searchId: "ntpo-docs-skill",
      description: gt("Looks things up in the ntpo user guide and answers."),
    },
    {
      name: "ntpo-discipline",
      label: gt("Development discipline"),
      searchId: "ntpo-discipline-skill",
      description: gt("Follows ntpo's rules for changing code."),
    },
  ];
  return skills.filter(({ label, description }) => matchesSkillSearch(query, label, description));
}

export function BuiltInSkillSettings({ query = "" }: { readonly query?: string }) {
  return useBuiltInSkills(query).map((skill) => (
    <BuiltInSkillSetting key={skill.name} {...skill} />
  ));
}

function BuiltInSkillSetting(props: BuiltInSkill) {
  const gt = useGT();
  const localizedSetting = useTranslatedSearchableSetting();
  const { scope, connectedEnvironments, targets } = useSettingsScope();
  const canWrite = useScopedSettingsWriteAllowed();
  const persistServer = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [pending, setPending] = useState(false);
  const projectScope = scope.kind === "project" || scope.kind === "checkout";
  const supported =
    connectedEnvironments.length > 0 &&
    connectedEnvironments.every((environment) =>
      environmentDeliversBuiltInSkill(
        environment.serverConfig?.environment.capabilities,
        props.name,
      ),
    );
  const values = targets.map((target) => ({
    enabled: resolveProjectBuiltInSkillEnabled(target.settings, target.projectId, props.name),
    override:
      target.projectId === null
        ? undefined
        : target.settings.projectSettingsOverrides[target.projectId]?.builtInSkills?.[props.name]
            ?.enabled,
  }));
  const reference = values[0];
  const mixed = values.some(
    (value) => value.enabled !== reference?.enabled || value.override !== reference?.override,
  );
  const choice = reference?.override === undefined ? "inherit" : reference.override ? "on" : "off";
  const save = async (enabled: boolean | undefined) => {
    if (!canWrite || pending || !supported || (!projectScope && enabled === undefined)) return;
    const plan = (environments: Parameters<typeof writeScopedSettings>[0]) => {
      const serverWrites = environments.flatMap((environment) => {
        const previous = environment.serverConfig?.settings;
        if (!previous) return [];
        const projectIds = projectScope
          ? scope.members
              .filter((member) => member.environmentId === environment.environmentId)
              .map((member) => member.id)
          : [];
        if (projectScope && projectIds.length === 0) return [];
        return [
          {
            environmentId: environment.environmentId,
            label: environment.label,
            previous,
            patch: projectScope
              ? {
                  projectSettingsOverrides: builtInSkillProjectPatch(
                    previous,
                    projectIds,
                    props.name,
                    enabled,
                  ),
                }
              : builtInSkillEnvironmentPatch(
                  previous.disabledBuiltInSkills,
                  props.name,
                  enabled === true,
                ),
          },
        ];
      });
      return { serverWrites, clientPatch: {}, hasClientWrite: false, unavailableReason: null };
    };
    setPending(true);
    const result = await writeScopedSettings(
      connectedEnvironments,
      plan,
      (request) =>
        readEnvironmentScope(request.environmentId, AuthSettingsWriteScope)
          ? persistServer(request)
          : Promise.reject(new Error(gt("This connection lacks permission to change settings."))),
      () => undefined,
    );
    setPending(false);
    if (result.failedEnvironments.length > 0)
      toastManager.add({
        type: "error",
        title:
          result.savedEnvironmentCount > 0
            ? gt("Setting saved on some environments")
            : gt("Setting not saved"),
        description: result.failedEnvironments
          .map(({ label, message }) => `${label}: ${message}`)
          .join("\n"),
      });
  };
  if (!supported) return null;
  return (
    <SettingsRow
      {...localizedSetting(props.searchId)}
      description={props.description}
      control={
        <SkillControls source={gt("Built in", { $context: "Where a skill comes from" })}>
          {projectScope ? (
            <Select
              value={mixed ? null : choice}
              disabled={!canWrite || pending || targets.length === 0}
              onValueChange={(value) => {
                if (value === "inherit" || value === "on" || value === "off")
                  void save(value === "inherit" ? undefined : value === "on");
              }}
            >
              <SelectTrigger variant="soft" aria-label={props.label}>
                <SelectValue>
                  {mixed
                    ? gt("Mixed")
                    : choice === "inherit"
                      ? gt("Inherit ({value})", {
                          value: reference?.enabled ? gt("On") : gt("Off"),
                        })
                      : choice === "on"
                        ? gt("On")
                        : gt("Off")}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem value="inherit">{gt("Inherit")}</SelectItem>
                <SelectItem value="on">{gt("On")}</SelectItem>
                <SelectItem value="off">{gt("Off")}</SelectItem>
              </SelectPopup>
            </Select>
          ) : (
            <Switch
              aria-label={props.label}
              mixed={mixed}
              checked={!mixed && reference?.enabled === true}
              disabled={!canWrite || pending || targets.length === 0}
              onCheckedChange={(enabled) => void save(enabled)}
            />
          )}
        </SkillControls>
      }
    />
  );
}
