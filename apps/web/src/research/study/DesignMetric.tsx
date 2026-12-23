import { useState } from "react";
import { CheckIcon, ChevronDownIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { cn } from "~/lib/utils";
import { metricLabel } from "../i18n";
import { initialSetup } from "./setupDraft";

type Draft = typeof initialSetup;
type Direction = Draft["metricDirection"] | "";

export function chosenMetric(draft: Draft, ko: boolean) {
  if (
    !draft.metricChosen &&
    draft.metric === initialSetup.metric &&
    draft.metricUnit === initialSetup.metricUnit &&
    draft.metricDirection === initialSetup.metricDirection
  )
    return "";
  return metricLabel(draft.metric.trim(), ko);
}

export function DesignMetric({
  draft,
  patch,
  ko,
  busy,
  suggestions,
}: {
  draft: Draft;
  patch: (values: Partial<Draft>) => void;
  ko: boolean;
  busy: boolean;
  suggestions: readonly Partial<Draft>[];
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [direction, setDirection] = useState<Direction>("");
  const current = chosenMetric(draft, ko);
  const label = ko ? "측정 기준" : "Measurement metric";
  const directions = [
    ["lower_is_better", ko ? "낮을수록 좋음" : "Lower is better"],
    ["higher_is_better", ko ? "높을수록 좋음" : "Higher is better"],
  ] as const;
  const load = (source: Partial<Draft>) => {
    setName(source.metric ?? "");
    setUnit(source.metricUnit ?? "");
    setDirection(source.metricDirection ?? "");
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) load(current ? draft : {});
        setOpen(next);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={busy}
            aria-label={label}
            className="max-w-full"
          />
        }
      >
        <span className={cn("truncate", !current && "text-muted-foreground")}>
          {current || (ko ? "측정 기준 선택" : "Choose metric")}
        </span>
        <ChevronDownIcon aria-hidden />
      </PopoverTrigger>
      <PopoverPopup aria-label={label} width="md" align="start">
        <form
          className="grid min-w-0 grid-cols-1 gap-3 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            if (!direction || !name.trim() || !unit.trim() || busy) return;
            patch({
              metric: name.trim(),
              metricUnit: unit.trim(),
              metricDirection: direction,
              metricChosen: true,
            });
            setOpen(false);
          }}
        >
          {suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-muted-foreground">{ko ? "대화에서 선택" : "From chat"}</span>
              {suggestions.map((choice) => (
                <Button
                  key={choice.metric}
                  className="max-w-full"
                  size="compact"
                  variant="outline"
                  type="button"
                  onClick={() => load(choice)}
                >
                  <span className="truncate">{choice.metric}</span>
                </Button>
              ))}
            </div>
          )}
          <label className="grid gap-1.5">
            {ko ? "지표 이름" : "Metric name"}
            <Input
              size="lg"
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="grid gap-1.5">
            {ko ? "측정 단위" : "Unit"}
            <Input
              size="lg"
              maxLength={40}
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
            />
          </label>
          <fieldset className="grid min-w-0 grid-cols-2 gap-2">
            <legend className="mb-1.5">{ko ? "개선 방향" : "Direction"}</legend>
            {directions.map(([value, text]) => (
              <label
                key={value}
                className={cn(
                  "relative flex min-h-10 items-center justify-center gap-1 rounded-lg border px-0.5 text-center leading-tight has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-ring sm:min-h-9",
                  direction === value
                    ? "border-info/50 bg-info/10 text-info-foreground"
                    : "border-input hover:bg-accent",
                )}
              >
                <input
                  type="radio"
                  name="metricDirection"
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                  value={value}
                  checked={direction === value}
                  onChange={() => setDirection(value)}
                />
                {direction === value && <CheckIcon aria-hidden className="size-3.5 shrink-0" />}
                {text}
              </label>
            ))}
          </fieldset>
          <div className="flex justify-end gap-2">
            <Button variant="ghost-muted" type="button" onClick={() => setOpen(false)}>
              {ko ? "취소" : "Cancel"}
            </Button>
            <Button type="submit" disabled={busy || !name.trim() || !unit.trim() || !direction}>
              {ko ? "저장" : "Save"}
            </Button>
          </div>
        </form>
      </PopoverPopup>
    </Popover>
  );
}
