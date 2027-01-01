import { useGT } from "gt-react";
import { useId, type ReactNode } from "react";

import { cn } from "../../lib/utils";
import { Spinner } from "../ui/spinner";

/** One agent in the picker above its settings. Its switch and buttons live in the settings below. */
export function ProviderInstanceTab({
  displayName,
  icon,
  summary,
  statusDotClassName,
  enabled,
  selected,
  hasUpdate,
  isUpdating,
  onSelect,
}: {
  readonly displayName: string;
  readonly icon: ReactNode;
  readonly summary: string;
  readonly statusDotClassName: string | null;
  readonly enabled: boolean;
  readonly selected: boolean;
  readonly hasUpdate: boolean;
  readonly isUpdating: boolean;
  readonly onSelect: (() => void) | undefined;
}) {
  const gt = useGT();
  const summaryId = useId();
  return (
    <button
      type="button"
      aria-label={gt("Select {provider}", { provider: displayName })}
      aria-describedby={summaryId}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex min-h-14 min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        selected ? "border-foreground/80 bg-card/40" : "border-border/60 hover:bg-muted/25",
      )}
    >
      <span className={cn("flex shrink-0", !enabled && "opacity-50")}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate text-sm font-medium",
            enabled ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {displayName}
        </span>
        <span
          id={summaryId}
          className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          {statusDotClassName ? (
            <span
              aria-hidden
              className={cn("size-1.5 shrink-0 rounded-full", statusDotClassName)}
            />
          ) : null}
          <span className="truncate">{isUpdating ? gt("Updating") : summary}</span>
          {hasUpdate && !isUpdating ? (
            <span className="sr-only">{gt("Update available")}</span>
          ) : null}
        </span>
      </span>
      {isUpdating ? (
        <Spinner size="sm" tone="muted" />
      ) : hasUpdate ? (
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-info" />
      ) : null}
    </button>
  );
}
