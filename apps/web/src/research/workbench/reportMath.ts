import type { Comparison } from "../../../../../packages/research-workbench-core/src/model.ts";
import { convert } from "../../../../../packages/research-workbench-core/src/metricMath.ts";

function number(n: number, digits: number) {
  if (!n) return "0";
  if (Math.abs(n) < 0.01 || Math.abs(n) >= 1e8)
    return n.toExponential(3).replace(/e\+?(-?\d+)$/u, "\\cdot10^{$1}");
  return String(Number(n.toFixed(digits)));
}

// Only numeric values from condition-checked pairs enter TeX. Labels and units stay text.
export function equation(comparison: Comparison, index: number) {
  const pair = comparison.results[index],
    a = comparison.metrics?.[0],
    b = comparison.metrics?.[index + 1];
  if (pair?.status !== "comparable" || !pair.math || !a || !b || a.direction !== b.direction)
    return null;
  const converted = convert(b.value, b.unit, a.unit);
  if (converted === null || ![a.value, converted, pair.math.diff].every(Number.isFinite))
    return null;
  const relative = a.value > 0 && pair.math.improvement !== null && pair.math.unit !== "%p";
  const value = relative ? pair.math.improvement : pair.math.diff;
  if (value === null || !Number.isFinite(value)) return null;
  let digits = 2;
  while (
    digits < 8 &&
    a.value !== converted &&
    number(a.value, digits) === number(converted, digits)
  )
    digits++;
  const base = number(a.value, digits),
    next = number(converted, digits);
  if (base === next && a.value !== converted) return null;
  const [first, last] = relative && a.direction === "lower" ? [base, next] : [next, base];
  const difference = first + " - " + (last.startsWith("-") ? "(" + last + ")" : last);
  const result = number(value, 2);
  return {
    relative,
    unit: a.unit,
    resultUnit: relative ? "%" : pair.math.unit,
    tex: relative
      ? "\\frac{" + difference + "}{" + base + "}\\times 100 \\approx " + result + "\\%"
      : difference + " \\approx " + result + (pair.math.unit === "%p" ? "\\,\\%\\mathrm{p}" : ""),
  };
}

export type MathRun = { start: number; end: number; tex: string; display: boolean };
// Bound TeX and skip code. Offsets always refer to the original unmodified Markdown.
export function mathRuns(text: string) {
  const runs: MathRun[] = [];
  let fence = "";
  const tokens =
    /^(?: {0,3})(?:`{3,}|~{3,})[^\n]*|`+[^`\n]*`+|(?<!\\)(?:\$\$([^$]{1,2048}?)\$\$|\\\[([\s\S]{1,2048}?)\\\]|\\\(([^\n]{1,1024}?)\\\)|\$(?!\s)([^$\n]{1,1024}?)(?<!\s)\$(?!\d))/gmu;
  for (const match of text.matchAll(tokens)) {
    const src = match[0],
      marker = src.trimStart()[0];
    if (marker === "`" || marker === "~") {
      const tag = src.trimStart().match(/^(?:`{3,}|~{3,})/u)?.[0];
      if (tag && !src.trimStart().slice(tag.length).includes("`")) {
        if (!fence) fence = tag;
        else if (src.trim() === tag && tag.startsWith(fence)) fence = "";
      }
      continue;
    }
    if (fence) continue;
    const tex = match[1] ?? match[2] ?? match[3] ?? match[4];
    if (!tex?.trim()) continue;
    runs.push({
      start: match.index,
      end: match.index + src.length,
      tex,
      display: !!(match[1] || match[2]),
    });
    if (runs.length === 128) break;
  }
  return runs;
}
