import { describe, expect, it } from "vite-plus/test";
import { roundMeasure, summarizeValues } from "./PlotStatsStrip";

describe("summarizeValues", () => {
  it("computes count, min, odd/even median, mean, sample SD, and max", () => {
    const odd = summarizeValues([10, 2, 8, 4, 6]);
    expect(odd).not.toBeNull();
    expect(odd!.count).toBe(5);
    expect(odd!.min).toBe(2);
    expect(odd!.median).toBe(6);
    expect(odd!.mean).toBe(6);
    expect(odd!.stdDev).toBeCloseTo(Math.sqrt(10), 6);
    expect(odd!.max).toBe(10);

    const even = summarizeValues([1, 2, 3, 4]);
    expect(even!.median).toBe(2.5);
    expect(even!.mean).toBe(2.5);
  });

  it("handles single values and empty/non-finite inputs", () => {
    expect(summarizeValues([])).toBeNull();
    expect(summarizeValues([Number.NaN, Number.POSITIVE_INFINITY])).toBeNull();
    const single = summarizeValues([42]);
    expect(single).toEqual({ count: 1, min: 42, median: 42, mean: 42, stdDev: null, max: 42 });
  });
});

describe("roundMeasure", () => {
  it("never rounds away digits before the decimal point", () => {
    expect(roundMeasure(1_234_567, 5)).toBe(1_234_567);
    expect(roundMeasure(-1234.5, 3)).toBe(-1234);
    expect(roundMeasure(1e12, 5)).toBe(1e12);
    expect(roundMeasure(0.123456789, 5)).toBe(0.12346);
  });
});
