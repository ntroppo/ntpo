import { describe, expect, it } from "vite-plus/test";

import { DEFAULT_LOCALE } from "../i18n/locales";
import { getResearchLocale, researchMessages, setResearchLocale } from "./i18n";

function leaves(value: unknown, path = ""): Array<[string, unknown]> {
  if (typeof value !== "object" || value === null) return [[path, value]];
  return Object.entries(value).flatMap(([key, child]) =>
    leaves(child, path === "" ? key : `${path}.${key}`),
  );
}

describe("research copy", () => {
  it("uses English as the final catalog and switches research copy on request", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    setResearchLocale("ko");
    expect(getResearchLocale()).toBe("ko");
    expect(researchMessages(getResearchLocale()).tabHold).toBe("보류");
    setResearchLocale("en");
    expect(researchMessages(getResearchLocale()).tabHold).toBe("On hold");
    setResearchLocale("ko");
  });

  it("uses the honest gate labels the approval spec requires", () => {
    const ko = researchMessages("ko");
    expect([ko.verdictUnchecked, ko.verdictAligned, ko.verdictConflict]).toEqual([
      "미확인",
      "정렬됨",
      "충돌",
    ]);
    expect([ko.allow, ko.deny]).toEqual(["허용", "거절"]);
    expect([ko.tabActive, ko.tabHold, ko.tabRead]).toEqual(["결정 대기", "보류", "완료·읽음"]);
  });

  it("labels every exact account amount in its own budget unit", () => {
    expect(researchMessages("ko").studyAccountSummary("usd_micros", 70, 0, 30, 100)).toBe(
      "남은 예산 70 usd_micros / 한도 100 usd_micros (예약 0 usd_micros · 사용 30 usd_micros)",
    );
    expect(researchMessages("en").studyAccountSummary("eur_micros", 70, 0, 30, 100)).toBe(
      "Available 70 eur_micros / capacity 100 eur_micros (held 0 eur_micros · spent 30 eur_micros)",
    );
  });

  it("fills every Korean and English entry, with no em dashes in either", () => {
    for (const locale of ["ko", "en"] as const) {
      const entries = leaves(researchMessages(locale));
      expect(entries.length).toBeGreaterThan(150);
      for (const [path, value] of entries) {
        const rendered = typeof value === "function" ? String(value(2, "x")) : String(value);
        expect(typeof rendered, `${locale}.${path}`).toBe("string");
        expect(String(rendered).trim(), `${locale}.${path}`).not.toBe("");
        expect(String(rendered), `${locale}.${path}`).not.toContain("—");
      }
    }
  });

  it("writes the main research labels in Korean script, not English", () => {
    const ko = researchMessages("ko");
    for (const label of [ko.inboxTitle, ko.evidenceTitle, ko.reportsTitle, ko.compassLabel]) {
      expect(label).toMatch(/[가-힣]/u);
    }
  });
});
