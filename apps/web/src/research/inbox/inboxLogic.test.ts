import { describe, expect, it } from "vite-plus/test";

import { agentCardFixture, cardFixture, T0, T1, T2 } from "../fixtures.testkit";
import { researchMessages } from "../i18n";
import {
  cardRecordKind,
  evidenceRefLabel,
  optionIndexForKey,
  promotionFromResult,
  sortInbox,
} from "./inboxLogic";

describe("decision inbox logic", () => {
  it("puts a reopened card at the top of the active list", () => {
    const older = cardFixture({ id: "rcard_a", createdAt: T0, updatedAt: T1 });
    const reopened = cardFixture({ id: "rcard_b", createdAt: T0, updatedAt: T2 });
    const held = cardFixture({ id: "rcard_c", inbox: "hold", updatedAt: T2 });
    expect(sortInbox([older, held, reopened], "active").map((card) => card.id)).toEqual([
      "rcard_b",
      "rcard_a",
    ]);
  });

  it("maps the 1, 2 and 3 keys to the card's options only", () => {
    const card = cardFixture();
    expect(optionIndexForKey(card, "1")).toBe(0);
    expect(optionIndexForKey(card, "3")).toBe(2);
    expect(optionIndexForKey(card, "4")).toBeNull();
    expect(optionIndexForKey({ options: card.options.slice(0, 2) }, "3")).toBeNull();
    expect(optionIndexForKey(card, "h")).toBeNull();
  });

  it("labels agent proposals apart from questions a person wrote", () => {
    expect(cardRecordKind(agentCardFixture())).toBe("proposal");
    expect(cardRecordKind(cardFixture())).toBe("user_card");
  });

  it("stays silent for a message with no decision block and notes only broken blocks", () => {
    expect(promotionFromResult({ type: "plain_text", text: "hi", reason: "no_block" })).toEqual({
      type: "plain",
    });
    for (const reason of ["multiple_blocks", "too_large", "invalid_json", "invalid"] as const) {
      expect(promotionFromResult({ type: "plain_text", text: "x", reason })).toEqual({
        type: "invalid_block",
        reason,
      });
    }
  });

  it("names report-line evidence with its version and lines", () => {
    const text = researchMessages("ko");
    expect(
      evidenceRefLabel(text, {
        type: "report_lines",
        reportId: "rreport_main" as never,
        version: 2,
        lineStart: 3,
        lineEnd: 5,
      }),
    ).toBe("보고서 2판 3-5행");
  });
});
