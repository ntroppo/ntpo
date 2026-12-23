import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { chooseAppLanguage } from "~/i18n/runtime";

import { type ResearchLocale, useResearchLocale, useResearchText } from "./i18n";

export function ResearchLanguageToggle() {
  const text = useResearchText();
  const locale = useResearchLocale();
  const options: ReadonlyArray<{
    readonly value: ResearchLocale;
    readonly label: string;
    readonly short: string;
  }> = [
    { value: "ko", label: text.languageKo, short: text.languageKoShort },
    { value: "en", label: text.languageEn, short: text.languageEnShort },
  ];
  return (
    <ToggleGroup
      aria-label={text.languageLabel}
      value={[locale]}
      onValueChange={([next]) => {
        if (next === "ko" || next === "en") void chooseAppLanguage(next);
      }}
    >
      {options.map((option) => (
        <Toggle key={option.value} value={option.value} aria-label={option.label}>
          <span className="@max-[26rem]/research-chrome:hidden">{option.label}</span>
          <span className="hidden @max-[26rem]/research-chrome:inline">{option.short}</span>
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
