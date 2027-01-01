import { SavedEnvironmentAccessView } from "./SavedEnvironmentAccessView";
import { AuthAccessReadScope, type EnvironmentId } from "@ntpo/contracts";
import { useGT } from "gt-react";
import { useState } from "react";
import type { EnvironmentPresentation } from "../../state/environments";
import { authEnvironment } from "../../state/auth";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope, useEnvironmentSessionState } from "../../state/session";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { isLocalEnvironmentDisabled } from "../../localEnvironment";
import { LocalEnvironmentSetting } from "./LocalEnvironmentSetting";
import { HeadlessServerSetting } from "./HeadlessServerSetting";
import { CloudLinkRow } from "./SavedEnvironmentRows";

function SavedEnvironmentAccessSection({
  environments,
}: {
  environments: ReadonlyArray<EnvironmentPresentation>;
}) {
  const gt = useGT();
  const [selectedId, setSelectedId] = useState<EnvironmentId | null>(null);
  const [pendingChanges, setPendingChanges] = useState(0);
  const candidates = environments.filter((environment) => environment.entry.enabled);
  const selected =
    candidates.find((environment) => environment.environmentId === selectedId) ??
    candidates.find((environment) => environment.connection.phase === "connected") ??
    candidates[0];
  if (!selected) return null;
  return (
    <SettingsSection
      title={gt("Service access")}
      headerAction={
        candidates.length > 1 ? (
          <Select
            disabled={pendingChanges > 0}
            value={selected.environmentId}
            onValueChange={(value) => {
              if (value !== null) setSelectedId(value);
            }}
          >
            <SelectTrigger variant="soft" aria-label={gt("Environment")}>
              <SelectValue>{selected.label}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {candidates.map((environment) => (
                <SelectItem key={environment.environmentId} value={environment.environmentId}>
                  {environment.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : undefined
      }
    >
      <SavedEnvironmentAccess
        key={selected.environmentId}
        environmentId={selected.environmentId}
        label={selected.label}
        connected={selected.connection.phase === "connected"}
        onBusyChange={(delta) => setPendingChanges((count) => count + delta)}
      />
    </SettingsSection>
  );
}

export function SavedEnvironmentAccess({
  environmentId,
  label,
  connected,
  onBusyChange,
}: {
  environmentId: EnvironmentId;
  label: string;
  connected: boolean;
  onBusyChange?: (delta: 1 | -1) => void;
}) {
  const gt = useGT();
  const canRead = useEnvironmentScope(environmentId, AuthAccessReadScope);
  const session = useEnvironmentSessionState(environmentId);
  const access = useEnvironmentQuery(
    connected && canRead ? authEnvironment.accessChanges({ environmentId, input: null }) : null,
  );
  const snapshot = access.data?.type === "snapshot" ? access.data.payload : null;
  if (!connected)
    return (
      <SettingsRow
        title={label}
        description={gt("Connect this environment to view its service access.")}
      />
    );
  if (session.isPending && session.data === null)
    return <SettingsRow title={label} description={gt("Loading service access…")} />;
  if (session.hasError && session.data === null)
    return (
      <SettingsRow
        title={label}
        description={gt("Could not read this connection's permissions.")}
      />
    );
  return (
    <SavedEnvironmentAccessView
      environmentId={environmentId}
      label={label}
      session={session.data}
      canRead={canRead}
      snapshot={snapshot}
      error={access.error}
      isPending={access.isPending}
      {...(onBusyChange ? { onBusyChange } : {})}
    />
  );
}

export function NoLocalEnvironmentSettings({
  environments,
  canReadRelay,
  canManageRelay,
}: {
  environments: ReadonlyArray<EnvironmentPresentation>;
  canReadRelay: boolean;
  canManageRelay: boolean;
}) {
  const gt = useGT();
  const setting = useTranslatedSearchableSetting();
  const localOff = isLocalEnvironmentDisabled();
  return (
    <>
      <SettingsSection {...setting("connections-environment")}>
        <SettingsRow
          title={localOff ? gt("Local environment is off") : gt("No environment selected")}
          description={
            localOff
              ? gt("Use a saved environment to view its service access.")
              : gt("Connect an environment to view its settings and access.")
          }
        />
        <LocalEnvironmentSetting />
        <HeadlessServerSetting />
        {canReadRelay || canManageRelay ? (
          <CloudLinkRow canReadRelay={canReadRelay} canManageRelay={canManageRelay} />
        ) : null}
      </SettingsSection>
      {localOff ? <SavedEnvironmentAccessSection environments={environments} /> : null}
    </>
  );
}
