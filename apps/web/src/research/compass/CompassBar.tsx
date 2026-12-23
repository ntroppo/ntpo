import type { ResearchCompass } from "@ntpo/contracts";

import { LockIcon, CompassIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

import { useResearchText } from "../i18n";
import { activeDecisions, pinnedDecisions } from "./compassLogic";

export type CompassSection = "goal" | "decisions" | "direction";

export function CompassBar(props: {
  readonly compass: ResearchCompass;
  readonly open: CompassSection | null;
  readonly onOpen: (section: CompassSection | null) => void;
}) {
  const text = useResearchText();
  const { compass } = props;
  const locked = activeDecisions(compass.lockedDecisions);
  const { shown, hidden } = pinnedDecisions(compass.lockedDecisions, 4);
  const toggle = (section: CompassSection) => props.onOpen(props.open === section ? null : section);
  const lockedLabel = locked.length === 0 ? text.noLocked : text.lockedCount(locked.length);
  return (
    <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-2 px-4 pt-5 pb-2 @lg/research-chrome:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <CompassIcon className="size-4 shrink-0 text-info-foreground" aria-hidden />
        <span className="min-w-0 flex-1 text-sm font-medium text-muted-foreground">
          {text.goal}
        </span>
        <Button
          size="xs"
          variant={props.open === "goal" ? "secondary" : "ghost-muted"}
          aria-expanded={props.open === "goal"}
          onClick={() => toggle("goal")}
        >
          {text.editGoal}
        </Button>
      </div>
      <p
        className="min-w-0 text-sm leading-relaxed wrap-anywhere [:lang(ko)]:break-keep"
        data-testid="compass-goal"
      >
        {compass.goal.trim() === "" ? (
          <span className="text-muted-foreground">{text.goalEmpty}</span>
        ) : (
          <span className="line-clamp-2 text-lg font-semibold leading-7 text-foreground @lg/research-chrome:text-xl">
            {compass.goal}
          </span>
        )}
        {compass.constraints.length > 0 ? (
          <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
            {compass.constraints.join(" · ")}
          </span>
        ) : null}
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <Button
          size="xs"
          variant={props.open === "decisions" ? "secondary" : "ghost"}
          aria-expanded={props.open === "decisions"}
          aria-label={lockedLabel}
          onClick={() => toggle("decisions")}
        >
          <LockIcon />
          <span className="@max-[26rem]/research-chrome:hidden">{lockedLabel}</span>
          <span className="hidden @max-[26rem]/research-chrome:inline">{locked.length}</span>
        </Button>
        {hidden > 0 ? (
          <span className="text-sm text-muted-foreground">{text.moreLocked(hidden)}</span>
        ) : null}
        <div className="flex min-w-0 flex-1 basis-0 items-center gap-1.5">
          {shown.map((decision) => (
            <button
              key={decision.id}
              type="button"
              data-decision-chip={decision.id}
              aria-expanded={props.open === "decisions"}
              onClick={() => toggle("decisions")}
              className="inline-flex h-6 min-w-0 max-w-56 cursor-pointer items-center gap-1 rounded-md border border-border px-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <LockIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{decision.choice.label}</span>
            </button>
          ))}
        </div>
        <Button
          size="xs"
          variant={props.open === "direction" ? "secondary" : "outline"}
          aria-expanded={props.open === "direction"}
          onClick={() => toggle("direction")}
        >
          <span
            aria-hidden
            className={cn(
              "size-1.5 rounded-full",
              compass.directionContextEnabled ? "bg-foreground" : "border border-muted-foreground",
            )}
          />
          {compass.directionContextEnabled ? text.directionOn : text.directionOff}
        </Button>
      </div>
    </div>
  );
}
