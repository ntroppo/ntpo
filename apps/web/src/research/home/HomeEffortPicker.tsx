import { Slider } from "@base-ui/react/slider";
import { type RefObject, useRef } from "react";
import {
  getDescriptorStringValue,
  isReasoningSelect,
  resolveEffortStepIndex,
  selectableProviderOptionChoices,
} from "@ntpo/client-runtime/model-traits";
import type { ModelSelection } from "@ntpo/contracts";
import { getProviderOptionDescriptors } from "@ntpo/shared/model";
import { ComposerControl, ComposerControlChevron } from "~/components/chat/ComposerControl";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { getDisplayModelName } from "~/components/chat/providerIconUtils";
import { ChevronRightIcon } from "~/components/solar";
import { Popover, PopoverTrigger, PopoverPopup } from "~/components/ui/popover";
import { cn } from "~/lib/utils";
import type { ProviderInstanceEntry } from "~/providerInstances";

const labels: Readonly<Record<string, string>> = {
  minimal: "최소",
  low: "낮음",
  medium: "보통",
  high: "높음",
  xhigh: "매우 높음",
  max: "최대",
  ultra: "울트라",
  persistent: "지속형",
  auto: "자동",
  none: "없음",
};

function EffortMeter({ step, count }: { step: number; count: number }) {
  const bars = Math.min(count, 7);
  return (
    <span className="inline-flex h-3.5 shrink-0 items-end gap-0.5" aria-hidden>
      {Array.from({ length: bars }, (_, i) => (
        <span
          key={i}
          className={cn(
            "w-0.5 rounded-full bg-current motion-safe:transition-opacity",
            i > Math.round((step * (bars - 1)) / (count - 1)) && "opacity-25",
          )}
          style={{ height: 4 + (10 * i) / (bars - 1) }}
        />
      ))}
    </span>
  );
}

export function homeEffort(entry: ProviderInstanceEntry, selection: ModelSelection) {
  const model = entry.models.find((item) => item.slug === selection.model);
  if (!model?.capabilities) return null;
  const descriptor = getProviderOptionDescriptors({
    caps: model.capabilities,
    selections: selection.options,
  })
    .filter(isReasoningSelect)
    .find((d) => selectableProviderOptionChoices(d).length > 1);
  if (!descriptor) return null;
  const choices = selectableProviderOptionChoices(descriptor);
  const value = selection.options?.find((item) => item.id === descriptor.id)?.value;
  return {
    model,
    descriptor,
    choices,
    explicit: choices.find((choice) => choice.id === value)?.id,
  };
}

