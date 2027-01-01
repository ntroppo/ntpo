import { ANSWER_REPORT_EMAIL } from "@ntpo/shared/answerReport";
import { create } from "zustand";

export interface AnswerReportSubject {
  readonly text?: string;
  readonly model: string | undefined;
}

export const useAnswerReportStore = create<{ readonly subject: AnswerReportSubject | null }>(
  () => ({ subject: null }),
);

export function openAnswerReport(subject: AnswerReportSubject): void {
  useAnswerReportStore.setState({ subject });
}

/** A terminal chat's answers exist only on its screen, so there is no text to offer. */
export function openTerminalAnswerReport(thread: {
  readonly modelSelection: { readonly model: string };
}): void {
  openAnswerReport({ model: thread.modelSelection.model });
}

export function closeAnswerReport(): void {
  useAnswerReportStore.setState({ subject: null });
}

/** Windows opens no link longer than 2081 characters. */
const MAX_MAIL_URL_LENGTH = 2_000;

/** A draft to the report address; `cutNote` ends a text too long for a link. */
export function answerReportMail(input: {
  readonly subject: string;
  readonly body: string;
  readonly cutNote: string;
}): { readonly url: string; readonly cut: boolean } {
  const url = (body: string) =>
    `mailto:${ANSWER_REPORT_EMAIL}?subject=${encodeURIComponent(input.subject)}&body=${encodeURIComponent(
      body.replaceAll(/\p{Surrogate}/gu, "\uFFFD").replaceAll(/\r?\n/g, "\r\n"),
    )}`;
  const whole = url(input.body);
  if (whole.length <= MAX_MAIL_URL_LENGTH) return { url: whole, cut: false };
  const characters = Array.from(input.body);
  const shortened = (length: number) =>
    url(`${characters.slice(0, length).join("")}…\n\n${input.cutNote}`);
  let fits = 0;
  let tooLong = characters.length;
  while (tooLong - fits > 1) {
    const middle = Math.floor((fits + tooLong) / 2);
    if (shortened(middle).length <= MAX_MAIL_URL_LENGTH) fits = middle;
    else tooLong = middle;
  }
  return { url: shortened(fits), cut: true };
}

/** False when the desktop app could not start a mail app; a browser never says. */
export async function openAnswerReportMail(url: string): Promise<boolean> {
  if (window.desktopBridge) return window.desktopBridge.openExternal(url).catch(() => false);
  const link = document.createElement("a");
  link.href = url;
  link.click();
  return true;
}
