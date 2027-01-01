/** Where a person's report about an agent's answer goes. */
export const ANSWER_REPORT_EMAIL = "support@ntpo.dev";

/**
 * True only for a draft to the report address. Mail apps also honour fields such as `bcc` and
 * `attach`, so any field besides the subject and the text is refused.
 */
export function isAnswerReportMailUrl(rawUrl: string): boolean {
  const url = URL.parse(rawUrl);
  return (
    url !== null &&
    url.protocol === "mailto:" &&
    url.pathname === ANSWER_REPORT_EMAIL &&
    url.hash === "" &&
    [...url.searchParams.keys()].every((key) => key === "subject" || key === "body")
  );
}
