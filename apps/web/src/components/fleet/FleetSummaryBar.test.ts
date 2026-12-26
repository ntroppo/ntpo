import { ProviderDriverKind, type DesktopTmuxPane } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import { formatQuotaWindowLabel, summaryPaneCounts, summaryQuotas } from "./FleetSummaryBar";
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

describe("summaryPaneCounts", () => {
  const pane = (key: string, agentState: DesktopTmuxPane["agentState"]): DesktopTmuxPane => ({
    key,
    session: "$1",
    name: key,
    window: 0,
    index: 0,
    command: "claude",
    attached: 0,
    dead: false,
    ...(agentState === undefined ? {} : { agentState }),
  });

  it("counts a pane once when two aliases reach the same server", () => {
    const panes = [pane("a", "waiting_input"), pane("b", "working")];
    expect(
      summaryPaneCounts([
        { kind: "list", panes },
        { kind: "list", panes: [...panes, pane("c", "working")] },
      ]),
    ).toEqual({ attention: 1, working: 2 });
  });

  it("keeps the last counts while a device is read again", () => {
    const panes = [pane("a", "waiting_input"), pane("b", "working")];
    expect(
      summaryPaneCounts([{ kind: "loading", refreshing: true, panes, failed: undefined }]),
    ).toEqual({ attention: 1, working: 1 });
  });

  it("counts nothing for a device that failed or was never read", () => {
    expect(
      summaryPaneCounts([
        { kind: "error", code: "timeout" },
        { kind: "loading", refreshing: false, panes: [], failed: "timeout" },
      ]),
    ).toEqual({ attention: 0, working: 0 });
  });
});

describe("formatQuotaWindowLabel", () => {
  it("localizes known quota windows in Korean and preserves English or unknown labels", () => {
    expect(formatQuotaWindowLabel("Weekly", true)).toBe("주간");
    expect(formatQuotaWindowLabel("Session", true)).toBe("세션");
    expect(formatQuotaWindowLabel("Weekly", false)).toBe("Weekly");
    expect(formatQuotaWindowLabel("Session", false)).toBe("Session");
    expect(formatQuotaWindowLabel("Daily", true)).toBe("Daily");
  });
});
