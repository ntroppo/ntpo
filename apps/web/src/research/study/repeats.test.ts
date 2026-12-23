import { describe, expect, it } from "vite-plus/test";
import { originalCommands, repeatMeasurement } from "./repeats";

describe("approved measurement batches", () => {
  it("does not change ordinary commands and refuses nested or invalid batches", () => {
    expect(repeatMeasurement("echo metric=2", "metric", 1)).toBe("echo metric=2");
    expect(repeatMeasurement("echo metric=2", "metric", 999)).toBeNull();
    expect(repeatMeasurement("echo metric=2", "bad key", 2)).toBeNull();
    expect(repeatMeasurement("a".repeat(1999), "x", 3)).toBeNull();
    const batch = repeatMeasurement("echo metric=2", "metric", 3) ?? "";

    expect(repeatMeasurement(batch, "metric", 3)).toBeNull();
  });

  it("restores original commands and retains tampered input literally", () => {
    const cmd = "printf 'metric=3'";
    const batch = repeatMeasurement(cmd, "metric", 5) ?? "";
    const study = {
      baselineCommand: batch,
      experimentCommand: batch,
      followUpCommand: null,
      metric: "metric",
    };
    expect(originalCommands(study)).toEqual({
      baselineCommand: cmd,
      experimentCommand: cmd,
      followUpCommand: "",
      samples: "5",
    });
    expect(
      originalCommands({ ...study, experimentCommand: batch + "; echo different" }).samples,
    ).toBe("1");
  });
});
