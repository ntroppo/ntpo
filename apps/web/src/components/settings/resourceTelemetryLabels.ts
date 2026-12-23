import type {
  HostPowerThermalState,
  ResourceTelemetryProcessCategory,
  ResourceTelemetrySourceStatus,
} from "@ntpo/contracts";
import { msg } from "gt-react";

export function categoryLabel(category: ResourceTelemetryProcessCategory): string {
  switch (category) {
    case "server":
      return msg("Server");
    case "server-child":
      return msg("Backend child");
    case "provider-root":
      return msg("Provider");
    case "terminal-root":
      return msg("Terminal");
    case "electron-main":
      return msg("Electron main");
    case "electron-renderer":
      return msg("Renderer");
    case "electron-gpu":
      return "GPU";
    case "electron-utility":
      return msg("Electron utility");
    case "resource-monitor":
      return msg("Monitor");
    case "unknown-t3":
      return msg("ntpo process");
  }
}

export const SOURCE_STATUS_LABELS: Readonly<Record<ResourceTelemetrySourceStatus, string>> = {
  starting: msg("starting"),
  healthy: msg("healthy"),
  degraded: msg("degraded"),
  unavailable: msg("unavailable"),
  stopped: msg("stopped"),
};

export const THERMAL_STATE_LABELS: Readonly<Record<HostPowerThermalState, string>> = {
  unknown: msg("unknown"),
  nominal: msg("nominal"),
  fair: msg("fair"),
  serious: msg("serious"),
  critical: msg("critical"),
};
