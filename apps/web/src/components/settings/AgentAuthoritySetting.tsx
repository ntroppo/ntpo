import { useGT, useMessages } from "gt-react";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, HostStatusEntry, NtpoclawSettings } from "@ntpo/contracts";
import { useContext } from "react";
import { CheckIcon } from "~/components/solar";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { HOST_STATUS_REFRESH_MS, hostStatusAtom, refreshHostStatus } from "~/state/hostStatus";
import { profileLabel } from "../desktop/firstRunPrompts.logic";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useScopedSettingsWriteAllowed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { hostsWithoutPolicy } from "./agentAuthority.logic";

const EVERYTHING = "everything";

/** With profiles off nothing is limited, which is also what the owner profile allows. */
const authorityOf = ({ enabled, defaultProfile }: NtpoclawSettings) =>
  enabled && defaultProfile !== "owner" ? defaultProfile : EVERYTHING;

function PolicySyncStatus({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const m = useMessages();
  const registry = useContext(RegistryContext);
  const atom = hostStatusAtom(environmentId);
  const result = useAtomValue(atom);
  useLiveRefresh(() => refreshHostStatus(registry, atom), {
    key: `agent-authority:${environmentId}`,
    intervalMs: HOST_STATUS_REFRESH_MS,
  });
  const hosts: ReadonlyArray<HostStatusEntry> = result._tag === "Success" ? result.value.hosts : [];
  const behind = hostsWithoutPolicy(hosts);
  if (behind.length === 0) return null;
  return (
    <span role="status">{behind.map(({ host, state }) => `${host} ${m(state)}`).join(" · ")}</span>
  );
}

export function AgentAuthoritySetting() {
  const gt = useGT();
  const setting = useTranslatedSearchableSetting()("agent-authority");
  const { environment } = useSettingsScope();
  const policy = useScopedSettings((settings) => settings.ntpoclaw);
  const update = useUpdateScopedSettings();
  const allowed = useScopedSettingsWriteAllowed();
  const mixed = useScopedSettingsMixed(["ntpoclaw"]);
  const authority = authorityOf(policy);
  const options = [
    {
      value: "observer",
      label: gt("This task only"),
      description: gt("Works in the current thread and opens no new ones."),
    },
    {
      value: "worker",
      label: gt("This computer only"),
      description: gt("Opens up to {count} threads at a time on this computer.", {
        count: policy.profiles.worker?.maxLanes ?? 0,
      }),
    },
    {
      value: "manager",
      label: gt("All but settings"),
      description: gt("Also works on other computers. You change settings and merge PRs yourself."),
    },
    {
      value: EVERYTHING,
      label: gt("All permissions"),
      description: gt("Opens threads, works on other computers and changes settings."),
    },
  ].filter(({ value }) => value === EVERYTHING || policy.profiles[value] !== undefined);
  const labelOf = (value: string) =>
    options.find((option) => option.value === value)?.label ?? profileLabel(value);
  return (
    <SettingsSection title={gt("Agent permissions")}>
      <SettingsRow
        serverScoped
        settingKeys={["ntpoclaw"]}
        {...setting}
        description={gt(
          "Covers what agents do with ntpo tools, on every connected computer. It does not block commands they run in their own terminal.",
        )}
        status={
          environment && policy.enabled ? (
            <PolicySyncStatus environmentId={environment.environmentId} />
          ) : undefined
        }
        control={
          <Select<string>
            value={mixed ? null : authority}
            disabled={!allowed}
            onValueChange={(value) => {
              if (value === null) return;
              update({
                ntpoclaw:
                  value === EVERYTHING
                    ? { enabled: false }
                    : { enabled: true, defaultProfile: value },
              });
            }}
          >
            <SelectTrigger variant="soft" aria-label={setting.title}>
              <SelectValue>
                {(value: string | null) => (value === null ? gt("Mixed") : labelOf(value))}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {options.map(({ value, label, description }) => (
                <SelectItem key={value} value={value} label={label} className="group/authority">
                  <span className="flex min-w-0 items-center gap-4 py-0.5">
                    <span
                      className={
                        value === EVERYTHING
                          ? "flex min-w-0 flex-1 flex-col text-warning-foreground"
                          : "flex min-w-0 flex-1 flex-col"
                      }
                    >
                      <span>{label}</span>
                      <span
                        className={
                          value === EVERYTHING ? "text-meta" : "text-meta text-muted-foreground"
                        }
                      >
                        {description}
                      </span>
                    </span>
                    <CheckIcon
                      aria-hidden
                      className="invisible size-3.5 shrink-0 group-data-selected/authority:visible"
                    />
                  </span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
    </SettingsSection>
  );
}
