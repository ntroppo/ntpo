import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import type { NtpoBotDelivery, NtpoBotRow } from "./rows.ts";

export const NTPO_BOT_NOT_ACCEPTED = "not_accepted";

export function ntpoBotChoiceLetter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

export function ntpoBotOpenQuestionPlaceholder(rows: ReadonlyArray<NtpoBotRow>): string | null {
  return rows.some((row) => row.kind === "bot" && row.options.length > 0)
    ? "Answer, or ask something else"
    : null;
}

export function ntpoBotRejectionText(reason: string | undefined, botName: string): string {
  return reason === NTPO_BOT_NOT_ACCEPTED
    ? `${botName} did not accept this message`
    : (reason ?? "Not Delivered");
}

export function ntpoBotReceiptLabel(
  delivery: NtpoBotDelivery,
  formatTime: (iso: string) => string,
  botName = "ntpo bot",
): { readonly text: string; readonly accessibleText: string } | null {
  switch (delivery.state) {
    case "queued":
      return { text: "Waiting to send", accessibleText: "Waiting to send" };
    case "sending":
      return { text: "Sending…", accessibleText: "Sending" };
    case "sent":
      return { text: "Sent", accessibleText: `Sent to ${botName}` };
    case "delivered":
      return { text: "Delivered", accessibleText: `Delivered to ${botName}` };
    case "read": {
      const time = formatTime(delivery.readAt);
      return { text: `Read ${time}`, accessibleText: `Read by ${botName} at ${time}` };
    }
    case "failed":
      return null;
  }
}

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long" });
const older = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});
const olderWithYear = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

function calendarDaysAgo(
  iso: string,
  nowMs: number,
): { date: Date; currentYear: number; days: number } | null {
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) return null;
  const date = DateTime.toDateUtc(DateTime.makeUnsafe(instant));

  const reference = DateTime.make(nowMs);
  if (Option.isNone(reference)) return { date, currentYear: Number.NaN, days: Number.NaN };
  const now = DateTime.toDateUtc(reference.value);
  const calendarDay = (value: Date) =>
    Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  return {
    date,
    currentYear: now.getFullYear(),
    days: Math.round((calendarDay(now) - calendarDay(date)) / 86_400_000),
  };
}

export function ntpoBotDayLabel(
  iso: string,
  nowMs: number,
  options?: { readonly yearWhenOther?: boolean },
): string {
  const at = calendarDaysAgo(iso, nowMs);
  if (at === null) return "";
  if (at.days === 0) return "Today";
  if (at.days === 1) return "Yesterday";
  if (at.days > 1 && at.days <= 6) return weekday.format(at.date);
  return options?.yearWhenOther === true && at.date.getFullYear() !== at.currentYear
    ? olderWithYear.format(at.date)
    : older.format(at.date);
}

export function ntpoBotLocalDate(iso: string): string {
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) return "";
  const date = DateTime.toDateUtc(DateTime.makeUnsafe(instant));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function ntpoBotStampParts(
  iso: string,
  nowMs: number,
  formatTime: (iso: string) => string,
): { lead: string; time: string } {
  const at = calendarDaysAgo(iso, nowMs);
  if (at === null) return { lead: "", time: "" };
  const lead = ntpoBotDayLabel(iso, nowMs);
  return { lead: at.days >= 0 && at.days <= 6 ? lead : `${lead} at`, time: formatTime(iso) };
}

export function formatNtpoBotStamp(
  iso: string,
  nowMs: number,
  formatTime: (iso: string) => string,
): string {
  const { lead, time } = ntpoBotStampParts(iso, nowMs, formatTime);
  return lead ? `${lead} ${time}` : "";
}
