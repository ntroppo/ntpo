import { describe, expect, it } from "vite-plus/test";
import { estimateRemainingMs, formatCompactDuration } from "./LiveRunMonitor";

describe("estimateRemainingMs", () => {
  it("computes pace and remaining time for active partial runs", () => {
    const est = estimateRemainingMs(30_000, 3, 5);
    expect(est).toEqual({ perSampleMs: 10_000, remainingMs: 20_000 });
  });

  it("returns null for unstarted, completed, or invalid progress", () => {
    expect(estimateRemainingMs(10_000, 0, 5)).toBeNull();
    expect(estimateRemainingMs(10_000, 5, 5)).toBeNull();
    expect(estimateRemainingMs(10_000, 6, 5)).toBeNull();
    expect(estimateRemainingMs(0, 2, 5)).toBeNull();
    expect(estimateRemainingMs(-500, 2, 5)).toBeNull();
  });
});

describe("formatCompactDuration", () => {
  it("formats sub-second, seconds, minutes, and hours in Korean and English", () => {
    expect(formatCompactDuration(400, true)).toBe("<1초");
    expect(formatCompactDuration(400, false)).toBe("<1s");
    expect(formatCompactDuration(12_000, true)).toBe("12초");
    expect(formatCompactDuration(12_000, false)).toBe("12s");
    expect(formatCompactDuration(84_000, true)).toBe("1분 24초");
    expect(formatCompactDuration(84_000, false)).toBe("1m 24s");
    expect(formatCompactDuration(120_000, true)).toBe("2분");
    expect(formatCompactDuration(3_900_000, true)).toBe("1시간 5분");
    expect(formatCompactDuration(3_900_000, false)).toBe("1h 5m");
  });
});
