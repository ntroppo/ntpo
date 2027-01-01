import { useAtomValue } from "@effect/atom-react";
import {
  type EnvironmentId,
  type GlobalSkillOrigin,
  type ServerProviderSkill,
} from "@ntpo/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { PlusIcon, TrashIcon } from "~/components/solar";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { ensureLocalApi } from "../../localApi";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { globalSkillsEnvironment } from "../../state/globalSkills";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { BuiltInSkillSetting, useBuiltInSkills } from "./BuiltInSkillSettings";
import { SkillControls } from "./SkillControls";
import { SkillInstallDialog } from "./SkillInstallDialog";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { matchesSkillSearch, publishedNtpoSkills } from "./skillsSettings.logic";
import { useSkillInstall } from "./useSkillInstall";

export function GlobalSkillsSettings({ query }: { readonly query: string }) {
  const gt = useGT();
  const { environment, scope } = useSettingsScope();
  if (environment?.connection.phase === "connected" && environment.serverConfig !== null)
    return (
      <SharedSkills
        key={environment.environmentId}
        environmentId={environment.environmentId}
        computer={environment.label}
        query={query}
        projectScoped={scope.kind === "project" || scope.kind === "checkout"}
      />
    );
  return (
    <SettingsSection id="ntpo-skills" title={gt("Skills every agent can use")}>
      <SettingsRow
        title={gt("Not connected")}
        description={gt("Connect this computer to see its skills.")}
      />
    </SettingsSection>
  );
}

/** The native picker browses this computer, so it only fits the environment running on it. */
function useFolderPicker(environmentId: EnvironmentId): (() => Promise<string | null>) | null {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const os = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.environment.platform.os,
  );
  // A Windows app whose environment runs in WSL would pick paths that environment cannot read.
  const sameSystem = (os === "windows") === navigator.platform.startsWith("Win");
  if (!window.desktopBridge || environmentId !== primaryEnvironmentId || !sameSystem) return null;
  return () => ensureLocalApi().dialogs.pickFolder();
}

function SharedSkills({
  environmentId,
  computer,
  query,
  projectScoped,
}: {
  readonly environmentId: EnvironmentId;
  readonly computer: string;
  readonly query: string;
  readonly projectScoped: boolean;
}) {
  const gt = useGT();
  const disabled = new Set(
    useEnvironmentSettings(environmentId, (settings) => settings.disabledGlobalSkills),
  );
  const skills = useAtomValue(serverEnvironment.configValueAtom(environmentId), (config) =>
    publishedNtpoSkills(config?.providers),
  ).filter((skill) => matchesSkillSearch(query, skill.name, skill.displayName, skill.description));
  const builtIn = useBuiltInSkills(query);
  const canInstall = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.environment.capabilities.skillInstall === true,
  );
  const canWrite =
    useAtomValue(serverEnvironment.updateSettings.permissionAtom(environmentId)) && !projectScoped;
  const canManage = useAtomValue(globalSkillsEnvironment.remove.permissionAtom(environmentId));
  const read = canInstall && canManage;
  const origins = useEnvironmentQuery(
    read
      ? globalSkillsEnvironment.origins({ environmentId, input: { checkUpdates: false } })
      : null,
  );
  const updates = useEnvironmentQuery(
    read ? globalSkillsEnvironment.updates({ environmentId, input: { checkUpdates: true } }) : null,
  );
  const save = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [pending, setPending] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [removing, setRemoving] = useState<ServerProviderSkill | null>(null);
  const pickFolder = useFolderPicker(environmentId);
  const refresh = () => {
    origins.refresh();
    updates.refresh();
  };
  const flow = useSkillInstall(environmentId, () => {
    refresh();
    toastManager.add({
      type: "success",
      title: gt("Skill installed"),
      description: gt("Type $ in a message to choose it."),
    });
  });

  const setEnabled = async (name: string, enabled: boolean) => {
    const next = new Set(disabled);
    if (enabled) next.delete(name);
    else next.add(name);
    setPending(true);
    const result = await save({
      environmentId,
      input: { patch: { disabledGlobalSkills: [...next] } },
    });
    setPending(false);
    setSaveFailed(result._tag === "Failure");
  };
  const originOf = (list: ReadonlyArray<GlobalSkillOrigin> | null, name: string) =>
    list?.find((origin) => origin.name === name);

  if (query.trim() !== "" && skills.length + builtIn.length === 0) return null;
  return (
    <SettingsSection
      id="ntpo-skills"
      title={gt("Skills every agent can use")}
      headerAction={
        canInstall ? (
          <Button
            size="sm"
            variant="outline"
            disabled={!canManage || projectScoped}
            onClick={flow.open}
          >
            <PlusIcon aria-hidden />
            {gt("Add skill")}
          </Button>
        ) : undefined
      }
      description={
        projectScoped
          ? gt("Environment-wide setting. Select an environment to turn skills on or off.")
          : canInstall
            ? undefined
            : gt("Update ntpo on {computer} to add skills here.", { computer })
      }
    >
      {skills.map((skill) => {
        const origin = originOf(origins.data, skill.name);
        const update = originOf(updates.data, skill.name)?.update;
        const title = skill.displayName ?? skill.name;
        return (
          <SettingsRow
            key={skill.name}
            title={title}
            description={
              skill.description ? (
                <span className="line-clamp-2">{skill.description}</span>
              ) : undefined
            }
            control={
              <SkillControls
                source={
                  origin ? (
                    <>
                      <SkillOrigin origin={origin} unchecked={update === "unknown"} />
                      {update === "available" && origin.source ? (
                        <Button
                          size="xs"
                          variant="link"
                          disabled={!canManage || projectScoped}
                          onClick={() => void flow.update(skill.name, origin.source ?? "")}
                        >
                          <span className="text-info-foreground">{gt("Update")}</span>
                        </Button>
                      ) : null}
                    </>
                  ) : null
                }
                action={
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          size="icon-xs"
                          variant="ghost-muted"
                          aria-label={gt("Delete {name}", { name: title })}
                          disabled={!canManage || projectScoped || pending}
                          onClick={() => setRemoving(skill)}
                        />
                      }
                    >
                      <TrashIcon aria-hidden />
                    </TooltipTrigger>
                    <TooltipPopup>{gt("Delete")}</TooltipPopup>
                  </Tooltip>
                }
              >
                <Switch
                  aria-label={title}
                  checked={!disabled.has(skill.name)}
                  disabled={!canWrite || pending}
                  onCheckedChange={(enabled) => void setEnabled(skill.name, enabled)}
                />
              </SkillControls>
            }
          />
        );
      })}
      {builtIn.map((skill) => (
        <BuiltInSkillSetting key={skill.name} {...skill} />
      ))}
      {saveFailed ? (
        <p role="alert" className="px-4 py-2 text-sm text-destructive-foreground">
          {gt("Setting not saved")}
        </p>
      ) : null}
      <SkillInstallDialog flow={flow} computer={computer} pickFolder={pickFolder} />
      {removing ? (
        <RemoveSkillDialog
          environmentId={environmentId}
          skill={removing}
          origin={originOf(origins.data, removing.name)}
          onClose={() => setRemoving(null)}
          onRemoved={refresh}
        />
      ) : null}
    </SettingsSection>
  );
}

