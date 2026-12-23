import { WorkspaceUsage, periodLabel, usageAccounts } from "./WorkspaceUsage";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { cpuPercent, memoryPercent } from "@ntpo/client-runtime/state/host-metrics";
import type { EnvironmentId } from "@ntpo/contracts";
import { Link } from "@tanstack/react-router";

import { AsyncResult } from "effect/reactivity";
import { useContext } from "react";
import { GaugeIcon, MonitorIcon } from "~/components/solar";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useFleetSummary } from "~/state/fleet";
import { HOST_STATUS_REFRESH_MS, hostStatusAtom, refreshHostStatus } from "~/state/hostStatus";
import { serverEnvironment } from "~/state/server";
import { useResearchLocale } from "../i18n";

// Load and quota numbers are noise until they are high enough to act on.
const BUSY_PERCENT = 80;

function MachineStatus({ id, label }: { id: EnvironmentId; label: string }) {
  const ko = useResearchLocale() === "ko";
  const registry = useContext(RegistryContext);
  // Sample only this workspace's host. Fleet owns remote discovery.
  const source = hostStatusAtom(id, { local: true });
  const response = useAtomValue(source);
  useLiveRefresh(() => refreshHostStatus(registry, source), {
    key: "workspace-host:" + id,
    intervalMs: HOST_STATUS_REFRESH_MS,
  });
  const metrics = AsyncResult.isSuccess(response)
    ? response.value.hosts.find((h) => h.host === null && h.reachability === "ok" && !h.lastKnown)
        ?.metrics
    : undefined;
  const cpu = metrics ? cpuPercent(metrics) : null;
  const memory = metrics ? memoryPercent(metrics) : null;
  const providers = useAtomValue(serverEnvironment.providersValueAtom(id));
  const quotas = metrics
    ? usageAccounts(metrics, providers).flatMap((q) =>
        q.limits && !q.limits.unavailable && q.limits.windows.length
          ? [{ ...q, limits: q.limits }]
          : [],
      )
    : [];
  const busy = (value: number | null) => value !== null && value >= BUSY_PERCENT;
  return (
    <footer className="@container/status flex h-7 shrink-0 items-center justify-between gap-4 overflow-hidden border-t border-border/70 bg-sidebar/50 px-4 text-2xs text-muted-foreground tabular-nums">
      <Link to="/fleet" className="flex min-w-0 items-center gap-3 hover:text-foreground">
        <span className="flex min-w-0 items-center gap-1.5">
          <MonitorIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        {busy(cpu) ? (
          <span className="hidden shrink-0 text-warning-foreground @xs/status:inline">
            CPU {Math.round(cpu ?? 0)}%
          </span>
        ) : null}
        {busy(memory) ? (
          <span className="hidden shrink-0 text-warning-foreground @sm/status:inline">
            {ko ? "메모리" : "Memory"} {Math.round(memory ?? 0)}%
          </span>
        ) : null}
      </Link>
      <WorkspaceUsage id={id}>
        <span className="flex items-center gap-1.5">
          <GaugeIcon aria-hidden className="size-3.5" />
          {ko ? "사용량" : "Usage"}
        </span>
        {quotas
          .filter((q) => q.limits.windows.some((w) => busy(w.usedPercent)))
          .slice(0, 2)
          .map((q) => {
            const window = q.limits.windows.toSorted((a, b) => b.usedPercent - a.usedPercent)[0];
            if (!window || !busy(window.usedPercent)) return null;
            const period = periodLabel(window, ko);
            return (
              <span
                className="hidden max-w-40 truncate text-warning-foreground @xl/status:block"
                key={q.instanceId}
              >
                {q.displayName ?? q.instanceId} {period} {Math.round(window.usedPercent)}%
              </span>
            );
          })}
      </WorkspaceUsage>
    </footer>
  );
}
export function WorkspaceStatus({ environmentId }: { environmentId: EnvironmentId | null }) {
  const small = useMediaQuery("max-md");
  const summary = useFleetSummary();
  const machine = summary.machines.find((m) => m.environmentId === environmentId);
  if (small || !machine) return null;
  return <MachineStatus id={machine.environmentId} label={machine.label} />;
}
