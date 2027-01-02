import { assert, it } from "@effect/vitest";
import { decideNext, type NextDecisionInput } from "./nextDecision.ts";
import type { MetricSampleStats } from "./studyChecks.ts";

const stats = (samples: ReadonlyArray<number>, value: number, stdDev: number) =>
  ({ value, unit: "ms", samples, stdDev, collector: "test" }) satisfies MetricSampleStats;

const noisy = {
  baselineStats: stats([10, 12, 14], 12, 2),
  conditionStats: stats([9, 11, 13], 11, 2),
};
// Cohen's d = 1.8, which needs 6 samples per command.
const clear = {
  baselineStats: stats([10, 12, 14], 12, 2),
  conditionStats: stats([6.4, 8.4, 10.4], 8.4, 2),
};
// Cohen's d = 3, which needs the two-sample minimum step.
const tight = {
  baselineStats: stats([11, 12, 13], 12, 1),
  conditionStats: stats([8, 9, 10], 9, 1),
};

const input = (
  measured: Partial<Pick<NextDecisionInput["evaluation"], "baselineStats" | "conditionStats">>,
  overrides: Partial<NextDecisionInput> = {},
): NextDecisionInput => ({
  locale: "en",
  runTargetId: "local-machine",
  conditionLabel: "smaller",
  conditionCommand: "echo median_ms=9",
  reserved: 100,
  remaining: 100_000,
  unit: "cpu_ms",
  currentSamples: 3,
  otherTarget: null,
  evaluation: {
    outcome: "completed",
    baseline: 12,
    condition: 11,
    followUp: null,
    spent: 900,
    overrun: false,
    checks: [],
    assessment: "inconclusive",
    exitCode: 0,
    ...measured,
  },
  ...overrides,
});

it("recommends a sample count from the measured spread and reserves CPU for it", () => {
  // Reserved CPU is spent * (next / current) * 1.2.
  for (const [measured, samples, amount] of [
    [tight, 5, 1800],
    [clear, 6, 2160],
    [noisy, 20, 7200],
  ] as const) {
    const option = decideNext(input(measured)).options[0];
    assert.equal(option?.samplesOverride, samples);
    assert.equal(option?.amount, amount);
    assert.equal(option?.conditionLabel, `smaller-n${samples}`);
    assert.include(option?.resourceImpact, String(amount));
    assert.isTrue(option?.recommended);
  }
});

it("states the estimated chance of confirming the difference in both languages", () => {
  const english = decideNext(input(noisy)).options[0];
  assert.include(english?.rationale, "20 samples per command have an estimated 33% chance");
  const korean = decideNext(input(noisy, { locale: "ko" })).options[0];
  assert.include(korean?.rationale, "20회 측정에서 차이를 확인할 확률은 약 33%");
});

it("keeps the fixed ladder and its rationale without usable statistics", () => {
  for (const [currentSamples, samples] of [
    [1, 3],
    [2, 5],
    [3, 6],
  ] as const) {
    const option = decideNext(input({}, { currentSamples })).options[0];
    assert.equal(option?.samplesOverride, samples);
    assert.equal(option?.amount, Math.ceil(900 * (samples / currentSamples) * 1.2));
    assert.include(option?.rationale, "within sample spread or tied");
  }
});

it("does not recommend a variance-based batch that the remaining CPU cannot cover", () => {
  const option = decideNext(input(noisy, { remaining: 5000 })).options[0];
  assert.equal(option?.samplesOverride, 20);
  assert.equal(option?.amount, 5000);
  assert.isFalse(option?.recommended);
});

it("projects CPU only for CPU budgets", () => {
  const option = decideNext(input(noisy, { unit: "runs", reserved: 1, remaining: 5 })).options[0];
  assert.equal(option?.samplesOverride, 20);
  assert.equal(option?.amount, 1);
});
