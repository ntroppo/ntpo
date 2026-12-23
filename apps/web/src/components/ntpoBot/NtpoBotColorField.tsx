import { useResearchLocale } from "~/research/i18n";
import { NTPO_BOT_COLORS, ntpoBotAccent, sameBotColor } from "@ntpo/client-runtime/ntpoBot";
import { useRef, type KeyboardEvent } from "react";

import { CheckIcon } from "~/components/solar";
import { cn } from "~/lib/utils";

interface ColorOption {
  readonly name: string;
  readonly value: string | null;
}

const colorNames: Record<string, string> = {
  Neutral: "기본",
  Blue: "파랑",
  Teal: "청록",
  Green: "초록",
  Amber: "황금색",
  Orange: "주황",
  Rose: "진분홍",
  Violet: "보라",
};
const OPTIONS: ReadonlyArray<ColorOption> = [
  { name: "Neutral", value: null },
  ...NTPO_BOT_COLORS.map(({ name, value }) => ({ name, value })),
];

/**
 * A member bot's accent as named swatches. Arrow keys move the selection, Home and End jump to
 * the ends, and a check mark marks the chosen one so it never reads by color alone.
 */
export function NtpoBotColorField({
  value,
  onChange,
  disabled = false,
}: {
  readonly value: string | null;
  readonly onChange: (value: string | null) => void;
  readonly disabled?: boolean;
}) {
  const ko = useResearchLocale() === "ko";
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const choose = (index: number) => {
    const option = OPTIONS[index];
    if (option === undefined) return;
    onChange(option.value);
    buttons.current[index]?.focus();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = Math.max(
      0,
      OPTIONS.findIndex((option) => sameBotColor(option.value, value)),
    );
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        event.preventDefault();
        choose((current + 1) % OPTIONS.length);
        return;
      case "ArrowLeft":
      case "ArrowUp":
        event.preventDefault();
        choose((current - 1 + OPTIONS.length) % OPTIONS.length);
        return;
      case "Home":
        event.preventDefault();
        choose(0);
        return;
      case "End":
        event.preventDefault();
        choose(OPTIONS.length - 1);
        return;
      default:
        return;
    }
  };
  return (
    <div className="grid gap-1.5 text-sm">
      <span aria-hidden>{ko ? "강조 색상" : "Color"}</span>
      <div
        role="radiogroup"
        aria-label={ko ? "봇 색상" : "Bot color"}
        className="flex flex-wrap gap-2"
        onKeyDown={handleKeyDown}
      >
        {OPTIONS.map((option, index) => {
          const label = ko ? (colorNames[option.name] ?? option.name) : option.name;
          const checked = sameBotColor(option.value, value);
          const accent =
            option.value === null ? null : ntpoBotAccent({ role: "member", color: option.value });
          return (
            <button
              key={option.name}
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={label}
              tabIndex={checked ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(option.value)}
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full border border-border outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-64",
                checked && "inset-ring-2 inset-ring-ring",
                option.value === null &&
                  "bg-ntpo-person-message text-ntpo-person-message-foreground",
              )}
              style={
                accent === null
                  ? undefined
                  : { backgroundColor: accent.background, color: accent.foreground }
              }
            >
              {checked ? <CheckIcon aria-hidden className="size-4" /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
