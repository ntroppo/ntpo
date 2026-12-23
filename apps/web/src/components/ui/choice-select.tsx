import type { ReactNode } from "react";
import { CheckIcon, ChevronDownIcon } from "~/components/solar";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "./select";

type Choice<Value extends string> = {
  value: Value;
  label: string;
  disabled?: boolean;
};

export function ChoiceSelect<const Value extends string>({
  options,
  value,
  onValueChange,
  disabled,
  id,
  inline,
  icon,
  "aria-label": label,
}: {
  options: readonly Choice<Value>[];
  value: Value;
  onValueChange: (next: Value) => void;
  disabled?: boolean;
  id?: string;
  inline?: boolean;
  icon?: ReactNode;
  "aria-label"?: string;
}) {
  return (
    <Select<Value>
      items={options}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SelectTrigger
        id={id}
        aria-label={label}
        size="compact"
        className={inline ? "group w-auto min-w-0 max-w-full" : "group min-w-0 max-w-full"}
        icon={
          <ChevronDownIcon
            aria-hidden
            className="size-3.5 opacity-70 motion-safe:transition-transform group-data-popup-open:rotate-180"
          />
        }
      >
        {icon}
        <SelectValue>
          {(selected: Value | null) =>
            options.find((option) => option.value === selected)?.label ?? selected ?? ""
          }
        </SelectValue>
      </SelectTrigger>
      <SelectPopup
        alignItemWithTrigger={false}
        sideOffset={5}
        className="max-w-[min(max(24rem,var(--anchor-width)),var(--available-width))]"
      >
        {options.map((option) => (
          <SelectItem
            className="data-selected:not-data-highlighted:bg-transparent"
            key={option.value}
            value={option.value}
            label={option.label}
            disabled={option.disabled}
          >
            <span className="flex items-center gap-2">
              {icon}
              <span className="min-w-0 flex-1 wrap-anywhere">{option.label}</span>
              <CheckIcon
                aria-hidden
                className={option.value === value ? "size-3.5" : "invisible size-3.5"}
              />
            </span>
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
