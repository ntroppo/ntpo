import { expect, it } from "vite-plus/test";
import { formatSampleInterval } from "./ResourceTelemetryDiagnostics.logic";

it("distinguishes on-demand sampling from an active interval", () => {
  expect(formatSampleInterval(0, "en")).toBeNull();
  expect(formatSampleInterval(-1, "en")).toBeNull();
  expect(formatSampleInterval(250, "en")).toBe("250 ms");
  expect(formatSampleInterval(1_000, "en")).toBe("1 second");
});

it("formats the sampling interval in the UI language", () => {
  expect(formatSampleInterval(2_000, "ko")).toBe("2초");
  expect(formatSampleInterval(2_000, "de")).toBe("2 Sekunden");
});
