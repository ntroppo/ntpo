import { describe, expect, it } from "vite-plus/test";
import { computeWelchComparison, formatPValue, formatWelchP } from "./studyInference";

describe("computeWelchComparison", () => {
  it("returns p = 1 and negligible effect for equal means", () => {
    const res = computeWelchComparison(
      { mean: 100, stdDev: 5, n: 6 },
      { mean: 100, stdDev: 5, n: 6 },
    );
    expect(res).not.toBeNull();
    expect(res!.pValue).toBeCloseTo(1, 6);
    expect(res!.tStat).toBeCloseTo(0, 6);
    expect(res!.ciLow).toBeLessThan(0);
    expect(res!.ciHigh).toBeGreaterThan(0);
    expect(res!.hedgesG).toBeCloseTo(0, 6);
    expect(res!.magnitude).toBe("negligible");
    expect(res!.smallSample).toBe(false);
  });

  it("detects a strong large effect with df and 95% CI matching Welch formula", () => {
    const res = computeWelchComparison(
      { mean: 100, stdDev: 4, n: 5 },
      { mean: 80, stdDev: 3, n: 5 },
    );
    expect(res).not.toBeNull();
    expect(res!.df).toBeCloseTo(7.417, 2);
    expect(res!.tStat).toBeCloseTo(-8.944, 2);
    expect(res!.pValue).toBeLessThan(0.001);
    expect(formatPValue(res!.pValue)).toBe("< 0.001");
    expect(res!.ciHigh).toBeLessThan(0);
    expect(Math.abs(res!.hedgesG!)).toBeGreaterThan(4);
    expect(res!.magnitude).toBe("large");
  });

  it("matches textbook two-tailed t-test p-value and 95% CI for df=18", () => {
    const res = computeWelchComparison(
      { mean: 100, stdDev: 10, n: 10 },
      { mean: 90, stdDev: 10, n: 10 },
    );
    expect(res).not.toBeNull();
    expect(res!.df).toBeCloseTo(18, 4);
    expect(res!.tStat).toBeCloseTo(-2.2360679, 4);
    expect(res!.pValue).toBeCloseTo(0.0382, 3);
    expect(res!.ciLow).toBeCloseTo(-19.396, 1);
    expect(res!.ciHigh).toBeCloseTo(-0.604, 1);
  });

  it("handles zero variance, small-sample flag, and insufficient n cleanly", () => {
    expect(
      computeWelchComparison({ mean: 10, stdDev: 1, n: 1 }, { mean: 8, stdDev: 1, n: 5 }),
    ).toBeNull();
    expect(
      computeWelchComparison({ mean: 10, stdDev: null, n: 5 }, { mean: 8, stdDev: 1, n: 5 }),
    ).toBeNull();

    const sameZero = computeWelchComparison(
      { mean: 10, stdDev: 0, n: 3 },
      { mean: 10, stdDev: 0, n: 3 },
    );
    expect(sameZero).toMatchObject({ pValue: 1, tStat: 0, hedgesG: 0, smallSample: true });

    const diffZero = computeWelchComparison(
      { mean: 10, stdDev: 0, n: 3 },
      { mean: 8, stdDev: 0, n: 3 },
    );
    expect(diffZero).toMatchObject({ pValue: 0, tStat: null, hedgesG: null, smallSample: true });
  });

  it("treats rounding error in repeated constants as an exact tie", () => {
    // 0.1 averaged over 3 and 6 repeats differs by one ulp with a matching spread.
    const res = computeWelchComparison(
      { mean: 0.10000000000000002, stdDev: 1.7e-17, n: 3 },
      { mean: 0.09999999999999999, stdDev: 1.52e-17, n: 6 },
    );
    expect(res).toMatchObject({ diff: 0, pValue: 1, hedgesG: 0, magnitude: "negligible" });
  });

  it("returns null for sample counts and spreads it cannot compute", () => {
    const ok = { mean: 5, stdDev: 1, n: 5 };
    for (const bad of [
      { n: Number.NaN },
      { n: Number.POSITIVE_INFINITY },
      { stdDev: -1 },
      { stdDev: Number.NaN },
      { stdDev: 1e200 },
      { mean: Number.POSITIVE_INFINITY },
    ])
      expect(computeWelchComparison({ ...ok, ...bad }, ok)).toBeNull();
  });

  it("keeps Welch degrees of freedom independent of the metric's scale", () => {
    const at = (k: number) =>
      computeWelchComparison(
        { mean: 10 * k, stdDev: k, n: 5 },
        { mean: 12 * k, stdDev: 3 * k, n: 3 },
      );
    const df = at(1)!.df;
    expect(df).toBeLessThan(6);
    for (const k of [1e-100, 1e90]) {
      expect(at(k)!.df).toBeCloseTo(df, 6);
      expect(at(k)!.pValue).toBeCloseTo(at(1)!.pValue, 6);
    }
  });
});

describe("formatPValue", () => {
  it("formats threshold edges and rejects values outside 0 to 1", () => {
    expect([0, 0.000999, 0.001, 0.00999, 0.01, 1].map(formatPValue)).toEqual([
      "< 0.001",
      "< 0.001",
      "0.001",
      "0.010",
      "0.01",
      "1.00",
    ]);
    for (const p of [-0.1, 1.5, Number.NaN]) expect(formatWelchP(p)).toBe("Welch p = -");
  });
});
