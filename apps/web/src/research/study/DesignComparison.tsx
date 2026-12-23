import { ChartNoAxesColumnIcon, LayersIcon } from "~/components/solar";
import { cn } from "~/lib/utils";

// The middle row is the gap between the conditions. Each branch reaches half
// a single-line condition into the adjacent row, even when the other row grows.
function Connector({ reverse = false }: { reverse?: boolean }) {
  return (
    <svg
      viewBox="0 16 100 48"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={cn(
        "row-start-3 -my-4 h-[calc(100%+2rem)] w-full overflow-visible",
        reverse ? "col-start-4 -scale-x-100" : "col-start-2",
      )}
      fill="none"
      strokeWidth="1.25"
    >
      <path
        d="M0 40H20C60 40 35 16 78 16H100"
        stroke="currentColor"
        className="text-muted-foreground"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d="M20 40C60 40 35 64 78 64H100"
        stroke="currentColor"
        className="text-info-foreground"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

// Show the distinguishing arguments, keeping the complete commands in plan review.
function conditions(left: string, right: string) {
  const a = left.split(/\s+/u);
  const b = right.split(/\s+/u);
  let index = 0;
  while (index < a.length - 1 && index < b.length - 1 && a[index] === b[index]) index++;
  return [a.slice(index).join(" "), b.slice(index).join(" ")] as const;
}

export function DesignComparison({
  baseline,
  experiment,
  metric,
  ko,
}: {
  baseline: string;
  experiment: string;
  metric: string;
  ko: boolean;
}) {
  if (!baseline || !experiment || baseline === experiment || !metric) return null;
  const [a, b] = conditions(baseline, experiment);
  const label = ko ? "비교 조건" : "Conditions";
  const names = ko ? (["기준선", "실험"] as const) : (["Baseline", "Experiment"] as const);
  const condition =
    "col-start-3 min-h-8 min-w-[min(6rem,34cqw)] content-center rounded-md border px-2 py-1 font-medium text-pretty @lg/design:min-w-32";
  return (
    <div
      role="img"
      aria-label={label + ": " + names[0] + " " + a + " / " + names[1] + " " + b + " → " + metric}
      className="mt-5 text-sm"
    >
      <div className="mx-auto grid max-w-[35rem] grid-cols-[1.2fr_0.42fr_fit-content(43%)_0.42fr_1.2fr] grid-rows-[auto_auto_minmax(1rem,auto)_auto_auto] items-center gap-x-1 text-center wrap-anywhere break-keep @sm/design:gap-x-2 @lg/design:grid-cols-[1.2fr_1fr_fit-content(52%)_1fr_1.2fr]">
        <span className="col-start-3 row-start-1 pb-1 text-meta text-muted-foreground">
          {names[0]}
        </span>
        <bdi dir="ltr" className={cn(condition, "row-start-2 bg-background")}>
          {a}
        </bdi>
        <div className="row-start-3 -my-8 flex min-w-0 flex-col items-center gap-1 text-muted-foreground">
          <LayersIcon aria-hidden className="size-5" />
          <span>{label}</span>
        </div>
        <Connector />
        <bdi dir="ltr" className={cn(condition, "row-start-4 border-info/50 text-info-foreground")}>
          {b}
        </bdi>
        <span className="col-start-3 row-start-5 pt-1 text-meta text-info-foreground">
          {names[1]}
        </span>
        <Connector reverse />
        <div className="col-start-5 row-start-3 -my-8 flex min-w-0 flex-col items-center gap-1 text-muted-foreground">
          <ChartNoAxesColumnIcon aria-hidden className="size-5" />
          <span>{metric}</span>
        </div>
      </div>
    </div>
  );
}
