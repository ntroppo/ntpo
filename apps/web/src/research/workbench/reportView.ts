import type { Brief } from "../../../../../packages/research-workbench-core/src/tableBrief.ts";
import type {
  Claim,
  Comparison,
  Version,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { effectivePairs } from "../../../../../packages/research-workbench-core/src/model.ts";
import { equation } from "./reportMath";
import { tr } from "./translations";

export type Entry = { file: Version["files"][number]; summary: Brief | null };
export type Chart = {
  file: string;
  label: string;
  // 1-based CSV column; with a point's record it locates the cell a bar was drawn from.
  column?: number;
  points: { label: string; value: number; accent: boolean; record?: number }[];
};
export type Block = { line: number; key: string; caption: string } & (
  | { tex: string }
  | { chart: Chart }
);
export function comparisonsFor(
  version: Version,
  claims: Claim[],
  comparisons: Comparison[],
  hidden: Record<string, number[]> | undefined,
) {
  const blocks: Block[] = [];
  const current = comparisons.filter((c) => c.version === version.id);
  for (const claim of claims) {
    const locator = claim.source.locator;
    if (claim.version !== version.id || locator.kind !== "markdown_span") continue;
    for (const { comparison: c, index } of effectivePairs(current, claim.id)) {
      const candidate = c.candidates[index];
      if (!candidate) continue;
      if (
        [c.base, candidate].some((ref) => {
          const file = version.files.find((f) => f.name === ref.file);
          return !file || hidden?.[file.sha]?.includes(ref.column - 1);
        })
      )
        continue;
      const math = equation(c, index);
      if (!math) continue;
      const name = (ref: typeof c.base) => ref.conditions.model || tr("행") + " " + ref.record;
      const description = math.relative
        ? c.base.direction === "lower"
          ? tr("감소율")
          : tr("증가율")
        : tr("차이");
      blocks.push({
        line: locator.line,
        key: c.id + "-" + index,
        caption:
          name(c.base) +
          " → " +
          name(candidate) +
          " · " +
          (c.question === "latency" ? tr("응답 시간") + " " : "") +
          description +
          " (" +
          math.resultUnit +
          ")",
        tex: math.tex,
      });
    }
  }
  return blocks;
}

// The view describes presentation, never supplies a measurement, formula, URL or HTML.
// Resolve each unique anchor and complete series against the current visible evidence.
function readSpec(raw: string | null): unknown[] {
  if (!raw || raw.length > 16384) return [];
  let spec: unknown;
  try {
    spec = JSON.parse(raw);
  } catch {
    return [];
  }
  if (
    !spec ||
    typeof spec !== "object" ||
    !("version" in spec) ||
    spec.version !== 1 ||
    !("blocks" in spec) ||
    !Array.isArray(spec.blocks) ||
    spec.blocks.length > 16
  )
    return [];
  return spec.blocks;
}
export function flagColumn(raw: string | null, file: Entry["file"]) {
  for (const block of readSpec(raw)) {
    if (
      !block ||
      typeof block !== "object" ||
      !("file" in block) ||
      block.file !== file.name ||
      !("emphasis" in block)
    )
      continue;
    const emphasis = block.emphasis;
    if (!emphasis || typeof emphasis !== "object" || !("column" in emphasis)) continue;
    return file.columns?.findIndex((name) => name === emphasis.column) ?? -1;
  }
  return -1;
}
export function resolveViews(
  raw: string | null,
  body: string,
  tables: Entry[],
  hidden?: Record<string, number[]>,
): Block[] {
  const blocks: Block[] = [];
  const used = new Set<string>();
  for (const candidate of readSpec(raw)) {
    if (!candidate || typeof candidate !== "object") continue;
    const item = candidate as Record<string, unknown>;
    if (typeof item.file !== "string") continue;
    if (
      typeof item.after !== "string" ||
      !item.after.trim() ||
      item.after.length > 256 ||
      item.after.includes("\n") ||
      used.has(item.file)
    )
      continue;
    const pos = body.indexOf(item.after);
    if (pos < 0 || pos !== body.lastIndexOf(item.after)) continue;
    const { summary, file } = tables.find((t) => t.file.name === item.file) ?? {};
    const metric = summary?.metrics.find((m) => m.name === item.column);
    if (
      !file ||
      !summary ||
      summary.mixed ||
      !metric ||
      !metric.points.length ||
      metric.points.length !== summary.rows ||
      summary.metrics.filter((m) => m.name === item.column).length !== 1
    )
      continue;
    const labels = new Set(metric.points.map((p) => p.label));
    if (labels.size !== summary.rows || labels.has("")) continue;
    const chart: Chart = {
      file: item.file,
      label: file.name.replace(/\.csv$/iu, "") + " · " + (metric.name + " " + summary.unit).trim(),
      points: [],
    };
    if (item.kind === "bars") {
      if (item.emphasis !== undefined && (!item.emphasis || typeof item.emphasis !== "object"))
        continue;
      const accent = item.emphasis as Record<string, unknown> | undefined;
      const column = file.columns?.findIndex((name) => name === accent?.column) ?? -1;
      if (accent !== undefined) {
        if (
          typeof accent?.value !== "string" ||
          !accent.value ||
          column < 0 ||
          hidden?.[file.sha]?.includes(column) ||
          file.columns?.filter((x) => x === accent.column).length !== 1 ||
          summary.flags?.column !== column ||
          summary.flags.values.length !== summary.rows
        )
          continue;
        chart.label +=
          " · " + tr("강조") + " = " + file.columns?.[column] + " (" + accent.value + ")";
      }
      chart.column = metric.column;
      chart.points = metric.points.map((p) => ({
        label: p.label,
        value: p.value,
        record: p.record,
        accent: column >= 0 && summary.flags?.values[p.record - 2] === accent?.value,
      }));
    } else if (item.kind === "paired") {
      const { base, next } = item;
      if (
        typeof base !== "string" ||
        typeof next !== "string" ||
        !base ||
        !next ||
        base === next ||
        base.includes(" · ") ||
        next.includes(" · ")
      )
        continue;
      for (const p of metric.points) {
        const suffix = " · " + base;
        if (!p.label.endsWith(suffix)) continue;
        const label = p.label.slice(0, -suffix.length);
        const other = metric.points.find((q) => q.label === label + " · " + next);
        if (!label || !other || !Number.isFinite(p.value - other.value)) continue;
        chart.points.push({ label, value: p.value - other.value, accent: false });
      }
      if (chart.points.length * 2 !== summary.rows) continue;
      chart.label += " · " + base + " − " + next;
    } else continue;
    used.add(item.file);
    blocks.push({
      line: body.slice(0, pos).split("\n").length,
      key: item.file,
      caption: chart.label,
      chart,
    });
  }
  return blocks;
}
