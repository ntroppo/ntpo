import type { ResearchBudgetUnit } from "@ntpo/contracts";

export function approvalAmount(
  value: number,
  unit: ResearchBudgetUnit,
  ko: boolean,
  includeCpuLabel = true,
) {
  if (unit === "cpu_ms") {
    const seconds = value > 0 && value % 1_000 === 0;
    const amount = (seconds ? value / 1_000 : value).toLocaleString(ko ? "ko-KR" : "en-US");
    const duration = amount + (seconds ? (ko ? "초" : " s") : " ms");
    if (!includeCpuLabel) return duration;
    return ko ? "CPU 시간 " + duration : duration + " of CPU time";
  }
  // Keep every micro-unit, even when dividing a large integer would round it.
  const digits = String(value).padStart(7, "0");
  const fraction = digits.slice(-6).replace(/0{1,4}$/u, "");
  return digits.slice(0, -6) + "." + fraction + (unit === "usd_micros" ? " USD" : " EUR");
}

// Server-generated summaries and resource impacts include the original budget tokens.
export function approvalText(source: string, unit: ResearchBudgetUnit, ko: boolean) {
  return source.replace(
    /(?<![\w.,-])(\d+)[ \u00a0]+(cpu_ms|usd_micros|eur_micros)(?!\w)/gu,
    (token, digits: string, suffix: string) => {
      const amount = Number(digits);
      return suffix === unit && Number.isSafeInteger(amount)
        ? approvalAmount(amount, unit, ko)
        : token;
    },
  );
}
