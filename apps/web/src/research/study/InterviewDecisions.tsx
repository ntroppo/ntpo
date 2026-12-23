import { parseInterview } from "./parseInterview";
import { DisclosureSummary } from "../ui";

type MessageLike = { readonly id: string; readonly role: string; readonly text: string };

function extractInterviewDecisions(messages: readonly MessageLike[] | undefined) {
  if (!messages?.length) return [];
  const decisions: { id: string; question: string; answer: string }[] = [];
  for (let i = 0; i < messages.length - 1; i++) {
    const current = messages[i];
    const next = messages[i + 1];
    if (!current || !next || current.role !== "assistant" || next.role !== "user") continue;
    const parsed = parseInterview(current.text);
    const answer = next.text.trim();
    if (!parsed || !answer) continue;
    decisions.push({ id: current.id, question: parsed.question, answer });
  }
  return decisions;
}

export function InterviewDecisions({
  messages,
  ko,
}: {
  messages: readonly MessageLike[] | undefined;
  ko: boolean;
}) {
  const decisions = extractInterviewDecisions(messages);
  if (!decisions.length) return null;
  return (
    <details className="text-sm">
      <DisclosureSummary>
        {ko ? "확정된 인터뷰 결정" : "Interview decisions"} ({decisions.length})
      </DisclosureSummary>
      <ol className="mt-2 divide-y divide-border/70">
        {decisions.map((item) => (
          <li key={item.id} className="py-2">
            <p className="text-muted-foreground">{item.question}</p>
            <p className="mt-1 font-medium">{item.answer}</p>
          </li>
        ))}
      </ol>
    </details>
  );
}
