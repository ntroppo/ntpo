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
import {
  buildDecisionFlowNodes,
  decisionDateText,
  decisionFlowSummaryText,
  decisionVerdictLabel,
  describeDecisionOutcome,
  summarizeDecisionFlow,
} from "../memory/decisionFlowModel";
import type { ExperimentMemoryEntry } from "../memory/experimentMemoryModel";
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
  .flow ol { list-style: none; margin: 12px 0 0; padding: 0; }
  .flow li { position: relative; padding: 0 0 18px 24px; overflow-wrap: anywhere; }
  .flow li:last-child { padding-bottom: 0; }
  .flow li:not(:last-child)::after { content: ""; position: absolute; left: 4px; top: 22px; bottom: -4px; border-left: 1px solid #cbd5e1; }
  .flow li::before { content: ""; position: absolute; left: 0; top: 9px; width: 9px; height: 9px; border-radius: 50%; background: #64748b; }
  .flow li.success::before { background: #47739a; }
  .flow li.failure::before { background: #b91c1c; }
  .flow p { margin: 2px 0; }
  .flow .verdict { font-size: 0.85rem; font-weight: 600; color: #475569; }
  .flow .success .verdict, .flow .success .outcome { color: #3a6084; }
  .flow .failure .verdict, .flow .failure .outcome { color: #991b1b; }
  .flow .label { color: #64748b; }
  @media print {
    .flow { break-inside: auto; page-break-inside: auto; }
    .flow li { break-inside: avoid; page-break-inside: avoid; }
    .flow li::before { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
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

/** Server names stay out: the report is a file people pass on. */
export function decisionFlowHtml(
  entries: ReadonlyArray<ExperimentMemoryEntry>,
  ko: boolean,
): string {
  if (entries.length === 0) return "";
  const steps = buildDecisionFlowNodes(entries)
    .map((node) => {
      const segment = (label: string, text: string | null, tone = "") =>
        text ? [`<span${tone}><span class="label">${label}</span> ${escapeHtml(text)}</span>`] : [];
      const chain = [
        ...segment(ko ? "결정" : "Decision", node.decision),
        ...segment(ko ? "실행" : "Action", node.action),
        ...segment(ko ? "결과" : "Outcome", node.outcome ?? node.note, ' class="outcome"'),
      ].join(" → ");
      const verdict = [
        decisionVerdictLabel(node.verdict, ko),
        ...(node.doNotRetry ? [ko ? "재시도 금지" : "Do not retry"] : []),
      ].join(" · ");
      const date = decisionDateText(node.createdAt, ko);
      return [
        `<li class="${node.verdict}">`,
        `<p>#${node.step} <strong>${escapeHtml(node.title)}</strong> <span class="verdict">${verdict}</span>`,
        date ? ` <time class="meta">${escapeHtml(date)}</time></p>` : "</p>",
        `<p>${chain}</p>`,
        node.action && !node.outcome
          ? `<p class="meta">${escapeHtml(describeDecisionOutcome(node, ko))}</p>`
          : "",
        node.outcome
          ? segment(ko ? "메모" : "Note", node.note)
              .map((n) => `<p>${n}</p>`)
              .join("")
          : "",
        "</li>",
      ].join("");
    })
    .join("");
  return `<section class="flow"><h2>${ko ? "결정 흐름" : "Decision flow"}</h2><p class="meta">${decisionFlowSummaryText(summarizeDecisionFlow(entries), ko)}</p><ol>${steps}</ol></section>`;
}
