import { assert, it } from "@effect/vitest";
import { recommendNextSamples, type SampleGroup } from "./samplePower.ts";

const recommend = (
  currentSamples: number,
  [beforeMean, beforeSd]: readonly [number | null, number | null],
  [afterMean, afterSd]: readonly [number | null, number | null],
) =>
  recommendNextSamples({
    currentSamples,
    baseline: { mean: beforeMean, stdDev: beforeSd, n: currentSamples },
    condition: { mean: afterMean, stdDev: afterSd, n: currentSamples },
  });

it("matches published two-sample t-test sizes for 80% power", () => {
  // Cohen's d = 1 needs 17 per group, and d = 1.8 needs 6.
  const large = recommend(5, [12, 1], [11, 1]);
  assert.deepStrictEqual([large.nextSamples, large.basis], [17, "variance"]);
  assert.closeTo(large.estimatedConfidence ?? 0, 0.807, 0.01);
  assert.equal(recommend(3, [12, 2], [8.4, 2]).nextSamples, 6);
});

it("asks for only two more samples when the spread is small", () => {
  const tight = recommend(5, [100, 1], [95, 1]);
  assert.deepStrictEqual([tight.nextSamples, tight.basis], [7, "variance"]);
  assert.isAbove(tight.estimatedConfidence ?? 0, 0.99);
});

it("stops at 20 samples and reports the low power that remains", () => {
  const noisy = recommend(3, [12, 2], [11, 2]);
  assert.deepStrictEqual([noisy.nextSamples, noisy.basis], [20, "variance"]);
  assert.closeTo(noisy.estimatedConfidence ?? 0, 0.338, 0.02);
  assert.equal(recommend(19, [100, 1], [90, 1]).nextSamples, 20);
});

it("uses both spreads and does not depend on the direction of the effect", () => {
  const forward = recommend(3, [100, 1], [97, 3]);
  assert.deepStrictEqual(forward, recommend(3, [97, 3], [100, 1]));
  assert.isAbove(forward.nextSamples, recommend(3, [100, 1], [97, 1]).nextSamples);
});

it("keeps the fixed ladder when the statistics cannot support an estimate", () => {
  const ladder = (nextSamples: number) => ({ nextSamples, basis: "fallback" as const });
  for (const [current, next] of [
    [1, 3],
    [2, 5],
    [3, 6],
    [8, 16],
    [12, 20],
  ] as const)
    assert.deepStrictEqual(recommendNextSamples({ currentSamples: current }), ladder(next));

  const unusable: ReadonlyArray<
    readonly [
      string,
      readonly [number | null, number | null],
      readonly [number | null, number | null],
    ]
  > = [
    ["zero effect", [12, 2], [12, 2]],
    ["averaging error", [0.1, 0.01], [0.1 + 1e-17, 0.01]],
    ["missing mean", [null, 2], [11, 2]],
    ["missing spread", [12, null], [11, 2]],
    ["zero spread", [12, 0], [11, 0]],
    ["non-finite mean", [Number.NaN, 2], [11, 2]],
    ["non-finite spread", [12, Number.POSITIVE_INFINITY], [11, 2]],
  ];
  for (const [name, before, after] of unusable)
    assert.deepStrictEqual(recommend(3, before, after), ladder(6), name);
});

it("ignores spread measured inside a run instead of between repetitions", () => {
  const group = (mean: number, n: number): SampleGroup => ({ mean, stdDev: 2, n });
  for (const [currentSamples, n, next] of [
    [1, 3, 3],
    [2, 6, 5],
  ] as const)
    assert.deepStrictEqual(
      recommendNextSamples({
        currentSamples,
        baseline: group(12, n),
        condition: group(11, n),
      }),
      { nextSamples: next, basis: "fallback" },
    );
});
