import type { ReactNode } from "react";

export function MetricText({
  children,
  unit,
}: {
  readonly children: string;
  readonly unit?: string | undefined;
}) {
  const units = [...new Set(["cpu_ms", "usd_micros", "eur_micros", "ms", ...(unit ? [unit] : [])])];
  const alternatives = units
    .map((value) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
    .join("|");
  const pattern = new RegExp(`-?\\d+(?:[.,]\\d+)*[ \\u00a0]+(?:${alternatives})(?![\\w])`, "gu");
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const match of children.matchAll(pattern)) {
    parts.push(children.slice(cursor, match.index));
    parts.push(
      <span key={match.index} className="whitespace-nowrap">
        {match[0]}
      </span>,
    );
    cursor = match.index + match[0].length;
  }
  parts.push(children.slice(cursor));
  return parts;
}
