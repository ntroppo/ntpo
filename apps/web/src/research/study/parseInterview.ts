// The provider can add an introduction and a closing note. Ignore code
// examples and require a complete, unambiguous, consecutively numbered block.
export function parseInterview(text: string) {
  const lines: string[] = [];
  let fence: string | undefined;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const marker = /^(```|~~~)/u.exec(line)?.[1];
    if (marker && (!fence || fence === marker)) {
      fence = fence ? undefined : marker;
      lines.push("");
    } else if (!fence && line) lines.push(line);
  }
  let result: { question: string; answers: string[] } | null = null;
  for (const [index, line] of lines.entries()) {
    const question = line
      .replace(/^#{1,6}\s+/u, "")
      .replace(/^\*\*(.+)\*\*$/u, "$1")
      .trim();
    if (!/[?？]$/u.test(question) || question.length > 500) continue;
    const answers: string[] = [];
    for (let j = index + 1; j < lines.length; j++) {
      const match = /^(?:\*\*)?(\d+)[.)](?:\*\*)?\s+(.+)$/u.exec(lines[j] ?? "");
      if (!match) break;
      const label = match[2]?.trim();
      if (
        !label ||
        label.length > 260 ||
        Number(match[1]) !== answers.length + 1 ||
        answers.length === 4
      )
        return null;
      answers.push(String(answers.length + 1) + ". " + label);
    }
    if (answers.length < 2) continue;
    if (result) return null;
    result = { question, answers };
  }
  return result;
}
