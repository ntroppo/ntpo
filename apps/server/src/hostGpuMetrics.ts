// @effect-diagnostics nodeBuiltinImport:off globalTimers:off -- one cached promise outside the Effect runtime, with its own deadline.
import * as NodeChildProcess from "node:child_process";
import type { HostGpuMetric } from "@ntpo/contracts";
import * as Context from "effect/Context";

const GPU_PROBE_TIMEOUT_MS = 1_500;
const GPU_CACHE_MS = 10_000;

const NVIDIA_SMI_ARGS = [
  "--query-gpu=index,name,utilization.gpu,memory.used,memory.total,temperature.gpu",
  "--format=csv,noheader,nounits",
];

/** Undefined for `[N/A]`, `[Not Supported]`, an empty cell and anything else not a number. */
function finiteCell(cell: string | undefined): number | undefined {
  if (cell === undefined || cell === "") return undefined;
  const value = Number(cell);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * One entry per readable row, with or without the leading index column. A row without a load
 * reading is skipped; one without memory readings (unified memory) is kept without them.
 */
export function parseNvidiaSmiCsv(stdout: string): ReadonlyArray<HostGpuMetric> {
  return stdout.split(/\r?\n/).flatMap((line): ReadonlyArray<HostGpuMetric> => {
    const cells = line.split(",").map((cell) => cell.trim());
    if (cells.length < 5) return [];
    // Counted from the end, so a comma inside the product name cannot shift the readings.
    const [utilization, used, total, temperature] = cells.slice(-4).map(finiteCell);
    const indexed = cells.length > 5 && /^\d+$/u.test(cells[0] ?? "");
    const name = cells.slice(indexed ? 1 : 0, -4).join(", ");
    if (name === "" || utilization === undefined || utilization < 0) return [];
    const memory =
      used !== undefined && total !== undefined && used >= 0 && total > 0
        ? { memoryUsedMiB: used, memoryTotalMiB: total }
        : {};
    return [
      {
        ...(indexed ? { index: Number(cells[0]) } : {}),
        name,
        utilizationPct: utilization,
        ...memory,
        ...(temperature === undefined ? {} : { temperatureC: temperature }),
      },
    ];
  });
}

export type HostGpuMetricsReader = () => Promise<ReadonlyArray<HostGpuMetric> | undefined>;

function runNvidiaSmi(): Promise<string> {
  return new Promise((resolve, reject) => {
    NodeChildProcess.execFile(
      "nvidia-smi",
      NVIDIA_SMI_ARGS,
      {
        encoding: "utf8",
        timeout: GPU_PROBE_TIMEOUT_MS,
        killSignal: "SIGKILL",
        maxBuffer: 256 * 1024,
        windowsHide: true,
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}

/**
 * Callers within the cache window share one probe, and a missing GPU is cached like a reading.
 * The deadline does not wait for the process: `nvidia-smi` stuck in a wedged driver ignores
 * SIGKILL. While one is stuck no other is started, so polling cannot pile them up.
 */
export function makeHostGpuMetricsReader(
  run: () => Promise<string>,
  now: () => number = () => performance.now(),
): HostGpuMetricsReader {
  let cached: { readonly at: number; readonly value: ReturnType<HostGpuMetricsReader> } | undefined;
  let running = false;

  const probe: HostGpuMetricsReader = () => {
    if (running) return Promise.resolve(undefined);
    running = true;
    return new Promise((resolve) => {
      const deadline = setTimeout(() => resolve(undefined), GPU_PROBE_TIMEOUT_MS);
      deadline.unref();
      void new Promise<string>((settle) => settle(run()))
        .then((stdout) => {
          const gpus = parseNvidiaSmiCsv(stdout);
          resolve(gpus.length > 0 ? gpus : undefined);
        })
        .catch(() => resolve(undefined))
        .finally(() => {
          running = false;
          clearTimeout(deadline);
        });
    });
  };

  return () => {
    const at = now();
    if (cached === undefined || at - cached.at >= GPU_CACHE_MS) cached = { at, value: probe() };
    return cached.value;
  };
}

/** This machine's GPUs, or undefined when there are none to report. Never rejects. */
export const readHostGpuMetrics = makeHostGpuMetricsReader(runNvidiaSmi);

/** Host status reads GPUs through this, so its tests do not depend on the machine running them. */
export const HostGpuProbe = Context.Reference<HostGpuMetricsReader>("ntpo/hostGpuMetrics/Probe", {
  defaultValue: () => readHostGpuMetrics,
});
