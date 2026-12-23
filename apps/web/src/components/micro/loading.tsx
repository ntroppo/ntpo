/* Loading states: spinner, skeleton, shimmer, pulse, typing, dots, pull to refresh, infinite list. */
import { useRef, useState, type ReactNode } from "react";
import { cn } from "~/lib/utils";

/** Track + arc. Loops in 12 steps, like ntpo's sidebar spinner. Without a label it is decorative. */
export function RingSpinner({ className, label }: { className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      {...(label ? { role: "status", "aria-label": label } : { "aria-hidden": true })}
      className={cn("size-6 motion-safe:animate-micro-spin", className)}
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        strokeWidth="2.5"
        className="stroke-muted-foreground/20"
      />
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="14 100"
        className="stroke-info"
      />
    </svg>
  );
}

/** A status line with a small spinner in front, for "Loading…" placeholders. */
export function LoadingText({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="status" className={cn("flex items-center gap-2 text-muted-foreground", className)}>
      <RingSpinner className="size-3.5 shrink-0" />
      {children}
    </p>
  );
}

/** Avatar + two lines + a block. ntpo already has <Skeleton>; this is the composed row. */
export function SkeletonCard({ className, label }: { className?: string; label?: string }) {
  const bar = "bg-muted-foreground/15 motion-safe:animate-skeleton";
  return (
    <div className={cn("grid w-full gap-2.5", className)} aria-busy="true" aria-label={label}>
      <div className="flex items-center gap-2">
        <div className={cn("size-7 rounded-full", bar)} />
        <div className="grid flex-1 gap-1.5">
          <div className={cn("h-2 w-3/4 rounded-sm", bar)} />
          <div className={cn("h-2 w-1/2 rounded-sm", bar)} />
        </div>
      </div>
      <div className={cn("h-6 rounded-md", bar)} />
    </div>
  );
}

/** Same layout, with a light band passing over it instead of a pulse. */
export function ShimmerCard({ className, label }: { className?: string; label?: string }) {
  const bar = "bg-muted-foreground/15";
  return (
    <div
      className={cn("relative grid w-full gap-2.5 overflow-hidden", className)}
      aria-busy="true"
      aria-label={label}
    >
      <div className="flex items-center gap-2">
        <div className={cn("size-7 rounded-full", bar)} />
        <div className="grid flex-1 gap-1.5">
          <div className={cn("h-2 w-3/4 rounded-sm", bar)} />
          <div className={cn("h-2 w-1/2 rounded-sm", bar)} />
        </div>
      </div>
      <div className={cn("h-6 rounded-md", bar)} />
      <div className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-linear-to-r from-transparent via-white/60 to-transparent motion-safe:animate-micro-shimmer dark:via-white/8" />
    </div>
  );
}

/** Live/online dot with ntpo's stepped ping ring. */
export function PulseDot({
  className,
  tone = "info",
}: {
  className?: string;
  tone?: "info" | "success" | "destructive";
}) {
  const bg =
    tone === "success" ? "bg-success" : tone === "destructive" ? "bg-destructive" : "bg-info";
  return (
    <span className={cn("relative inline-flex size-3", className)}>
      <span className={cn("absolute inset-0 rounded-full motion-safe:animate-status-ping", bg)} />
      <span className={cn("relative size-3 rounded-full", bg)} />
    </span>
  );
}

/** Three dots in a speech bubble. Uses ntpo's typing-wave (6 waves, then still). */
export function TypingIndicator({ className, label }: { className?: string; label: string }) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn(
        "inline-flex items-center gap-1 rounded-2xl rounded-bl-sm bg-accent px-3 py-2.5",
        className,
      )}
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-typing-wave"
          style={{ animationDelay: `${i * 160}ms` }}
        />
      ))}
    </span>
  );
}

/** Three bouncing dots. */
export function DotLoader({ className, label }: { className?: string; label: string }) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn("inline-flex items-end gap-1.5", className)}
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-2 rounded-full bg-info motion-safe:animate-micro-bounce"
          style={{ animationDelay: `${i * 140}ms` }}
        />
      ))}
    </span>
  );
}

/** Drag down past the threshold and release to call onRefresh. */
export function PullToRefresh({
  onRefresh,
  children,
  className,
}: {
  onRefresh: () => Promise<unknown>;
  children: ReactNode;
  className?: string;
}) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const start = useRef<number | null>(null);
  const threshold = 44;
  const offset = busy ? threshold : pull;

  const release = () => {
    if (start.current === null) return;
    start.current = null;
    setDragging(false);
    if (pull >= threshold) {
      setBusy(true);
      void onRefresh().finally(() => setBusy(false));
    }
    setPull(0);
  };

  return (
    <div
      className={cn("relative touch-none overflow-hidden select-none", className)}
      onPointerDown={(e) => {
        if (busy) return;
        start.current = e.clientY;
        setDragging(true);
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (start.current === null) return;
        setPull(Math.max(0, Math.min(64, (e.clientY - start.current) * 0.5)));
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div
        className="absolute inset-x-0 top-0 flex justify-center"
        style={{ height: offset }}
        aria-hidden={!busy}
      >
        <span className="self-center">
          {busy ? (
            <RingSpinner className="size-5" />
          ) : (
            <svg
              viewBox="0 0 24 24"
              className="size-5"
              style={{ rotate: `${(pull / threshold) * 270}deg`, opacity: pull / threshold }}
            >
              <circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={`${(pull / threshold) * 42} 100`}
                className="stroke-info"
              />
            </svg>
          )}
        </span>
      </div>
      <div
        className={cn(!dragging && "transition-transform duration-200")}
        style={{ transform: `translateY(${offset}px)` }}
      >
        {children}
      </div>
    </div>
  );
}

/** Scroll list that asks for more when the bottom comes into view. */
export function InfiniteList<T>({
  items,
  renderItem,
  loadMore,
  hasMore,
  endLabel,
  className,
}: {
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  loadMore: () => Promise<unknown>;
  hasMore: boolean;
  endLabel?: ReactNode;
  className?: string;
}) {
  const [loading, setLoading] = useState(false);
  return (
    <div
      className={cn("overflow-y-auto overscroll-contain", className)}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (loading || !hasMore || el.scrollTop + el.clientHeight < el.scrollHeight - 24) return;
        setLoading(true);
        void loadMore().finally(() => setLoading(false));
      }}
    >
      {items.map(renderItem)}
      <div className="flex h-8 items-center justify-center text-xs text-muted-foreground">
        {loading ? <RingSpinner className="size-4" /> : hasMore ? null : endLabel}
      </div>
    </div>
  );
}
