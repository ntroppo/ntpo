import type { ServerEventLoopStall } from "@ntpo/contracts";

export interface HostFreezeNotice {
  readonly title: string;
  readonly description: string;
}

export function hostFreezeNotice(
  hostLabel: string,
  stall: ServerEventLoopStall | undefined,
): HostFreezeNotice | null {
  if (stall === undefined) return null;
  const { loadAverage, cpuCount } = stall;
  return {
    title: `${hostLabel} froze for ${Math.round(stall.durationMs / 1000)}s`,
    description:
      loadAverage !== undefined && loadAverage > cpuCount
        ? `Its CPU is overloaded (load ${Math.round(loadAverage)} on ${cpuCount} cores).`
        : `ntpo on ${hostLabel} was too busy to answer.`,
  };
}
