const UNITS = { h: "hour", m: "minute", s: "second", ms: "millisecond" } as const;

/** Renders a `formatDuration` label such as "10m 29s" with the locale's own unit names. */
export function localizeDuration(text: string, locale: string): string {
  if (locale.startsWith("en")) return text;
  const parts = text.split(" ").map((part) => /^(\d+(?:\.\d+)?)(ms|h|m|s)$/.exec(part));
  if (parts.some((match) => !match)) return text;
  return parts
    .map((match) => {
      const [, value = "0", unit = "s"] = match ?? [];
      return new Intl.NumberFormat(locale, {
        style: "unit",
        unit: UNITS[unit as keyof typeof UNITS],
        unitDisplay: "narrow",
      }).format(Number(value));
    })
    .join(" ");
}
