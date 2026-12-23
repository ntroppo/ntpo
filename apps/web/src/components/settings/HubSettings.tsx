import { msg, useGT, useMessages } from "gt-react";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  type EnvironmentId,
  type NtpoclawSettings,
  type NtpoclawHostSyncState,
  type HostStatusEntry,
  HubCloudHolder,
  type HubSettings as HubSettingsValue,
} from "@ntpo/contracts";
import { useContext, useState } from "react";

import { useEnvironmentSettings } from "~/hooks/useSettings";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { HOST_STATUS_REFRESH_MS, hostStatusAtom, refreshHostStatus } from "~/state/hostStatus";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { profileLabel } from "../desktop/firstRunPrompts.logic";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { PenHubNodesSetting } from "./PenHubNodesSetting";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";

const CLOUD_HOLDER_LABEL: Record<HubSettingsValue["cloudHolder"], string> = {
  hub: msg("On this hub"),
  auto: msg("Wherever signed in"),
};

const NTPOCLAW_HOST_STATE: Record<NtpoclawHostSyncState, string> = {
  applied: msg("applied"),
  pending: msg("waiting"),
  outdated: msg("needs an ntpo update"),
};
const NTPOCLAW_HOST_ORDER: ReadonlyArray<NtpoclawHostSyncState> = [
  "outdated",
  "pending",
  "applied",
];
const NTPOCLAW_HOSTS_SHOWN = 2;

function ntpoclawFleetStatus(
  m: ReturnType<typeof useMessages>,
  hosts: ReadonlyArray<HostStatusEntry>,
) {
  const rows = hosts
    .flatMap((entry) =>
      entry.host === null || entry.ntpoclaw === undefined
        ? []
        : [{ host: entry.host, state: entry.ntpoclaw.state }],
    )
    .toSorted(
      (left, right) =>
        NTPOCLAW_HOST_ORDER.indexOf(left.state) - NTPOCLAW_HOST_ORDER.indexOf(right.state),
    )
    .map((row) => `${row.host} ${m(NTPOCLAW_HOST_STATE[row.state])}`);
  if (rows.length === 0) return null;
  const rest = rows.length - NTPOCLAW_HOSTS_SHOWN;
  return {
    summary: [...rows.slice(0, NTPOCLAW_HOSTS_SHOWN), ...(rest > 0 ? [`+${rest}`] : [])].join(
      " · ",
    ),
    full: rows.join("\n"),
  };
}

export function HubSettings() {
  const gt = useGT();
  const setting = useTranslatedSearchableSetting();
  const { environment } = useSettingsScope();
  const connected =
    environment?.connection.phase === "connected" && environment.serverConfig !== null;
  return (
    <SettingsPageContainer>
      {connected && environment ? (
        <HubControls
          key={environment.environmentId}
          environmentId={environment.environmentId}
          label={environment.label}
        />
      ) : (
        <SettingsSection id="hub" title={gt("Hub")}>
          <SettingsRow
            {...setting("hub-enabled")}
            description={gt(
              "Connect an environment to choose whether it runs your fleet as the hub.",
            )}
          />
        </SettingsSection>
      )}
    </SettingsPageContainer>
  );
}

function useHubSettings(environmentId: EnvironmentId) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const settings = useEnvironmentSettings(environmentId, (value) => value.hub);
  const ntpoclaw = useEnvironmentSettings(environmentId, (value) => value.ntpoclaw);
  const canConfigure = useAtomValue(serverEnvironment.updateSettings.permissionAtom(environmentId));
  const update = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savePatch = async (
    patch:
      | { readonly hub: Partial<HubSettingsValue> }
      | { readonly ntpoclaw: Partial<Pick<NtpoclawSettings, "enabled" | "defaultProfile">> },
  ) => {
    if (!registry.get(serverEnvironment.updateSettings.permissionAtom(environmentId))) return null;
    setSaving(true);
    setError(null);
    const result = await update({ environmentId, input: { patch } });
    setSaving(false);
    if (result._tag === "Failure") {
      setError(gt("Could not save the setting. Try again."));
      return null;
    }
    return result.value;
  };
  return {
    settings,
    ntpoclaw,
    canConfigure,
    saving,
    error,
    save: (hub: Partial<HubSettingsValue>) => savePatch({ hub }),
    saveNtpoclaw: (ntpoclaw: Partial<Pick<NtpoclawSettings, "enabled" | "defaultProfile">>) =>
      savePatch({ ntpoclaw }),
  };
}

