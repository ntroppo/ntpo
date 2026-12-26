import { describe, expect, it, vi } from "vite-plus/test";

import { makeHostGpuMetricsReader, parseNvidiaSmiCsv } from "./hostGpuMetrics.ts";

const ROW = "NVIDIA A100-SXM4-80GB, 92, 65741, 81920, 71\n";
const A100 = {
  name: "NVIDIA A100-SXM4-80GB",
  utilizationPct: 92,
  memoryUsedMiB: 65741,
  memoryTotalMiB: 81920,
  temperatureC: 71,
};

describe("parseNvidiaSmiCsv", () => {
  it("reads one GPU per row, on either line ending", () => {
    expect(parseNvidiaSmiCsv(`${ROW.trim()}\r\nTesla T4, 0, 3, 15360, 34\r\n`)).toEqual([
      A100,
      {
        name: "Tesla T4",
        utilizationPct: 0,
        memoryUsedMiB: 3,
        memoryTotalMiB: 15360,
        temperatureC: 34,
      },
    ]);
  });

  it.each(["[N/A]", "[Not Supported]", ""])("omits a temperature reported as %j", (cell) => {
    const { temperatureC: _, ...withoutTemperature } = A100;
    expect(parseNvidiaSmiCsv(ROW.replace("71", cell))).toEqual([withoutTemperature]);
  });

  it("keeps a comma in the product name out of the readings", () => {
    expect(parseNvidiaSmiCsv("Board, Rev 2, 10, 100, 200, 40")).toMatchObject([
      { name: "Board, Rev 2", utilizationPct: 10, memoryUsedMiB: 100, memoryTotalMiB: 200 },
    ]);
  });

  it("skips unreadable rows and keeps the rest", () => {
    const rows = [
      "NVIDIA GB10, 0, [N/A], [N/A], 35",
      "No devices were found",
      ", 1, 2, 3, 4",
      "Short, 1, 2",
      "Overflow, Infinity, 1, 2, 3",
      "Empty, 1, 0, 0, 3",
    ];
    expect(parseNvidiaSmiCsv([...rows, ROW].join("\n"))).toEqual([A100]);
    expect(parseNvidiaSmiCsv("")).toEqual([]);
  });
});

describe("makeHostGpuMetricsReader", () => {
  it("shares one probe per cache window, then reads again", async () => {
    let now = 0;
    const run = vi.fn(() => Promise.resolve(ROW));
    const read = makeHostGpuMetricsReader(run, () => now);
    expect(await Promise.all([read(), read()])).toEqual([[A100], [A100]]);
    now = 9_999;
    await read();
    expect(run).toHaveBeenCalledTimes(1);
    now = 10_000;
    await read();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["the command is missing", () => Promise.reject(new Error("spawn nvidia-smi ENOENT"))],
    ["no GPU is readable", () => Promise.resolve("No devices were found\n")],
    [
      "starting the command throws",
      () => {
        throw new Error("EAGAIN");
      },
    ],
  ])("answers undefined when %s", async (_, run) => {
    expect(await makeHostGpuMetricsReader(run)()).toBeUndefined();
  });

  it("gives up on a stuck command and starts no other until it exits", async () => {
    vi.useFakeTimers();
    using cleanup = new DisposableStack();
    cleanup.defer(() => vi.useRealTimers());
    let now = 0;
    const stuck = Promise.withResolvers<string>();
    const run = vi.fn(() => stuck.promise);
    const read = makeHostGpuMetricsReader(run, () => now);

    const first = read();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(await first).toBeUndefined();

    now = 10_000;
    expect(await read()).toBeUndefined();
    expect(run).toHaveBeenCalledTimes(1);

    stuck.resolve(ROW);
    await vi.advanceTimersByTimeAsync(0);
    now = 20_000;
    expect(await read()).toEqual([A100]);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
