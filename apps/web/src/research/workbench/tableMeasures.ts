import { missingCell, numeric } from "../../../../../packages/research-workbench-core/src/locators";
import { tr } from "./translations";

function numericColumns(rows: string[][], hidden: readonly number[]) {
  const head = rows[0] ?? [];
  const sample = rows.slice(1, 129);
  return head.flatMap((name, i) => {
    if (hidden.includes(i)) return [];
    let count = 0;
    for (const row of sample) {
      const value = numeric(row[i]);
      if (value.kind === "invalid" && !missingCell(row[i])) return [];
      if (value.kind === "number") count++;
    }
    return count ? [{ name, i }] : [];
  });
}

const metadata =
  /^(?:id|index|rank|n|count|repeats|batch|seed|.*_id|warmup|unit|model|device|repetition|depth|scope|dataset|stat|mask|definition|scale)$/iu;
export function initialMeasure(rows: string[][], hidden: readonly number[] = []) {
  const columns = numericColumns(rows, [0, ...hidden]);
  return (
    columns.find(({ name }) => !metadata.test(name))?.i ??
    columns[0]?.i ??
    Math.min(1, Math.max(0, (rows[0]?.length ?? 0) - 1))
  );
}

export function measures(rows: string[][]) {
  return numericColumns(rows, []).filter(({ name }) => !metadata.test(name.trim()));
}

export function inferMeasure(rows: string[][], column: number, record: number) {
  const header = rows[0] ?? [];
  const label = header[column - 1]?.toLowerCase() ?? "";
  const tokens = label.split(/[^a-z0-9%]+/u);
  const unitColumn = header.findIndex((key) => key.trim().toLowerCase() === "unit");
  const provided = rows[record - 1]?.[unitColumn]?.trim();
  const written = numeric(rows[record - 1]?.[column - 1]);
  const unit =
    provided ||
    (written.kind === "number" && written.unit) ||
    label.match(/%p?/u)?.[0] ||
    tokens.find((t) => ["ms", "sec", "s"].includes(t));
  const has = (...words: string[]) => words.some((word) => tokens.includes(word));
  if (has("loss", "ppl", "perplexity") || label.includes("손실"))
    return { question: "loss", unit: unit || "1", direction: "lower" } as const;
  if (has("acc", "accuracy") || label.includes("정확도") || unit === "%") {
    const percent = rows.slice(1, 129).some((row) => {
      const value = numeric(row[column - 1]);
      return value.kind === "number" && (value.value > 1 || value.unit === "%");
    });
    return {
      question: "accuracy",
      unit: unit || (percent ? "%" : "1"),
      direction: "higher",
    } as const;
  }
  if (
    has("time", "latency", "duration") ||
    label.includes("지연시간") ||
    /^(?:ms|sec|s)(?:$|[/])/iu.test(unit ?? "")
  )
    return { question: "latency", unit: unit || "ms", direction: "lower" } as const;
  return { question: "general", unit: unit || "1", direction: "higher" } as const;
}

export function chartCaption(head: string[], kind: string, x: number, y: number) {
  return [
    kind === "bar" ? tr("막대") : kind === "line" ? tr("선") : tr("산점도"),
    [head[x], head[y]].join(" / "),
  ].join(" · ");
}

export function shortMeasure(text: string) {
  if (!/^-?(?:0|[1-9]\d*)\.\d{5,}$/u.test(text)) return text;
  const value = Number(text);
  if (!Number.isFinite(value) || Math.abs(value) >= 1e10) return text;
  if (value !== 0 && Math.abs(value) < 0.01) return value.toPrecision(3);
  return value.toFixed(2);
}
