import { describe, expect, it } from "vite-plus/test";
import { buildGuardrailSnippet, withGuardrail } from "./StudyGuardrailHelper";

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

  it("sends only the limit when the guardrail is the study's primary metric", () => {
    const line = buildGuardrailSnippet({
      metric: "accuracy",
      unit: "%",
      operator: ">=",
      threshold: "95",
      primaryMetric: "accuracy",
    });
    expect(line).toBe(
      `echo 'NTPO_METRICS_JSON:{"guardrails":{"accuracy":{"operator":">=","threshold":95}}}'`,
    );
  });

  it("drops backslashes that sh echo would expand and rejects the reserved name metric", () => {
    const input = { unit: "a\\nb", operator: "<=", threshold: "1" } as const;
    expect(buildGuardrailSnippet({ ...input, metric: "mem" })).toContain('"unit":"anb"');
    expect(buildGuardrailSnippet({ ...input, metric: "metric" })).toBeNull();
    expect(buildGuardrailSnippet({ ...input, metric: "정확도" })).toBeNull();
  });

  it("keeps the measuring command last so repeats and exit codes still read it", () => {
    expect(withGuardrail("./bench.sh", "echo 'x'")).toBe("echo 'x'\n./bench.sh");
    expect(withGuardrail("  ", "echo 'x'")).toBe("echo 'x'");
  });
});
