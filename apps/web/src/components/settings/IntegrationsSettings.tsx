import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { useGT, useMessages } from "gt-react";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";

import { DeviceHostUpdates } from "../device/DeviceHostUpdates";
import { DeviceToolVersions } from "../device/DeviceToolVersions";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import { ScopedSwitch } from "./ScopedSwitch";
import { AgentToolsSettings } from "./AgentToolsSettings";
import { DeviceHostsSettings } from "./DeviceHostsSettings";

import { NtpoBotSettingsPointer } from "./NtpoBotSettingsPointer";
import { McpServersSettings } from "./McpServersSettings";

import { EasDeviceHostsSettings } from "./EasDeviceHostsSettings";
import { AuthSettingsWriteScope, type EnvironmentId } from "@ntpo/contracts";

import { useState } from "react";

import { AnimatedHeight } from "~/components/AnimatedHeight";

import { deviceEnvironment, useDeviceState } from "~/state/device";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { formatEnvironmentQueryError } from "~/state/query";

import {
  AgentDeviceSetupStatus,
  DeviceHubSetupStatus,
  deviceHubReadiness,
  PlatformStatus,
  platformSetupStatus,
  deviceHubDescription,
  agentDeviceDescription,
  DeviceHostDiagnostics,
} from "~/components/device/DeviceSetup";

import { toastManager } from "../ui/toast";

import { Button } from "../ui/button";

import { Switch } from "../ui/switch";

import { useClientSettings, useUpdatePrimarySettings } from "~/hooks/useSettings";

import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";

import { useSettingsScope } from "./SettingsScopeContext";

function PullRequestLinksOpenInAppSetting() {
  const gt = useGT();
  const localizedSetting = useTranslatedSearchableSetting();
  const openInApp = useClientSettings((settings) => settings.pullRequestLinksOpenInApp);
  const updateSettings = useUpdatePrimarySettings();

  return (
    <SettingsRow
      {...localizedSetting("pull-request-links-open-in-app")}
      devicePreference
      description={gt(
        "Clicking a pull request link opens it in ntpo. Turn off to open pull request links like any other link, on your git host.",
      )}
      resetAction={
        openInApp ? null : (
          <SettingResetButton
            label={gt("open pull requests in ntpo")}
            onClick={() => updateSettings({ pullRequestLinksOpenInApp: true })}
          />
        )
      }
      control={
        <Switch
          checked={openInApp}
          onCheckedChange={(checked) =>
            updateSettings({ pullRequestLinksOpenInApp: Boolean(checked) })
          }
          aria-label={gt("Open pull requests in ntpo")}
        />
      }
    />
  );
}

function DeviceIntegrationSettings() {
  const gt = useGT();
  const { search, environment: selected } = useSettingsScope();
  const settings = useScopedSettings();
  const connected = selected?.connection.phase === "connected" && selected.serverConfig !== null;
  const environmentId = connected ? selected.environmentId : null;

  return (
    <SettingsSection id="devices" title={gt("Devices")}>
      <DeviceIntegrationControls
        key={`${environmentId}:${JSON.stringify(search)}`}
        environmentId={environmentId}
        enabled={settings.enableDeviceSupport}
        agentAccessEnabled={settings.enableAgentDeviceAccess}
      />
    </SettingsSection>
  );
}

