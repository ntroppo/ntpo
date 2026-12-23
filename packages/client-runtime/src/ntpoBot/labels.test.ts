import { describe, expect, it } from "vite-plus/test";
import {
  formatNtpoBotStamp,
  ntpoBotDayLabel,
  ntpoBotLocalDate,
  ntpoBotReceiptLabel,
  ntpoBotStampParts,
} from "./labels.ts";

const time = (iso: string) => iso.slice(11, 16);

describe("ntpoBotReceiptLabel", () => {
  it("distinguishes every delivery stage and uses readAt for the read time", () => {
    expect(ntpoBotReceiptLabel({ state: "queued" }, time)).toEqual({
      text: "Waiting to send",
      accessibleText: "Waiting to send",
    });
    expect(ntpoBotReceiptLabel({ state: "sending" }, time)?.text).toBe("Sending…");
    expect(ntpoBotReceiptLabel({ state: "sent" }, time)?.text).toBe("Sent");
    expect(ntpoBotReceiptLabel({ state: "delivered" }, time)).toEqual({
      text: "Delivered",
      accessibleText: "Delivered to ntpo bot",
    });
    expect(ntpoBotReceiptLabel({ state: "read", readAt: "2026-10-12T09:41:00Z" }, time)).toEqual({
      text: "Read 09:41",
      accessibleText: "Read by ntpo bot at 09:41",
    });
    expect(ntpoBotReceiptLabel({ state: "failed", clientKey: "x" }, time)).toBeNull();
  });

  it("names a renamed bot in what a screen reader hears", () => {
    const read = { state: "read", readAt: "2026-10-12T09:41:00Z" } as const;
    expect(ntpoBotReceiptLabel({ state: "sent" }, time, "Ntpoy")?.accessibleText).toBe(
      "Sent to Ntpoy",
    );
    expect(ntpoBotReceiptLabel({ state: "delivered" }, time, "Ntpoy")?.accessibleText).toBe(
      "Delivered to Ntpoy",
    );
    expect(ntpoBotReceiptLabel(read, time, "Ntpoy")).toEqual({
      text: "Read 09:41",
      accessibleText: "Read by Ntpoy at 09:41",
    });
  });
});

describe("formatNtpoBotStamp", () => {
  it("uses local calendar days across midnight and names older dates", () => {
    const local = (year: number, month: number, day: number, hour: number, minute: number) => {
      return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`;
    };

    const now = Date.parse("2026-10-19T00:01:00");
    const displayTime = (iso: string) => {
      const date = Date.parse(iso);
      return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(date);
    };
    expect(formatNtpoBotStamp(local(2026, 9, 19, 0, 0), now, displayTime)).toContain(
      "Today 12:00 AM",
    );
    expect(formatNtpoBotStamp(local(2026, 9, 18, 23, 59), now, displayTime)).toContain(
      "Yesterday 11:59 PM",
    );

    const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(
      Date.parse(local(2026, 9, 16, 9, 41)),
    );
    const older = new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(Date.parse(local(2026, 9, 12, 9, 41)));
    expect(formatNtpoBotStamp(local(2026, 9, 16, 9, 41), now, displayTime)).toBe(
      `${weekday} 9:41 AM`,
    );
    expect(formatNtpoBotStamp(local(2026, 9, 12, 9, 41), now, displayTime)).toBe(
      `${older} at 9:41 AM`,
    );
  });

  it.each(["8:13 PM", "20:13", "오후 8:13"])(
    "keeps all four stamp leads separate from %s time",
    (displayTime) => {
      const local = (day: number) => {
        return `2026-10-${day}T20:13:00`;
      };

      const now = Date.parse("2026-10-19T20:14:00");
      const formatTime = () => displayTime;
      const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(
        Date.parse(local(16)),
      );
      const older = new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(Date.parse(local(12)));

      for (const [day, lead] of [
        [19, "Today"],
        [18, "Yesterday"],
        [16, weekday],
        [12, `${older} at`],
      ] as const) {
        const iso = local(day);
        expect(ntpoBotStampParts(iso, now, formatTime)).toEqual({ lead, time: displayTime });
        expect(formatNtpoBotStamp(iso, now, formatTime)).toBe(`${lead} ${displayTime}`);
      }
    },
  );

  it("keeps invalid dates empty without formatting their time", () => {
    const formatTime = () => {
      throw new Error("invalid date must not reach time formatter");
    };
    expect(ntpoBotStampParts("invalid", 0, formatTime)).toEqual({ lead: "", time: "" });
    expect(formatNtpoBotStamp("invalid", 0, formatTime)).toBe("");
  });
});

it("uses the native local calendar at DST transitions and year boundaries", () => {
  for (const [stamp, day, next] of [
    ["2026-03-08T02:30:00", "2026-03-08", "2026-03-09T00:01:00"],
    ["2026-11-01T01:30:00", "2026-11-01", "2026-11-02T00:01:00"],
    ["2026-12-31T23:59:59", "2026-12-31", "2027-01-01T00:00:00"],
  ] as const) {
    expect(ntpoBotLocalDate(stamp)).toBe(day);
    expect(ntpoBotDayLabel(stamp, Date.parse(next))).toBe("Yesterday");
  }
  expect(ntpoBotLocalDate("not-a-date")).toBe("");
  expect(
    ntpoBotDayLabel("2026-12-01T20:00:00", Date.parse("2027-01-01T00:00:00"), {
      yearWhenOther: true,
    }),
  ).toContain("2026");
});

it("formats a valid stamp as an older date when the reference instant is invalid", () => {
  const stamp = "2026-06-05T12:00:00";
  const expected = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(Date.parse(stamp));
  expect(ntpoBotDayLabel(stamp, Number.NaN, { yearWhenOther: true })).toBe(expected);
});
