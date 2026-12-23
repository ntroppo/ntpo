import { describe, expect, it } from "vite-plus/test";
import { SUPPORTED_LOCALES } from "~/i18n/locales";
import { createFleetClock } from "./fleetClock";

const sample = new Date(2026, 11, 10, 20, 44, 6);

describe("Fleet sampled time", () => {
  it.each(SUPPORTED_LOCALES)("uses the selected %s UI locale", (locale) => {
    const expected = new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    expect(createFleetClock(locale).resolvedOptions().locale).toBe(
      expected.resolvedOptions().locale,
    );
    expect(createFleetClock(locale).format(sample)).toBe(expected.format(sample));
  });

  it("uses Korean and English day periods independently of the host language", () => {
    const period = (locale: string) =>
      createFleetClock(locale)
        .formatToParts(sample)
        .find((part) => part.type === "dayPeriod")?.value;
    expect(period("ko")).toBe("오후");
    expect(period("en")).toBe("PM");
  });
});
