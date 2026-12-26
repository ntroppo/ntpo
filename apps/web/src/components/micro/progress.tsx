/* Progress: bar, indeterminate bar, steps, ring, scroll progress, loading button. */
import { useState, type ReactNode } from "react";
import { cn } from "~/lib/utils";
import { CheckIcon } from "./icons";

export function ProgressBar({
  value,
  max = 100,
  className,
  label,
}: {
  value: number;
  max?: number;
  className?: string;
  label: string;
}) {
  const v = max > 0 ? Math.max(0, Math.min(100, (100 * value) / max)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted-foreground/20", className)}
    >
      <div
        className="h-full rounded-full bg-info transition-[width] duration-500 ease-out"
        style={{ width: `${v}%` }}
      />
    </div>
  );
}

/** Unknown duration: a short segment slides across. */
export function IndeterminateBar({ className, label }: { className?: string; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted-foreground/20", className)}
    >
      <div className="h-full w-1/3 rounded-full bg-info motion-safe:animate-micro-indeterminate" />
    </div>
  );
}

/** Segmented steps: done and current steps fill in. */
export function StepBar({
  steps,
  current,
  label,
  className,
}: {
  steps: number;
  current: number;
  /** Names the bar and its state, e.g. "Step 2 of 4". */
  label: string;
  className?: string;
}) {
  return (
    <div
      className={cn("flex w-full gap-1", className)}
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={steps}
      aria-valuenow={current}
      aria-label={label}
    >
      {Array.from({ length: steps }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-1.5 flex-1 rounded-full transition-colors duration-300",
            i < current ? "bg-info" : "bg-muted-foreground/20",
          )}
        />
      ))}
    </div>
  );
}

export function CircularProgress({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  const c = 2 * Math.PI * 20;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      className={cn("relative grid size-16 place-items-center", className)}
    >
      <svg viewBox="0 0 48 48" className="absolute inset-0 -rotate-90">
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="none"
          strokeWidth="4"
          className="stroke-muted-foreground/20"
        />
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          className="stroke-info transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <span className="text-sm font-semibold tabular-nums">{Math.round(v)}%</span>
    </div>
  );
}

/** Reading progress along the top edge of a scroll container. */
export function ScrollProgress({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const [p, setP] = useState(0);
  return (
    <div className={cn("relative overflow-hidden", className)}>
      <div className="absolute inset-x-0 top-0 z-10 h-1 bg-muted-foreground/15">
        <div className="h-full bg-info" style={{ width: `${p * 100}%` }} />
      </div>
      <div
        className="h-full overflow-y-auto overscroll-contain"
        onScroll={(e) => {
          const el = e.currentTarget;
          const max = el.scrollHeight - el.clientHeight;
          setP(max > 0 ? el.scrollTop / max : 0);
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** Keeps its width while the label swaps to a spinner or a check. */
export function LoadingButton({
  state,
  onClick,
  children,
  className,
}: {
  state: "idle" | "loading" | "done";
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={state !== "idle"}
      aria-busy={state === "loading"}
      className={cn(
        "inline-grid h-9 min-w-24 place-items-center rounded-lg bg-info px-4 text-sm font-semibold text-white dark:text-background transition-[background-color,opacity] hover:bg-info/90 disabled:cursor-default",
        className,
      )}
    >
      <span className={cn("col-start-1 row-start-1", state !== "idle" && "invisible")}>
        {children}
      </span>
      {state === "loading" && (
        <span className="col-start-1 row-start-1 size-4 rounded-full border-2 border-white/30 border-t-white motion-safe:animate-micro-spin" />
      )}
      {state === "done" && (
        <CheckIcon className="col-start-1 row-start-1 size-5 motion-safe:animate-micro-pop" />
      )}
    </button>
  );
}