function SkillOrigin({
  origin,
  unchecked,
}: {
  readonly origin: GlobalSkillOrigin;
  readonly unchecked: boolean;
}) {
  const gt = useGT();
  if (origin.kind === "folder")
    return (
      <Tooltip>
        <TooltipTrigger render={<span className="truncate" />}>{gt("My folder")}</TooltipTrigger>
        <TooltipPopup>{origin.location}</TooltipPopup>
      </Tooltip>
    );
  return (
    <span className="min-w-0 truncate">
      <a
        href={origin.source}
        target="_blank"
        rel="noreferrer"
        className="underline-offset-4 hover:underline"
      >
        GitHub · {origin.location}
      </a>
      {unchecked ? ` · ${gt("update check failed")}` : null}
    </span>
  );
}

function RemoveSkillDialog({
  environmentId,
  skill,
  origin,
  onClose,
  onRemoved,
}: {
  readonly environmentId: EnvironmentId;
  readonly skill: ServerProviderSkill;
  readonly origin: GlobalSkillOrigin | undefined;
  readonly onClose: () => void;
  readonly onRemoved: () => void;
}) {
  const gt = useGT();
  const remove = useAtomCommand(globalSkillsEnvironment.remove, { reportFailure: false });
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const linked = origin?.kind === "folder" && origin.location !== skill.path;
  const submit = async () => {
    setPending(true);
    const result = await remove({ environmentId, input: { name: skill.name } });
    setPending(false);
    setFailed(result._tag === "Failure");
    if (result._tag === "Failure") return;
    onRemoved();
    onClose();
  };
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {gt("Delete the {name} skill?", { name: skill.displayName ?? skill.name })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {linked
              ? gt("It leaves this list. Your folder {folder} stays.", { folder: origin.location })
              : origin?.kind === "github"
                ? gt("Its files are deleted. You can add it again from GitHub.")
                : gt("Its folder {folder} is deleted. This cannot be undone.", {
                    folder: skill.path,
                  })}
          </AlertDialogDescription>
          {failed ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              {gt("The skill could not be deleted. Try again.")}
            </p>
          ) : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" disabled={pending} />}>
            {gt("Cancel")}
          </AlertDialogClose>
          <Button variant="destructive" disabled={pending} onClick={() => void submit()}>
            {gt("Delete")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
