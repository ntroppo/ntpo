import {
  buildChartSvgMarkup,
  escapeXml as escapeHtml,
  parseChartSpec,
} from "~/components/chat/markdownChartModel";
import {
  parseAndSanitizeSvg,
  type SafeSvgNode,
  serializeSafeSvg,
} from "~/components/chat/markdownSvgModel";
import type { PinnedVisualItem } from "../study/pinnedVisualsStore";
import {
  type RunCompareMatrix,
  runCompareCellText,
  runCompareHeading,
  runCompareNote,
  runCompareRowLabel,
  runCompareSummary,
  runStartedText,
} from "./runAutoCompareModel";

/** Print rules here follow the report's own, so they win over its `section` and `svg` rules. */
export const REPORT_SECTION_CSS = `
  .compare-scroll { overflow-x: auto; }
  .compare th, .compare td { text-align: right; vertical-align: bottom; font-variant-numeric: tabular-nums; }
  .compare td { white-space: nowrap; }
  .compare th { background: none; overflow-wrap: anywhere; }
  .compare th:first-child { text-align: left; font-weight: 500; color: #475569; }
  .compare thead th { border-bottom-color: #94a3b8; }
  .compare .best { background: #f0fdf4; }
  .compare .row-best { color: #166534; font-weight: 700; }
  .compare time { display: block; white-space: nowrap; color: #64748b; font-size: 0.78rem; font-weight: 400; }
  .best-label { display: block; color: #166534; font-size: 0.78rem; font-weight: 700; }
  .pin { margin: 0; padding: 14px 0; }
  .pin + .pin { border-top: 1px solid #e2e8f0; }
  .pin figcaption { margin-bottom: 8px; font-weight: 600; overflow-wrap: anywhere; }
  .pin svg { display: block; max-width: 100%; height: auto; }
  @media print {
    .compare-scroll { overflow: visible; }
    .compare { font-size: 8.5pt; }
    .compare th, .compare td { padding: 5px 6px; }
    .compare thead { display: table-header-group; }
    .compare tr { break-inside: avoid; page-break-inside: avoid; }
    .compare .best { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .pins { break-inside: auto; page-break-inside: auto; }
    .pin { break-inside: avoid; page-break-inside: avoid; }
    .pin figcaption { break-after: avoid; page-break-after: avoid; }
    .pin svg { max-height: 220mm; }
  }
`;

export function runCompareHtml(
  matrix: RunCompareMatrix,
  metric: string,
  unit: string,
  ko: boolean,
): string {
  const tone = (index: number, extra = "") => {
    const names = [index === matrix.bestIndex ? "best" : "", extra].filter(Boolean);
    return names.length ? ` class="${names.join(" ")}"` : "";
  };
  const head = matrix.runs
    .map(
      (run, index) =>
        `<th scope="col"${tone(index)}>${index === matrix.bestIndex ? `<span class="best-label">${ko ? "최고" : "Best"}</span>` : ""}${escapeHtml(run.conditionLabel)}<time>${escapeHtml(runStartedText(run, ko))}</time></th>`,
    )
    .join("");
  const body = matrix.rows
    .map((row) => {
      const cells = matrix.runs
        .map(
          (_, index) =>
            `<td${tone(index, index === row.bestIndex ? "row-best" : "")}>${escapeHtml(runCompareCellText(matrix, row, index, unit, ko))}</td>`,
        )
        .join("");
      return `<tr><th scope="row">${escapeHtml(runCompareRowLabel(row, ko))}</th>${cells}</tr>`;
    })
    .join("");
  const note = runCompareNote(matrix, ko);
  return `<section><h2>${runCompareHeading(ko)}</h2><p class="meta">${escapeHtml(runCompareSummary(matrix, metric, unit, ko))}</p><div class="compare-scroll"><table class="compare"><thead><tr><th scope="col">${ko ? "지표" : "Metric"}</th>${head}</tr></thead><tbody>${body}</tbody></table></div>${note ? `<p class="meta">${note}</p>` : ""}</section>`;
}

/** Two drawings may both define `#a`; in one document the second would use the first's. */
function scopeSvgIds(node: SafeSvgNode, prefix: string): SafeSvgNode {
  if (node.kind === "text") return node;
  const attrs = Object.fromEntries(
    Object.entries(node.attrs).map(([name, value]) => [
      name,
      name === "id"
        ? prefix + value
        : value.replace(/url\s*\(\s*['"]?#([\w-]+)['"]?\s*\)/giu, `url(#${prefix}$1)`),
    ]),
  );
  return { ...node, attrs, children: node.children.map((child) => scopeSvgIds(child, prefix)) };
}

function pinnedVisualMarkup(item: PinnedVisualItem, prefix: string): string | null {
  if (item.kind === "svg") {
    const root = parseAndSanitizeSvg(item.code);
    return root && serializeSafeSvg(scopeSvgIds(root, prefix));
  }
  const spec = parseChartSpec(item.code, item.language);
  // The caption shows the title.
  return spec && buildChartSvgMarkup({ ...spec, title: undefined });
}

/** Only sanitized or escaped markup leaves here; a visual that cannot be read becomes a note. */
export function pinnedVisualsHtml(items: ReadonlyArray<PinnedVisualItem>, ko: boolean): string {
  if (items.length === 0) return "";
  const figures = items
    .map((item, index) => {
      const visual =
        pinnedVisualMarkup(item, `pin${index + 1}-`) ??
        `<p class="meta">${ko ? "이 시각화를 표시할 수 없어요." : "This visual can't be displayed."}</p>`;
      return `<figure class="pin"><figcaption>${escapeHtml(item.title)}</figcaption>${visual}</figure>`;
    })
    .join("");
  return `<section class="pins"><h2>${ko ? "대화에서 고정한 시각화" : "Pinned from chat"}</h2>${figures}</section>`;
}
