import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { useMemoryStatusLabel } from "./useMemoryStatusLabel";
import { msg, useGT, useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { presentMemorySync } from "@ntpo/client-runtime/memory-presentation";
import type {
  EnvironmentId,
  MemorySyncStatus,
  MemoryHubDiagnostics,
  ExecutionEnvironmentCapabilities,
} from "@ntpo/contracts";
import { useState, useEffect, useRef } from "react";
import { useEnvironment } from "../../state/environments";
import { memoryEnvironment } from "../../state/memory";
import { useAtomCommand } from "../../state/use-atom-command";

import { Button } from "../ui/button";
import { SettingsRow, SettingsSection } from "./settingsLayout";

export function MemoryHubDiagnosticsSettings({
  environmentId,
  sync,
  onRefresh,
}: {
  environmentId: EnvironmentId;
  sync: MemorySyncStatus;
  onRefresh: () => void;
}) {
  const environment = useEnvironment(environmentId);
  const capabilities = environment?.serverConfig?.environment.capabilities;
  const supported = capabilities?.memory?.hubDiagnostics === true;
  return supported ? (
    <Diagnostics
      key={environmentId}
      environmentId={environmentId}
      sync={sync}
      onRefresh={onRefresh}
      capabilities={capabilities}
    />
  ) : null;
}

function Diagnostics({
  environmentId,
  sync,
  onRefresh,
  capabilities,
}: {
  environmentId: EnvironmentId;
  sync: MemorySyncStatus;
  onRefresh: () => void;
  capabilities: ExecutionEnvironmentCapabilities;
}) {
  const gt = useGT();
  const m = useMessages();
  const statusLabel = useMemoryStatusLabel();
  const canRead = useAtomValue(memoryEnvironment.hubDiagnostics.permissionAtom(environmentId));
  const getDiagnostics = useAtomCommand(memoryEnvironment.hubDiagnostics, { reportFailure: false });

  const [diagnostics, setDiagnostics] = useState<MemoryHubDiagnostics | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Each new request starts from an empty result.
  const [request, setRequest] = useState({ canRead, environmentId, reload, sync });
  if (
    request.canRead !== canRead ||
    request.environmentId !== environmentId ||
    request.reload !== reload ||
    request.sync !== sync
  ) {
    setRequest({ canRead, environmentId, reload, sync });
    setDiagnostics(null);
    setError(false);
  }
  useEffect(() => {
    if (!request.canRead) return;
    let current = true;
    void getDiagnostics({ environmentId: request.environmentId, input: {} }).then((result) => {
      if (!current) return;
      if (result._tag === "Success") setDiagnostics(result.value);
      else setError(true);
    });
    return () => {
      current = false;
    };
  }, [getDiagnostics, request]);
  const view = presentMemorySync(sync, {
    capabilities,
    ...(canRead && diagnostics ? { diagnostics } : {}),
  });
  const allowed = useAtomValue(memoryEnvironment.hubReconcile.permissionAtom(environmentId));
  const reconcile = useAtomCommand(memoryEnvironment.hubReconcile, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const permission = useRef({ canRead, allowed });
  useEffect(() => {
    permission.current = { canRead, allowed };
  }, [canRead, allowed]);
  const [messagePermission, setMessagePermission] = useState({ canRead, allowed });
  if (messagePermission.canRead !== canRead || messagePermission.allowed !== allowed) {
    setMessagePermission({ canRead, allowed });
    if (!canRead || !allowed) setMessage(null);
  }
  async function submit() {
    if (
      !canRead ||
      !diagnostics ||
      !sync.memorySpaceId ||
      !allowed ||
      !view.canReconcileInSettings ||
      busy
    )
      return;
    setBusy(true);
    setMessage(null);
    const result = await reconcile({
      environmentId,
      input: {
        environmentId,
        memorySpaceId: sync.memorySpaceId,
        expectedVersion: diagnostics.version,
      },
    });
    if (!mounted.current) return;
    setBusy(false);
    if (!permission.current.canRead || !permission.current.allowed) return;
    setMessage(
      result._tag === "Success"
        ? msg("Reconcile accepted. Synchronization may still be in progress.")
        : msg("Could not reconcile. Reload diagnostics before trying again."),
    );
    setDiagnostics(null);
    setReload((n) => n + 1);
    onRefresh();
  }
  const needsAttention =
    view.recoverableHolds.length > 0 || view.permanentHolds.length > 0 || message !== null;
  if (!needsAttention && !isNtpoFeatureEnabled("advancedMemory")) return null;
  return (
    <SettingsSection title={gt("Hub diagnostics")}>
      <SettingsRow
        title={statusLabel(view.label)}
        description={view.publicationLabel ? statusLabel(view.publicationLabel) : undefined}
      />
      {view.recoverableHolds.length ? (
        <SettingsRow
          title={gt("Recoverable sync hold")}
          description={gt(
            "Compatibility or availability needs attention. Reconcile can rearm eligible work.",
          )}
        />
      ) : null}
      {view.permanentHolds.length ? (
        <SettingsRow
          title={gt("Device access needs attention")}
          description={gt("Review device identity and authorization in Sharing settings.")}
        />
      ) : null}
      {canRead && diagnostics ? (
        <section>
          <div className="flex min-w-0 flex-1 items-center gap-2 px-3 pt-3 text-sm font-medium sm:px-4">
            {gt("Settings details")}
          </div>

          <div className="px-3 pt-1 pb-3 text-xs leading-normal text-muted-foreground/80 sm:px-4">
            {gt("Settings version {version}", { version: diagnostics.version })}
          </div>
        </section>
      ) : null}
      {error ? (
        <SettingsRow title={<span role="alert">{gt("Could not load hub diagnostics.")}</span>} />
      ) : null}
      {message ? <SettingsRow title={<span role="status">{m(message)}</span>} /> : null}
      <SettingsRow
        title={gt("Reconcile sync")}
        description={gt("Rearm eligible held work on this device.")}
        control={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !allowed || !view.canReconcileInSettings || !sync.memorySpaceId}
              onClick={() => void submit()}
            >
              {gt("Reconcile")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setMessage(null);
                setDiagnostics(null);
                setReload((n) => n + 1);
              }}
            >
              {gt("Reload diagnostics")}
            </Button>
          </div>
        }
      />
    </SettingsSection>
  );
}