function DeviceIntegrationControls({
  environmentId,
  enabled,
  agentAccessEnabled,
}: {
  environmentId: EnvironmentId | null;
  enabled: boolean;
  agentAccessEnabled: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const localizedSetting = useTranslatedSearchableSetting();
  const canConfigure = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const { state, loaded } = useDeviceState(environmentId);
  const { scope, environments, connectedEnvironments } = useSettingsScope();
  const updateSettings = useUpdateScopedSettings();
  const projectScope = scope.kind === "project" || scope.kind === "checkout";
  const anyHubEnabled = connectedEnvironments.some(
    (environment) => environment.serverConfig?.settings.enableDeviceSupport,
  );
  const configure = useAtomCommand(deviceEnvironment.configure, { reportFailure: false });
  const list = useAtomCommand(deviceEnvironment.list, { reportFailure: false });
  const [pending, setPending] = useState<
    "hub" | "check" | "agent" | "update-hub" | "update-agent" | null
  >(null);
  const { ready: hubReady, busy } = deviceHubReadiness(state);
  const localPlatformsUnavailable = state.hosts.some(
    (host) => host.kind === "local" && !host.platforms.some((platform) => platform.available),
  );
  const [platformsRevealed, setPlatformsRevealed] = useState(false);
  if (platformsRevealed && !enabled) setPlatformsRevealed(false);
  if (
    enabled &&
    !platformsRevealed &&
    (hubReady || localPlatformsUnavailable) &&
    pending !== "hub"
  ) {
    setPlatformsRevealed(true);
  }

  const update = async (
    kind: NonNullable<typeof pending>,
    input: { enabled?: boolean; agentAccessEnabled?: boolean },
  ) => {
    if (!environmentId || !readEnvironmentScope(environmentId, AuthSettingsWriteScope)) return;
    setPending(kind);
    const results = await Promise.allSettled(
      environments.map(async (environment) => {
        if (environment.connection.phase !== "connected" || !environment.serverConfig) {
          throw new Error("Environment disconnected");
        }
        if (!readEnvironmentScope(environment.environmentId, AuthSettingsWriteScope)) {
          throw new Error("This connection cannot change device settings.");
        }
        return configure({
          environmentId: environment.environmentId,
          input: { ...input, ...(input.enabled ? { onboardingCompleted: true } : {}) },
        });
      }),
    );
    setPending(null);
    const failed = environments.filter((_, index) => {
      const result = results[index];
      return result?.status !== "fulfilled" || result.value._tag === "Failure";
    });
    if (failed.length > 0) {
      toastManager.add({
        type: "error",
        title: gt("Device settings not saved on all environments"),
        description: gt("Could not update {environments}.", {
          environments: failed.map((environment) => environment.label).join(", "),
        }),
      });
    }
  };

  const [updateError, setUpdateError] = useState<{ tool: "hub" | "agent"; message: string } | null>(
    null,
  );
  const localTools = state.hosts.find((host) => host.kind === "local")?.tools;
  const versionActions = (tool: "hub" | "agent") => {
    const version = localTools?.[tool];
    const needsUpdate = version && !version.installedVersions.includes(version.requiredVersion);
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {state.supportsToolUpdate && needsUpdate ? (
            <Button
              size="sm"
              disabled={!environmentId || pending !== null || busy}
              onClick={() => {
                if (!environmentId) return;
                setUpdateError(null);
                setPending(`update-${tool}`);
                void list({ environmentId, input: { updateTool: tool } })
                  .then((result) => {
                    if (result._tag === "Failure")
                      setUpdateError({ tool, message: formatEnvironmentQueryError(result.cause) });
                  })
                  .finally(() => setPending(null));
              }}
            >
              {pending === `update-${tool}`
                ? gt("Updating…")
                : gt("Update to v{version}", { version: version.requiredVersion })}
            </Button>
          ) : null}
          {state.supportsToolInspection ? (
            <Button
              size="sm"
              variant="outline"
              disabled={!environmentId || pending !== null || busy}
              onClick={() => {
                if (!environmentId) return;
                setPending("check");
                void list({ environmentId, input: { inspectOnly: true } }).finally(() =>
                  setPending(null),
                );
              }}
            >
              {pending === "check" ? gt("Checking…") : gt("Check versions")}
            </Button>
          ) : null}
        </div>
        {updateError?.tool === tool ? (
          <p role="alert" className="text-xs text-destructive">
            {updateError.message}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <SettingsRow
        {...localizedSetting("device-hub")}
        serverScoped
        settingKeys={["enableDeviceSupport"]}
        description={m(deviceHubDescription)}
        control={
          <>
            <DeviceToolVersions
              action={versionActions("hub")}
              kind="hub"
              tools={state.hosts.find((host) => host.kind === "local")?.tools}
            />
            {pending === "hub" ? <DeviceHubSetupStatus state={state} pending compact /> : null}
            <ScopedSwitch
              settingKeys={["enableDeviceSupport"]}
              checked={enabled}
              disabled={
                !canConfigure ||
                projectScope ||
                !loaded ||
                !environmentId ||
                busy ||
                pending !== null
              }
              aria-label={gt("Simulators and emulators")}
              onCheckedChange={(checked) =>
                void update("hub", {
                  enabled: Boolean(checked),
                  ...(checked ? {} : { agentAccessEnabled: false }),
                })
              }
            />
          </>
        }
      />
      <AnimatedHeight>
        {platformsRevealed ? (
          <SettingsRow
            {...localizedSetting("device-platform-support")}
            description={
              connectedEnvironments.length > 1
                ? gt(
                    "Status for {environment}. Select an environment to inspect its simulator support.",
                    {
                      environment:
                        connectedEnvironments.find(
                          (environment) => environment.environmentId === environmentId,
                        )?.label ?? "",
                    },
                  )
                : undefined
            }
            status={
              <div className="space-y-2">
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  <PlatformStatus
                    compact
                    platform="iOS"
                    status={platformSetupStatus(state, "ios")}
                  />
                  <PlatformStatus
                    compact
                    platform="Android"
                    status={platformSetupStatus(state, "android")}
                  />
                </div>
                {}
                <DeviceHostDiagnostics
                  hosts={state.hosts.filter((host) => host.kind === "local")}
                  hostStatuses={state.hostStatuses}
                />
              </div>
            }
            control={
              <Button
                size="sm"
                variant="outline"
                disabled={!environmentId || !enabled || busy || pending !== null}
                onClick={() => {
                  if (!environmentId) return;
                  setPending("check");
                  void list({ environmentId, input: {} }).finally(() => setPending(null));
                }}
              >
                {pending === "check" ? gt("Checking…") : gt("Refresh")}
              </Button>
            }
          />
        ) : null}
      </AnimatedHeight>
      <SettingsRow
        {...localizedSetting("agent-device-access")}
        serverScoped
        settingKeys={["enableAgentDeviceAccess"]}
        description={m(agentDeviceDescription)}
        control={
          <>
            <DeviceToolVersions
              action={versionActions("agent")}
              kind="agent"
              tools={state.hosts.find((host) => host.kind === "local")?.tools}
            />
            {pending === "agent" ? <AgentDeviceSetupStatus state={state} pending compact /> : null}
            <ScopedSwitch
              settingKeys={["enableAgentDeviceAccess"]}
              checked={agentAccessEnabled}
              disabled={
                !canConfigure ||
                connectedEnvironments.length === 0 ||
                (!projectScope && (!loaded || !anyHubEnabled || busy)) ||
                pending !== null
              }
              aria-label={gt("Agent device access")}
              onCheckedChange={(checked) =>
                projectScope
                  ? updateSettings({ enableAgentDeviceAccess: Boolean(checked) })
                  : void update("agent", { agentAccessEnabled: Boolean(checked) })
              }
            />
          </>
        }
      />
      {environmentId ? (
        <DeviceHostUpdates
          state={{ ...state, hosts: state.hosts.filter((host) => host.kind === "local") }}
          environmentId={environmentId}
        />
      ) : null}
      <DeviceHostsSettings environmentId={environmentId} />
      {state.supportsEasHosts ? <EasDeviceHostsSettings environmentId={environmentId} /> : null}
    </>
  );
}

export function IntegrationsSettingsPanel() {
  const gt = useGT();
  return (
    <SettingsPageContainer>
      <McpServersSettings />
      <AgentToolsSettings />
      {isNtpoFeatureEnabled("deviceSimulators") ? <DeviceIntegrationSettings /> : null}
      {isNtpoFeatureEnabled("pullRequests") ? (
        <SettingsSection id="links" title={gt("Links")}>
          <PullRequestLinksOpenInAppSetting />
        </SettingsSection>
      ) : null}
      {isNtpoFeatureEnabled("inAppBot") ? <NtpoBotSettingsPointer /> : null}
    </SettingsPageContainer>
  );
}
