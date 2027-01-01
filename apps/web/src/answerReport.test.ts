import { isAnswerReportMailUrl } from "@ntpo/shared/answerReport";
import { describe, expect, it } from "vite-plus/test";

import { answerReportMail } from "./answerReport";

const draft = (url: string) => new URL(url).searchParams;

describe("answerReportMail", () => {
  it("writes a draft the desktop app accepts, with the text unchanged", () => {
    const mail = answerReportMail({
      subject: "[ntpo] 답변 신고 & more",
      body: "첫 줄\n50% + ?bcc=x&attach=y #z",
      cutNote: "cut",
    });
    expect(mail.cut).toBe(false);
    expect(isAnswerReportMailUrl(mail.url)).toBe(true);
    expect(draft(mail.url).get("subject")).toBe("[ntpo] 답변 신고 & more");
    expect(draft(mail.url).get("body")).toBe("첫 줄\r\n50% + ?bcc=x&attach=y #z");
  });

  it("cuts a long report between characters so Windows can still open it, and says so", () => {
    const mail = answerReportMail({
      subject: "Report",
      body: "답변 😀 ".repeat(500),
      cutNote: "(cut)",
    });
    const body = draft(mail.url).get("body") ?? "";
    expect(mail.cut).toBe(true);
    expect(mail.url.length).toBeLessThanOrEqual(2_081);
    expect(body.startsWith("답변 😀 답변")).toBe(true);
    expect(body.endsWith("…\r\n\r\n(cut)")).toBe(true);
    expect(body).not.toContain("\uFFFD");
  });
});