export function HomeEffortPicker({
  entry,
  selection,
  ko,
  onChange,
  onModel,
  open,
  onOpenChange,
  disabled,
  showBadge,
  triggerRef,
}: {
  entry: ProviderInstanceEntry;
  selection: ModelSelection;
  ko: boolean;
  onChange: (next: ModelSelection) => void;
  onModel: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled: boolean;
  showBadge: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const info = homeEffort(entry, selection);
  if (!info) return null;
  const { model, descriptor, choices } = info;
  const index = resolveEffortStepIndex(descriptor, getDescriptorStringValue(descriptor, selection));
  const title = ko ? "추론 강도" : "Reasoning effort";
  const steps = choices.map((choice) => (ko ? labels[choice.id] : undefined) ?? choice.label);
  const label = steps[index];
  const dense = steps.length > 5;
  const select = (i: number) => {
    const choice = choices[i];
    if (!choice || disabled) return;
    onChange({
      ...selection,
      options: [
        ...(selection.options ?? []).filter((item) => item.id !== descriptor.id),
        { id: descriptor.id, value: choice.id },
      ],
    });
  };
  return (
    <Popover open={open && !disabled} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <ComposerControl
            ref={triggerRef}
            disabled={disabled}
            aria-label={[
              ko ? "모델과 추론 강도" : "Model and reasoning effort",
              getDisplayModelName(model),
              label,
            ].join(", ")}
            className="h-8 max-w-64 min-w-0 shrink px-2"
          />
        }
      >
        <ProviderInstanceIcon
          driverKind={entry.driverKind}
          displayName={entry.displayName}
          accentColor={entry.accentColor}
          showBadge={showBadge}
          className="size-4"
          iconClassName="size-4"
          indicatorBackground="var(--contrast-input)"
          badgeClassName="right-[-0.125rem] bottom-[-0.125rem] h-3 min-w-3 px-0.5 text-5xs"
        />
        <span className="min-w-0 truncate">{getDisplayModelName(model)}</span>
        <span className="shrink-0 font-normal text-muted-foreground">{label}</span>
        <ComposerControlChevron size="sm" />
      </PopoverTrigger>
      <PopoverPopup
        align="end"
        side="top"
        sideOffset={8}
        width="auto"
        padding="none"
        initialFocus={input}
        touchBackdrop
        className="before:hidden"
      >
        <div
          className={cn(
            "@container/effort max-w-[calc(100vw-2rem)] p-2",
            dense ? "w-[28rem]" : "w-80",
          )}
        >
          <button
            type="button"
            onClick={onModel}
            className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <ProviderInstanceIcon
              driverKind={entry.driverKind}
              displayName={entry.displayName}
              accentColor={entry.accentColor}
              showBadge={false}
              className="size-4.5"
              iconClassName="size-4.5"
            />
            <span className="min-w-0 truncate">{getDisplayModelName(model)}</span>
            <ChevronRightIcon
              className="ml-auto size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
          </button>
          <div className="mx-2 mt-1 flex items-center justify-between gap-3 border-t border-border/70 pt-3 text-sm">
            <span className="text-muted-foreground">{title}</span>
            <span className="inline-flex min-w-0 items-center gap-2 font-medium">
              <EffortMeter step={index} count={steps.length} />
              <span className="truncate">{label}</span>
            </span>
          </div>
          <Slider.Root
            min={0}
            max={steps.length - 1}
            step={1}
            value={index}
            onValueChange={select}
            className="mt-1"
            style={{ marginInline: 50 / steps.length + "%" }}
          >
            <Slider.Control className="flex h-9 cursor-pointer touch-none items-center pointer-coarse:h-11">
              <Slider.Track className="relative h-1.5 w-full rounded-full bg-foreground/12">
                <Slider.Indicator className="rounded-full bg-foreground/75" />
                {choices.map((item, i) => (
                  <span
                    key={item.id}
                    aria-hidden
                    className={cn(
                      "pointer-events-none absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full",
                      i <= index ? "bg-foreground" : "bg-muted-foreground/70",
                    )}
                    style={{ left: (i * 100) / (steps.length - 1) + "%" }}
                  />
                ))}
                <Slider.Thumb
                  inputRef={input}
                  getAriaLabel={() => title}
                  getAriaValueText={(_, value) => steps[value] ?? ""}
                  className="flex size-4.5 items-center justify-center rounded-full bg-foreground shadow-md ring-2 ring-popover has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset active:scale-110 motion-safe:transition-transform"
                >
                  <span aria-hidden className="size-1.5 rounded-full bg-popover" />
                </Slider.Thumb>
              </Slider.Track>
            </Slider.Control>
          </Slider.Root>
          <div className="flex items-center justify-between">
            {choices.map((choice, i) => (
              <button
                key={choice.id}
                type="button"
                aria-pressed={i === index}
                onClick={() => select(i)}
                className={cn(
                  "group min-h-7 min-w-0 flex-1 text-xs break-keep text-muted-foreground aria-pressed:font-medium aria-pressed:text-foreground pointer-coarse:min-h-11",
                  dense && i > 0 && i < steps.length - 1 && "@max-[26rem]/effort:hidden",
                  dense && "@max-[26rem]/effort:flex-none",
                )}
              >
                <span className="inline-block max-w-full rounded-lg px-1 py-1 text-meta wrap-anywhere group-hover:bg-foreground/5 group-aria-pressed:bg-foreground/10 motion-safe:transition-colors">
                  {steps[i]}
                </span>
              </button>
            ))}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
