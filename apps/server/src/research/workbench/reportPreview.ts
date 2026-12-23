import type {
  ReportPreview,
  Version,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { tableBrief } from "./importWorker.ts";
import { sourceText } from "./review.ts";

const inline = (line: string) =>
  line
    .replace(/!\[[^\]]*\]\([^)]*\)/gu, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/[*_`~]+/gu, "")
    .replace(/<[^>]+>/gu, "")
    .trim();

export function outline(text: string) {
  const lines = text.replace(/^---\n[\s\S]*?\n---\n/u, "").split(/\r?\n/u);
  const headings: string[] = [];
  const paragraph: string[] = [];
  let fence = false;
  let done = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^(```|~~~)/u.test(line)) {
      fence = !fence;
      if (paragraph.length) done = true;
      continue;
    }
    if (fence) continue;
    const heading = /^(#{2,3})\s+(.+?)\s*#*$/u.exec(line);
    if (heading) {
      if (headings.length < 8) headings.push(inline(heading[2] ?? ""));
      if (paragraph.length) done = true;
      continue;
    }
    if (done) continue;
    if (!line || line.startsWith("#") || line.startsWith("|") || /^[-*_]{3,}$/u.test(line)) {
      if (paragraph.length) done = true;
      continue;
    }
    const text = inline(line.replace(/^(>\s*|[-*+]\s+|\d+[.)]\s+)/u, ""));
    if (text) paragraph.push(text);
  }
  const summary = paragraph.join(" ");
  return {
    summary: summary.length > 320 ? summary.slice(0, 319).trimEnd() + "…" : summary,
    headings: headings.filter(Boolean),
  };
}

// Only project a small, complete series (or its real extrema) into the gallery.
// Avoid scanning large artifacts or exporting masked labels for a thumbnail.
function coverFigure(root: string, version: Version, hidden: Record<string, number[]>) {
  const table = version.files.find(
    (f) => f.kind === "csv" && f.size <= 512 * 1024 && !hidden[f.sha]?.length,
  );
  if (!table) return;
  try {
    const brief = tableBrief(root, table, [], -1);
    const metric = brief.metrics.find((m) => m.count >= 2);
    if (!metric) return;
    const points =
      metric.points.length >= 2 && metric.points.length <= 4
        ? metric.points
        : [metric.low, metric.high];
    return {
      extremes: points !== metric.points,
      name: metric.name,
      unit: brief.unit,
      points: points.map(({ label, value, record }) => ({
        label: label.slice(0, 48) || "#" + record,
        value,
      })),
    };
  } catch {
    // A missing optional table must not hide a usable document.
    return;
  }
}

export function reportPreview(
  root: string,
  version: Version,
  hidden: Record<string, number[]> = {},
): ReportPreview {
  const files = version.files.filter((file) => file.name !== "ntpo-ui.json");
  const main =
    files.find((file) => file.kind === "markdown" && /^report\.md$/iu.test(file.name)) ??
    files.find((file) => file.kind === "markdown");
  const figure = coverFigure(root, version, hidden);
  return {
    ...(figure ? { figure } : {}),
    ...(main ? outline(sourceText(root, main)) : { summary: "", headings: [] }),
    files: files.map((file) => file.name),
  };
}
