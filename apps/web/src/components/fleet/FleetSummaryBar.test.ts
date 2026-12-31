import { ProviderDriverKind } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  formatQuotaWindowLabel,
  quotaTicks,
  summaryQuotas,
  summaryWindows,
} from "./FleetSummaryBar";
import type { FleetQuotaRow } from "./fleetTelemetry";

function row(key: string, driver: string, label: string, peak: number): FleetQuotaRow {
  return {
    key,
    driver: ProviderDriverKind.make(driver),
    label,
    host: key,
    windows: [{ id: "weekly", label: "Weekly", usedPercent: peak }],
    peak,
  };
}

describe("summaryQuotas", () => {
  it("collapses duplicate provider labels across hosts and keeps the highest usage", () => {
    const result = summaryQuotas([
      row("host-a", "codex", "Codex", 78),
      row("host-b", "codex", "codex ", 64),
    ]);
    expect(result.map((q) => [q.label, q.peak])).toEqual([["Codex", 78]]);
  });

  it("keeps room for other providers when multiple hosts share the same provider label", () => {
    const result = summaryQuotas(
      [
        row("host-a", "codex", "Codex", 78),
        row("host-b", "codex", "Codex", 78),
        row("host-a", "claudeAgent", "Claude", 42),
      ],
      2,
    );
    expect(result.map((q) => [q.label, q.peak])).toEqual([
      ["Codex", 78],
      ["Claude", 42],
    ]);
  });

  it("keeps distinct display labels for the same driver separate", () => {
    const result = summaryQuotas(
      [row("host-a", "codex", "Codex Work", 80), row("host-b", "codex", "Codex Personal", 35)],
      2,
    );
    expect(result.map((q) => q.label)).toEqual(["Codex Work", "Codex Personal"]);
  });
});

describe("quota meter", () => {
  const window = (label: string, usedPercent: number) => ({ id: label, label, usedPercent });

  it("reads the weekly limit even when other limits are fuller", () => {
    const labels = (...windows: ReturnType<typeof window>[]) =>
      summaryWindows(windows).map(({ label }) => label);
    expect(labels(window("Session", 97), window("Opus", 60), window("Weekly", 20))).toEqual([
      "Weekly",
      "Session",
    ]);
    expect(labels(window("Monthly", 30))).toEqual(["Monthly"]);
    expect(labels()).toEqual([]);
  });

  it("lights ticks for the used share, and at least one for any use", () => {
    expect([0, 1, 18, 42, 74, 100, 130].map(quotaTicks)).toEqual([0, 1, 2, 4, 7, 10, 10]);
  });
});

describe("formatQuotaWindowLabel", () => {
  it("localizes known quota windows in Korean and preserves English or unknown labels", () => {
    expect(formatQuotaWindowLabel("Weekly", true)).toBe("주간");
    expect(formatQuotaWindowLabel("Session", true)).toBe("5h");
    expect(formatQuotaWindowLabel("Weekly", false)).toBe("Weekly");
    expect(formatQuotaWindowLabel("Session", false)).toBe("Session");
    expect(formatQuotaWindowLabel("Daily", true)).toBe("Daily");
  });
});
