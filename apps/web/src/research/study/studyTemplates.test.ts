import { describe, expect, it } from "vite-plus/test";
import { STUDY_TEMPLATES } from "./studyTemplates";

describe("STUDY_TEMPLATES", () => {
  it("provides four complete presets with valid starter metrics JSON", () => {
    expect(STUDY_TEMPLATES).toHaveLength(4);
    for (const tpl of STUDY_TEMPLATES) {
      expect(tpl.metric.trim().length).toBeGreaterThan(0);
      expect(tpl.metricUnit.trim().length).toBeGreaterThan(0);
      expect(Number(tpl.samples)).toBeGreaterThanOrEqual(1);
      expect(Number(tpl.samples)).toBeLessThanOrEqual(20);
      expect(tpl.baselineCommand.trim().length).toBeGreaterThan(0);
      expect(tpl.experimentCommand.trim().length).toBeGreaterThan(0);
      expect(tpl.summaryKo).not.toContain("—");
      expect(tpl.summaryEn).not.toContain("—");
    }
    const latency = STUDY_TEMPLATES.find((t) => t.id === "latency")!;
    const match = /NTPO_METRICS_JSON:\s*(\{.*\})/u.exec(latency.experimentCommand);
    expect(match?.[1]).toBeTruthy();
    const parsed = JSON.parse(match![1]!) as {
      metrics: Record<string, unknown>;
      guardrails: Record<string, unknown>;
    };
    expect(parsed.metrics["p95_ms"]).toBeDefined();
    expect(parsed.guardrails["accuracy"]).toBeDefined();
  });
});
