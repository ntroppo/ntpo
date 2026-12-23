import { describe, expect, it } from "vite-plus/test";
import { buildGuardrailSnippet } from "./StudyGuardrailHelper";

describe("buildGuardrailSnippet", () => {
  it("emits a valid NTPO_METRICS_JSON line matching the server parser format", () => {
    const line = buildGuardrailSnippet({
      metric: "accuracy",
      unit: "%",
      operator: ">=",
      threshold: "95",
      sampleValue: 96.4,
    });
    expect(line).not.toBeNull();
    const match = /^echo 'NTPO_METRICS_JSON:(\{.*\})'$/u.exec(line!);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]!) as {
      metrics: Record<string, { value: number; unit?: string }>;
      guardrails: Record<string, { operator: string; threshold: number }>;
    };
    expect(parsed.metrics.accuracy).toEqual({ value: 96.4, unit: "%" });
    expect(parsed.guardrails.accuracy).toEqual({ operator: ">=", threshold: 95 });
  });

  it("strips unsafe quote characters from unit and supports <= thresholds", () => {
    const line = buildGuardrailSnippet({
      metric: "mem_mb",
      unit: "MB'\"<>",
      operator: "<=",
      threshold: "512",
    });
    expect(line).toContain('"unit":"MB"');
    expect(line).toContain('"operator":"<="');
    expect(line).toContain('"threshold":512');
  });

  it("rejects invalid metric keys and non-numeric thresholds", () => {
    expect(
      buildGuardrailSnippet({ metric: "9bad", unit: "%", operator: ">=", threshold: "95" }),
    ).toBeNull();
    expect(
      buildGuardrailSnippet({ metric: "acc", unit: "%", operator: ">=", threshold: "abc" }),
    ).toBeNull();
    expect(
      buildGuardrailSnippet({ metric: "acc", unit: "%", operator: ">=", threshold: "" }),
    ).toBeNull();
  });
});
