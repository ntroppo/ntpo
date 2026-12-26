import { describe, expect, it } from "vite-plus/test";
import { buildChatVisualizationInstructions } from "./chatVisualizationInstructions.ts";

const CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES = 4_000;

describe("buildChatVisualizationInstructions", () => {
  it("returns null when visualization mode is off", () => {
    expect(buildChatVisualizationInstructions("off")).toBeNull();
  });

  it("returns distinct smart and report instructions listing all supported blocks under Codex byte cap", () => {
    const smart = buildChatVisualizationInstructions("smart");
    const report = buildChatVisualizationInstructions("report");

    expect(smart).not.toBeNull();
    expect(report).not.toBeNull();
    expect(smart).not.toBe(report);

    for (const text of [smart ?? "", report ?? ""]) {
      expect(text).toContain("ntpo-metrics");
      expect(text).toContain("ntpo-chart");
      expect(text).toContain("compare");
      expect(text).toContain("mermaid");
      expect(text).toContain("ntpo-svg");
      expect(text).toContain("at most 1 key element in steel blue");
      expect(text).toContain("ntpo-monitor");
      expect(text).toContain('"actions":[{"label":');
      expect(Buffer.byteLength(text, "utf8")).toBeLessThan(
        CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES,
      );
    }
  });
});