function HubControls({
  environmentId,
  label,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const setting = useTranslatedSearchableSetting();
  const registry = useContext(RegistryContext);
  const hub = useHubSettings(environmentId);
  const atom = hostStatusAtom(environmentId);
  const result = useAtomValue(atom);
  useLiveRefresh(() => refreshHostStatus(registry, atom), {
    key: `hub:${environmentId}`,
    intervalMs: HOST_STATUS_REFRESH_MS,
  });
  const hosts: ReadonlyArray<HostStatusEntry> = result._tag === "Success" ? result.value.hosts : [];
  const profileName = (id: string) => {
    switch (id) {
      case "owner":
        return gt("Owner");
      case "worker":
        return gt("Worker");
      case "manager":
        return gt("Manager");
      case "observer":
        return gt("Observer");
      default:
        return profileLabel(id);
    }
  };
  const fleetNtpoclaw = ntpoclawFleetStatus(m, hosts);

  return (
    <>
      <SettingsSection id="hub" title={gt("Hub")}>
        <SettingsRow
          {...setting("hub-enabled")}
          serverScoped
          settingKeys={["hub"]}
          description={gt("{machine} runs your fleet and holds cloud runs.", { machine: label })}
          status={
            hub.error ? (
              <span role="alert" className="text-destructive">
                {hub.error}
              </span>
            ) : undefined
          }
          control={
            <Switch
              aria-label={setting("hub-enabled").title}
              checked={hub.settings.enabled}
              disabled={hub.saving || !hub.canConfigure}
              onCheckedChange={(enabled) => void hub.save({ enabled })}
            />
          }
        />
        <SettingsRow
          {...setting("hub-cloud-holder")}
          serverScoped
          settingKeys={["hub"]}
          description={gt("Where Claude Cloud and Cursor Cloud runs start by default.")}
          control={
            <Select
              value={hub.settings.cloudHolder}
              disabled={hub.saving || !hub.canConfigure || !hub.settings.enabled}
              onValueChange={(value) => {
                if (value === "hub" || value === "auto") void hub.save({ cloudHolder: value });
              }}
            >
              <SelectTrigger variant="soft" aria-label={setting("hub-cloud-holder").title}>
                <SelectValue>
                  {(value: HubSettingsValue["cloudHolder"]) => m(CLOUD_HOLDER_LABEL[value])}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {HubCloudHolder.literals.map((value) => (
                  <SelectItem key={value} value={value}>
                    {m(CLOUD_HOLDER_LABEL[value])}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        <PenHubNodesSetting environmentId={environmentId} />
        <SettingsRow
          {...setting("hub-permission-profiles")}
          serverScoped
          settingKeys={["ntpoclaw"]}
          description={gt(
            "Agents can launch, merge or change settings only as far as their profile allows. Agents without one get the default profile. Applies to every connected host: switching it here switches it there too.",
          )}
          status={
            fleetNtpoclaw === null ? undefined : (
              <Tooltip>
                <TooltipTrigger payload={fleetNtpoclaw.full} render={<span role="status" />}>
                  {fleetNtpoclaw.summary}
                </TooltipTrigger>
                <TooltipPopup side="top" className="whitespace-pre-wrap">
                  {fleetNtpoclaw.full}
                </TooltipPopup>
              </Tooltip>
            )
          }
          control={
            <Switch
              aria-label={setting("hub-permission-profiles").title}
              checked={hub.ntpoclaw.enabled}
              disabled={hub.saving || !hub.canConfigure}
              onCheckedChange={(enabled) => void hub.saveNtpoclaw({ enabled })}
            />
          }
        />
        <SettingsRow
          {...setting("hub-default-profile")}
          serverScoped
          settingKeys={["ntpoclaw"]}
          description={gt("The profile for agents launched without one.")}
          control={
            <Select
              value={hub.ntpoclaw.defaultProfile}
              disabled={hub.saving || !hub.canConfigure || !hub.ntpoclaw.enabled}
              onValueChange={(value) => {
                if (typeof value === "string") void hub.saveNtpoclaw({ defaultProfile: value });
              }}
            >
              <SelectTrigger variant="soft" aria-label={setting("hub-default-profile").title}>
                <SelectValue>{(value: string) => profileName(value)}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {Object.keys(hub.ntpoclaw.profiles).map((id) => (
                  <SelectItem key={id} value={id}>
                    {profileName(id)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>
    </>
  );
}
