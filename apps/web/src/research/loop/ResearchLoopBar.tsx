import { Button } from "~/components/ui/button";
import type { ReactNode } from "react";
import { tr } from "../workbench/translations";
import type { ResearchLoopOrbit as Orbit } from "../../../../../packages/research-workbench-core/src/loop";
export const label = (o: Orbit) =>
  tr(
    o.nodes.find((n) => n.id === o.activeNodeId)?.label ??
      (o.destination.checkpointId ? "스냅샷" : "검토 완료"),
  );

type TrackOrbit = Pick<Orbit, "nodes" | "activeNodeId"> & Partial<Pick<Orbit, "intervention">>;
export function ResearchLoopBar({
  orbit: o,
  title,
  onJump,
  jumpLabel,
  controls,
  children,
  stages,
  compact = false,
}: {
  orbit: Pick<Orbit, "orbitState" | "execution" | "nodes" | "activeNodeId" | "roundLabel"> &
    TrackOrbit;
  title: string;
  onJump?: (() => void) | undefined;
  jumpLabel: string;
  controls?: ReactNode;
  children?: ReactNode;
  stages?: ReactNode;
  compact?: boolean;
}) {
  if (compact)
    return (
      <nav className="flex min-w-0 max-w-full items-center gap-1.5" aria-label={title}>
        {onJump && (
          <Button
            size="compact"
            variant="ghost-muted"
            data-review="loop-jump"
            aria-label={tr("현재 단계로 이동 ·") + " " + jumpLabel}
            onClick={onJump}
          >
            <span className="max-w-40 truncate">{jumpLabel}</span>
          </Button>
        )}
        {controls}
        {children}
      </nav>
    );
  return (
    <nav
      className="@container/flow grid min-w-0 gap-2.5 border-b border-border px-3 py-2"
      aria-label={title}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-1">
        <Button
          variant="ghost-muted"
          size="sm-multiline"
          data-review="loop-jump"
          className="h-auto max-w-full"
          onClick={onJump}
          disabled={!onJump}
          aria-label={tr("현재 단계로 이동 ·") + " " + jumpLabel}
        >
          {jumpLabel}
        </Button>
        {controls}
      </div>
      {stages === undefined ? (
        <ol className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {o.nodes.map((n) => (
            <li
              key={n.id}
              className="rounded-full border border-border px-3 py-1.5 aria-current:bg-accent aria-current:text-foreground"
              aria-current={n.id === o.activeNodeId ? "step" : undefined}
              data-status={n.status}
            >
              {n.label}
            </li>
          ))}
        </ol>
      ) : (
        stages
      )}
      {children}
    </nav>
  );
}
