import { useGT } from "gt-react";
import type { ResourceTelemetryAggregate } from "@ntpo/contracts";
import { cn } from "../../lib/utils";
import { formatBytes } from "../../lib/formatBytes";

function formatRate(value: number): string {
  return `${formatBytes(value)}/s`;
}

export function AggregateCard({
  label,
  accentClass,
  aggregate,
}: {
  label: string;
  accentClass: string;
  aggregate: ResourceTelemetryAggregate | null;
}) {
  const gt = useGT();
  return (
    <div className="relative overflow-hidden border-t border-border/60 px-4 py-4 first:border-t-0 md:border-t-0 md:border-l md:first:border-l-0 sm:px-5">
      <span className={cn("absolute inset-x-5 top-0 h-0.5 rounded-full opacity-75", accentClass)} />
      <div className="flex items-center justify-between gap-3">
        <div className="text-3xs font-semibold uppercase tracking-widest text-muted-foreground/75">
          {label}
        </div>
        <div className="rounded-md bg-muted/55 px-1.5 py-0.5 font-mono text-3xs tabular-nums text-muted-foreground/70">
          {aggregate
            ? gt("{count, plural, one {{count} process} other {{count} processes}}", {
                count: aggregate.processCount,
              })
            : gt("Unavailable")}
        </div>
      </div>
      <div className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2.5">
        <MetricPair
          label="CPU"
          value={aggregate ? `${aggregate.currentCpuPercent.toFixed(1)}%` : gt("Unavailable")}
        />
        <MetricPair
          label={gt("Memory")}
          value={aggregate ? formatBytes(aggregate.currentRssBytes) : gt("Unavailable")}
        />
        <MetricPair
          label={gt("Read")}
          value={aggregate ? formatRate(aggregate.ioReadBytesPerSecond) : gt("Unavailable")}
        />
        <MetricPair
          label={gt("Write")}
          value={aggregate ? formatRate(aggregate.ioWriteBytesPerSecond) : gt("Unavailable")}
        />
      </div>
    </div>
  );
}

function MetricPair({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-3xs font-semibold uppercase tracking-widest text-muted-foreground/45 dark:text-muted-foreground/60">
        {label}
      </div>
      <div className="truncate font-mono text-xs font-medium tabular-nums text-foreground/90">
        {value}
      </div>
    </div>
  );
}
