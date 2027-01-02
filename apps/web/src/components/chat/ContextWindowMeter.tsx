import { useResearchLocale } from "~/research/i18n";
import { Button } from "../ui/button";
import { cn } from "~/lib/utils";
import { type ContextWindowSnapshot, formatContextWindowTokens } from "~/lib/contextWindow";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { MinimizeIcon as Minimize2Icon } from "~/components/solar";
import { composerFloatingLayerProps } from "./composerEventScope";

function formatPercentage(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  if (value < 10) {
    return `${value.toFixed(1).replace(/\.0$/, "")}%`;
  }
  return `${Math.round(value)}%`;
}

export function nearContextLimit(usage: ContextWindowSnapshot | null) {
  return (usage?.usedPercentage ?? 0) > 90;
}

export function ContextWindowMeter(props: {
  inTools?: boolean;
  /** Null until the provider reports usage; the ring then stays empty. */
  usage: ContextWindowSnapshot | null;
  unreportedMessage?: string | undefined;
  modelDisplayName?: string | null;
  onCompact?: (() => void) | undefined;
  compactDisabled?: boolean | undefined;
  compactDisabledReason?: string | null | undefined;
}) {
  const { usage, onCompact, compactDisabled, compactDisabledReason } = props;
  const ko = useResearchLocale() === "ko";
  const name = ko ? "대화 문맥" : "Context";
  const unreportedMessage =
    props.unreportedMessage ?? (ko ? "아직 사용량이 보고되지 않았어요." : "No usage reported yet");
  const usedPercentage = formatPercentage(usage?.usedPercentage ?? null);
  const normalizedPercentage = Math.max(0, Math.min(100, usage?.usedPercentage ?? 0));
  const radius = 9.75;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - normalizedPercentage / 100);
  const isOverloaded = nearContextLimit(usage);
  const isHigh = !isOverloaded && (usage?.usedPercentage ?? 0) >= 75;
  const usageLabel =
    usage === null
      ? unreportedMessage
      : usage.maxTokens !== null && usedPercentage
        ? usedPercentage + (ko ? " 사용" : " used")
        : formatContextWindowTokens(usage.usedTokens) + (ko ? " 토큰 사용" : " tokens used");
  const usageColor = isOverloaded
    ? "var(--color-error)"
    : isHigh
      ? "var(--color-warning)"
      : "color-mix(in oklab, var(--color-muted-foreground) 72%, transparent)";

  return (
    <Popover>
      <PopoverTrigger
        openOnHover={!props.inTools}
        delay={150}
        closeDelay={onCompact ? 150 : 0}
        render={
          <Button
            size={props.inTools ? "sm" : "icon-sm"}
            variant="ghost-muted"
            className={props.inTools ? "h-8 sm:h-8" : "size-8 sm:size-8"}
            aria-label={name + ": " + usageLabel}
          >
            <span className="relative flex size-4 items-center justify-center">
              <svg
                viewBox="0 0 24 24"
                className="-rotate-90 absolute inset-0 size-full transform-gpu mx-0!"
                aria-hidden="true"
              >
                <circle
                  cx="12"
                  cy="12"
                  r={radius}
                  fill="none"
                  // With no usage arc, the track alone identifies the control and needs 3:1 contrast.
                  className={
                    usage === null ? "stroke-muted-foreground/80" : "stroke-muted-foreground/24"
                  }
                  strokeWidth="3"
                />
                <circle
                  cx="12"
                  cy="12"
                  r={radius}
                  fill="none"
                  stroke={usageColor}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-[stroke-dashoffset,stroke] duration-500 ease-out motion-reduce:transition-none"
                />
              </svg>
            </span>
            {props.inTools && <span className="text-sm">{name}</span>}
          </Button>
        }
      />
      <PopoverPopup
        {...composerFloatingLayerProps}
        tooltipStyle
        side="top"
        align="end"
        padding="none"
        width="sm"
        className="text-left whitespace-normal"
      >
        <div className="flex flex-col gap-2.5 p-(--floating-content-inset)">
          {usage === null ? (
            <div className="text-xs leading-4 text-muted-foreground">{unreportedMessage}</div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 text-xs leading-4">
                <span className="text-muted-foreground">{name}</span>
                <span
                  className={cn(
                    "font-medium tabular-nums",
                    isOverloaded && "text-error-foreground",
                    isHigh && "text-warning-foreground",
                  )}
                >
                  {usedPercentage ?? formatContextWindowTokens(usage.usedTokens)}
                </span>
              </div>
              {usage.maxTokens !== null && usedPercentage !== null ? (
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-full transition-[width,background-color] duration-300 ease-out motion-reduce:transition-none"
                    style={{ width: `${normalizedPercentage}%`, backgroundColor: usageColor }}
                  />
                </div>
              ) : null}
            </>
          )}
          {onCompact ? (
            <>
              <Button
                size="xs"
                variant="outline"
                className="w-full justify-center"
                disabled={compactDisabled}
                onClick={onCompact}
              >
                <Minimize2Icon aria-hidden="true" />
                {ko ? "문맥 압축" : "Compact"}
              </Button>
              {compactDisabled && compactDisabledReason ? (
                <div className="text-pretty text-secondary-label text-2xs">
                  {compactDisabledReason}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
