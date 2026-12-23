export interface SourceLine {
  start: number;
  end: number;
}

export function sourceLines(text: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit !== 10 && unit !== 13) continue;
    lines.push({ start, end: index });
    if (unit === 13 && text.charCodeAt(index + 1) === 10) index++;
    start = index + 1;
  }
  lines.push({ start, end: text.length });
  return lines;
}

export function lineTexts(
  text: string,
  lines: readonly SourceLine[] = sourceLines(text),
): string[] {
  return lines.map((line) => text.slice(line.start, line.end));
}
