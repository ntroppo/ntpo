import type { ResearchStudyRun, StudyView } from "@ntpo/contracts";
import {
  computeWelchComparison,
  formatWelchP,
  type ComparisonInference,
} from "../study/studyInference";
import type { PinnedVisualItem } from "../study/pinnedVisualsStore";
import { buildExperimentLogTimeline } from "../memory/experimentLogTimeline";
import type { ExperimentMemoryEntry } from "../memory/experimentMemoryModel";
import {
  experimentLogTimelineHtml,
  pinnedVisualsHtml,
  REPORT_SECTION_CSS,
  runCompareHtml,
} from "./reportHtmlSections";
import { buildRunAutoCompareMatrix } from "./runAutoCompareModel";
import {
  changeLabel,
  clipSvgText,
  fitSvgText,
  formatNum,
  hasFailedCheck,
  measureStats,
  measureText,
  secondaryMetricsOf,
  type MeasureStats,
  type SecondaryMetricView,
} from "../study/studyStats";

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const csvCell = (value: string | number | null | undefined): string => {
  // A spreadsheet runs a text cell that starts like a formula; measured numbers stay numbers.
  const risky = typeof value === "string" && /^[=+\-@\t\r]/u.test(value);
  const s = value == null ? "" : risky ? `'${value}` : String(value);
  return /[",\r\n]/u.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

/** Welch statistics, or null when identical repeats leave no variance to test against. */
function inferenceOf(
  from: number,
  baseline: MeasureStats,
  to: number,
  condition: MeasureStats,
): ComparisonInference | null {
  const result = computeWelchComparison(
    { mean: from, stdDev: baseline.stdDev, n: baseline.sampleCount },
    { mean: to, stdDev: condition.stdDev, n: condition.sampleCount },
  );
  return result && result.se > 0 ? result : null;
}

const syntheticLabel = (ko: boolean) => (ko ? "데모 · 합성 데이터" : "Demo · Synthetic data");

const differenceUnit = (unit: string, ko: boolean) =>
  unit === "%" ? (ko ? "%p" : " pp") : unit ? ` ${unit}` : "";

const assessmentLabel = (assessment: StudyView["assessment"], ko: boolean) => {
  const map: Record<StudyView["assessment"], readonly [string, string]> = {
    supported: ["Supported under these conditions", "이 조건에서 가설을 지지함"],
    contradicted: ["Evidence against the hypothesis", "가설에 반하는 증거"],
    inconclusive: ["Inconclusive", "결론을 내릴 수 없음"],
    unassessed: ["No experiment result", "실험 결과 없음"],
  };
  return map[assessment][ko ? 1 : 0];
};

function renderBarParts(
  baseline: { label: string; value: number; stdDev: number | null; samples: readonly number[] },
  condition: { label: string; value: number; stdDev: number | null; samples: readonly number[] },
  unit: string,
): { body: string; width: number; height: number } {
  const bars = [
    { ...baseline, accent: false },
    { ...condition, accent: true },
  ];
  const extents = bars.flatMap((b) => [
    b.value - (b.stdDev ?? 0),
    b.value + (b.stdDev ?? 0),
    ...b.samples,
  ]);
  const min = Math.min(0, ...extents);
  const max = Math.max(0, ...extents);
  const span = max - min || 1;
  const w = 640;
  const labelW = 140;
  const valueW = 140;
  const plotW = w - labelW - valueW;
  const rowH = 42;
  const h = 24 + bars.length * rowH;
  const toX = (v: number) => labelW + ((v - min) / span) * plotW;
  const zeroX = toX(0);

  const items = bars
    .map((b, i) => {
      const y = 16 + i * rowH;
      const midY = y + 14;
      const x1 = toX(Math.min(0, b.value));
      const x2 = toX(Math.max(0, b.value));
      const barW = Math.max(2, x2 - x1);
      const valueText = measureText(b.value, unit, b.stdDev);
      // A moderately long name is condensed, so conditions that differ at the end stay distinct.
      const label = clipSvgText(b.label, 190, 13);
      const fill = b.accent ? "#2563eb" : "#94a3b8";
      const whisker =
        b.stdDev && b.stdDev > 0
          ? `<g stroke="#0f172a" stroke-width="1.5">` +
            `<line x1="${toX(b.value - b.stdDev).toFixed(1)}" y1="${midY}" x2="${toX(b.value + b.stdDev).toFixed(1)}" y2="${midY}" />` +
            `<line x1="${toX(b.value - b.stdDev).toFixed(1)}" y1="${midY - 5}" x2="${toX(b.value - b.stdDev).toFixed(1)}" y2="${midY + 5}" />` +
            `<line x1="${toX(b.value + b.stdDev).toFixed(1)}" y1="${midY - 5}" x2="${toX(b.value + b.stdDev).toFixed(1)}" y2="${midY + 5}" />` +
            `</g>`
          : "";
      const dots =
        b.samples.length >= 2
          ? b.samples
              .map((s, idx) => {
                const offset = (((idx * 0.618034 + 0.15) % 1) - 0.5) * 14;
                return `<circle cx="${toX(s).toFixed(1)}" cy="${(midY + offset).toFixed(1)}" r="2.8" fill="#0f172a" stroke="#ffffff" stroke-width="1" />`;
              })
              .join("")
          : "";
      return (
        `<text x="${labelW - 10}" y="${midY + 4}" text-anchor="end" font-size="13" fill="#334155"${fitSvgText(label, labelW - 12, 13)}>${escapeHtml(label)}</text>` +
        `<rect x="${labelW}" y="${y + 4}" width="${plotW}" height="20" rx="4" fill="#f1f5f9" />` +
        `<rect x="${x1.toFixed(1)}" y="${y + 4}" width="${barW.toFixed(1)}" height="20" rx="4" fill="${fill}" />` +
        whisker +
        dots +
        `<text x="${labelW + plotW + 10}" y="${midY + 4}" text-anchor="start" font-size="13" font-weight="600" fill="#0f172a"${fitSvgText(valueText, valueW - 12, 13)}>${escapeHtml(valueText)}</text>`
      );
    })
    .join("");

  return {
    width: w,
    height: h,
    body: `<line x1="${zeroX.toFixed(1)}" y1="8" x2="${zeroX.toFixed(1)}" y2="${h - 8}" stroke="#cbd5e1" stroke-width="1" />${items}`,
  };
}

function renderBarSvg(
  baseline: { label: string; value: number; stdDev: number | null; samples: readonly number[] },
  condition: { label: string; value: number; stdDev: number | null; samples: readonly number[] },
  unit: string,
): string {
  const { body, width, height } = renderBarParts(baseline, condition, unit);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Comparison chart" style="width:100%;max-width:680px;height:auto;display:block">${body}</svg>`;
}

function renderProgressionParts(
  runs: ReadonlyArray<ResearchStudyRun>,
): { body: string; width: number; height: number } | null {
  const ordered = runs
    .filter((r) => r.baselineValue != null || r.conditionValue != null)
    .toSorted((a, b) => a.startedAt - b.startedAt);
  if (ordered.length < 2) return null;
  const vals = ordered.flatMap((r) =>
    [r.baselineValue, r.conditionValue].filter((v): v is number => v != null && Number.isFinite(v)),
  );
  if (vals.length === 0) return null;
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const pad = (rawMax - rawMin) * 0.14 || Math.abs(rawMax) * 0.1 || 1;
  const minY = rawMin - pad;
  const maxY = rawMax + pad;
  const spanY = maxY - minY || 1;
  const w = 640;
  const h = 210;
  const left = 64;
  const right = 28;
  const top = 18;
  const bottom = 32;
  const plotW = w - left - right;
  const plotH = h - top - bottom;
  const step = plotW / (ordered.length - 1);
  const toX = (i: number) => left + i * step;
  const last = ordered.length - 1;
  const every = Math.ceil(28 / step);
  const axisLabel = (v: number) => {
    const text = formatNum(v);
    return text.length > 8 ? v.toExponential(2) : text;
  };
  const toY = (v: number) => top + plotH - ((v - minY) / spanY) * plotH;

  const path = (pick: (r: ResearchStudyRun) => number | null) => {
    const pts: string[] = [];
    ordered.forEach((r, i) => {
      const v = pick(r);
      if (v == null) return;
      pts.push(`${pts.length ? "L" : "M"}${toX(i).toFixed(1)},${toY(v).toFixed(1)}`);
    });
    return pts.join(" ");
  };

  const labels = ordered
    .map(
      (r, i) =>
        (i === 0 || i === last || (i % every === 0 && last - i >= every)
          ? `<text x="${toX(i).toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#64748b">R${i + 1}</text>`
          : "") +
        (r.baselineValue != null
          ? `<circle cx="${toX(i).toFixed(1)}" cy="${toY(r.baselineValue).toFixed(1)}" r="3.5" fill="#94a3b8" />`
          : "") +
        (r.conditionValue != null
          ? `<circle cx="${toX(i).toFixed(1)}" cy="${toY(r.conditionValue).toFixed(1)}" r="4" fill="#2563eb" stroke="#ffffff" stroke-width="1" />`
          : ""),
    )
    .join("");

  return {
    width: w,
    height: h,
    body:
      `<line x1="${left}" y1="${toY(rawMax).toFixed(1)}" x2="${w - right}" y2="${toY(rawMax).toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 3" />` +
      `<line x1="${left}" y1="${toY(rawMin).toFixed(1)}" x2="${w - right}" y2="${toY(rawMin).toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 3" />` +
      `<text x="${left - 8}" y="${toY(rawMax).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">${escapeHtml(axisLabel(rawMax))}</text>` +
      `<text x="${left - 8}" y="${toY(rawMin).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">${escapeHtml(axisLabel(rawMin))}</text>` +
      `<path d="${path((r) => r.baselineValue)}" fill="none" stroke="#94a3b8" stroke-width="1.75" />` +
      `<path d="${path((r) => r.conditionValue)}" fill="none" stroke="#2563eb" stroke-width="2.25" />` +
      labels,
  };
}

function renderProgressionSvg(runs: ReadonlyArray<ResearchStudyRun>, unit: string): string {
  const parts = renderProgressionParts(runs);
  if (!parts) return "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${parts.width} ${parts.height}" role="img" aria-label="Progression chart (${escapeHtml(unit)})" style="width:100%;max-width:680px;height:auto;display:block">${parts.body}</svg>`;
}

const assessmentTone: Record<StudyView["assessment"], { bg: string; fg: string }> = {
  supported: { bg: "#dcfce7", fg: "#166534" },
  contradicted: { bg: "#fee2e2", fg: "#991b1b" },
  inconclusive: { bg: "#fef3c7", fg: "#92400e" },
  unassessed: { bg: "#f1f5f9", fg: "#334155" },
};

/** Builds a standalone vector figure SVG suitable for papers, slides, and Notion embeds. */
export function buildStudyChartSvg({
  view,
  runs,
  ko,
}: {
  readonly view: StudyView;
  readonly runs: ReadonlyArray<ResearchStudyRun>;
  readonly lowerIsBetter?: boolean | undefined;
  readonly ko: boolean;
}): string | null {
  const m = view.material;
  const { baseline, condition } = m.comparison;
  const unit = baseline?.unit ?? condition?.unit ?? "";
  const metric = baseline?.metric ?? condition?.metric ?? "";
  const baseStats = measureStats(baseline);
  const condStats = measureStats(condition);
  const barParts =
    baseline?.value != null && condition?.value != null
      ? renderBarParts(
          {
            label: baseline.condition,
            value: baseline.value,
            stdDev: baseStats.stdDev,
            samples: baseStats.samples,
          },
          {
            label: condition.condition,
            value: condition.value,
            stdDev: condStats.stdDev,
            samples: condStats.samples,
          },
          unit,
        )
      : null;
  const progParts = runs.length >= 2 ? renderProgressionParts(runs) : null;
  if (!barParts && !progParts) return null;

  const canCompare =
    view.comparable &&
    m.comparison.compatible &&
    baseline?.value != null &&
    condition?.value != null &&
    baseline.unit === condition.unit &&
    baseline.metric === condition.metric &&
    !hasFailedCheck(m.checks);
  const delta =
    canCompare && baseline?.value != null && condition?.value != null
      ? changeLabel(baseline.value, condition.value, unit, ko)
      : null;
  const badge = assessmentLabel(view.assessment, ko);
  const tone = assessmentTone[view.assessment];
  const badgeW = Math.max(96, Math.min(280, badge.length * (ko ? 12 : 7.5) + 24));
  const title = clipSvgText(m.question, 640, 15);

  const width = 680;
  let y = 84;
  const sections: string[] = [];

  if (barParts) {
    sections.push(
      `<text x="20" y="${y}" font-size="12" font-weight="600" fill="#475569">${ko ? "측정값 비교" : "Comparison"}</text>`,
      `<g transform="translate(20, ${y + 6})">${barParts.body}</g>`,
    );
    y += barParts.height + 24;
  }

  if (progParts) {
    if (barParts) {
      sections.push(
        `<line x1="20" y1="${y - 8}" x2="${width - 20}" y2="${y - 8}" stroke="#e2e8f0" />`,
      );
      y += 10;
    }
    sections.push(
      `<text x="20" y="${y}" font-size="12" font-weight="600" fill="#475569">${ko ? "실행 추이" : "Run progression"}${unit ? ` (${escapeHtml(unit)})` : ""}</text>`,
      `<g transform="translate(20, ${y + 8})">${progParts.body}</g>`,
    );
    y += progParts.height + 22;
  }

  const footerY = y + 6;
  const totalH = footerY + 20;
  const caption = [
    "ntpo",
    m.synthetic ? syntheticLabel(ko) : null,
    metric || null,
    view.proposal.target || null,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" · ");

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${totalH}" width="${width}" height="${totalH}" role="img" aria-label="${escapeHtml(m.question)}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif">` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${totalH - 1}" rx="12" fill="#ffffff" stroke="#e2e8f0" />` +
    `<text x="20" y="30" font-size="15" font-weight="700" fill="#0f172a">${escapeHtml(title)}</text>` +
    `<rect x="20" y="42" width="${badgeW.toFixed(0)}" height="22" rx="11" fill="${tone.bg}" />` +
    `<text x="${(20 + badgeW / 2).toFixed(1)}" y="57" text-anchor="middle" font-size="11.5" font-weight="600" fill="${tone.fg}">${escapeHtml(badge)}</text>` +
    (delta
      ? `<text x="${(32 + badgeW).toFixed(1)}" y="57" font-size="12.5" font-weight="700" fill="#0f172a">Δ ${escapeHtml(delta)}</text>`
      : "") +
    sections.join("") +
    `<line x1="20" y1="${footerY - 12}" x2="${width - 20}" y2="${footerY - 12}" stroke="#f1f5f9" />` +
    `<text x="20" y="${footerY + 4}" font-size="11" fill="#64748b">${escapeHtml(caption)}</text>` +
    `</svg>`
  );
}

export function buildStandaloneHtmlReport({
  view,
  runs,
  secondaryMetrics,
  lowerIsBetter,
  pinnedVisuals = [],
  decisionEntries = [],
  ko,
}: {
  readonly view: StudyView;
  readonly runs: ReadonlyArray<ResearchStudyRun>;
  readonly secondaryMetrics?: ReadonlyArray<SecondaryMetricView> | undefined;
  readonly lowerIsBetter?: boolean | undefined;
  readonly pinnedVisuals?: ReadonlyArray<PinnedVisualItem> | undefined;
  readonly decisionEntries?: ReadonlyArray<ExperimentMemoryEntry> | undefined;
  readonly ko: boolean;
}): string {
  const m = view.material;
  const { baseline, condition } = m.comparison;
  const sec = secondaryMetrics ?? secondaryMetricsOf(m);
  const unit = baseline?.unit ?? condition?.unit ?? "";
  const baseStats = measureStats(baseline);
  const condStats = measureStats(condition);
  const canCompare =
    view.comparable &&
    m.comparison.compatible &&
    baseline?.value != null &&
    condition?.value != null &&
    baseline.unit === condition.unit &&
    baseline.metric === condition.metric &&
    !hasFailedCheck(m.checks);
  const delta =
    canCompare && baseline?.value != null && condition?.value != null
      ? changeLabel(baseline.value, condition.value, unit, ko)
      : null;

  const chartHtml =
    baseline?.value != null && condition?.value != null
      ? renderBarSvg(
          {
            label: baseline.condition,
            value: baseline.value,
            stdDev: baseStats.stdDev,
            samples: baseStats.samples,
          },
          {
            label: condition.condition,
            value: condition.value,
            stdDev: condStats.stdDev,
            samples: condStats.samples,
          },
          unit,
        )
      : "";
  const progressionHtml = runs.length >= 2 ? renderProgressionSvg(runs, unit) : "";
  const matrix = buildRunAutoCompareMatrix({
    runs,
    secondaryMetrics: sec,
    lowerIsBetter,
    unit,
    decisionId: view.proposal.decision,
  });
  const matrixHtml = matrix
    ? runCompareHtml(matrix, baseline?.metric ?? condition?.metric ?? "", unit, ko)
    : "";
  const kpiCards: string[] = [];
  if (baseline?.value != null) {
    const nNote = baseStats.sampleCount > 1 ? ` (n=${baseStats.sampleCount})` : "";
    kpiCards.push(
      `<div class="kpi-card"><div class="kpi-label">${escapeHtml(baseline.condition)}${escapeHtml(nNote)}</div><div class="kpi-val">${escapeHtml(measureText(baseline.value, unit, baseStats.stdDev))}</div></div>`,
    );
  }
  if (condition?.value != null) {
    const nNote = condStats.sampleCount > 1 ? ` (n=${condStats.sampleCount})` : "";
    kpiCards.push(
      `<div class="kpi-card"><div class="kpi-label">${escapeHtml(condition.condition)}${escapeHtml(nNote)}</div><div class="kpi-val">${escapeHtml(measureText(condition.value, unit, condStats.stdDev))}</div></div>`,
    );
  }
  if (canCompare && delta) {
    kpiCards.push(
      `<div class="kpi-card"><div class="kpi-label">${ko ? "변화량 (Δ)" : "Change (Δ)"}</div><div class="kpi-val">${escapeHtml(delta)}</div></div>`,
    );
  }
  if (kpiCards.length > 0 && view.proposal.target) {
    kpiCards.push(
      `<div class="kpi-card"><div class="kpi-label">${ko ? "실행 대상" : "Target"}</div><div class="kpi-val">${escapeHtml(view.proposal.target)}</div></div>`,
    );
  }
  const kpiHtml = kpiCards.length ? `<div class="kpi-grid">${kpiCards.join("")}</div>` : "";
  const inference =
    canCompare && baseline?.value != null && condition?.value != null
      ? inferenceOf(baseline.value, baseStats, condition.value, condStats)
      : null;
  const statsHtml = inference
    ? `<p class="meta">95% CI ${escapeHtml(
        `${inference.ciLow > 0 ? "+" : ""}${formatNum(inference.ciLow)} ~ ${inference.ciHigh > 0 ? "+" : ""}${formatNum(inference.ciHigh)}${differenceUnit(unit, ko)}`,
      )} · ${escapeHtml(formatWelchP(inference.pValue))} (df=${inference.df.toFixed(1)})${
        inference.hedgesG !== null ? ` · Hedges' g = ${Math.abs(inference.hedgesG).toFixed(2)}` : ""
      }${
        inference.smallSample
          ? ko
            ? "<br />표본이 적어(n&lt;5) 참고용 지표예요."
            : "<br />Small sample (n&lt;5); treat as directional."
          : ""
      }</p>`
    : "";

  const secondaryHtml = sec.length
    ? `<section><h2>${ko ? "보조 지표 및 보호 조건" : "Secondary & Guardrail Metrics"}</h2><table><thead><tr><th>${ko ? "지표" : "Metric"}</th><th>${ko ? "기준선" : "Baseline"}</th><th>${ko ? "실험" : "Condition"}</th><th>${ko ? "보호 조건" : "Guardrail"}</th></tr></thead><tbody>${sec
        .map((s) => {
          const u = s.unit ?? "";
          const g = s.guardrail
            ? `${escapeHtml(s.guardrail.operator)} ${escapeHtml(String(s.guardrail.threshold))}${u === "%" ? "%" : u ? ` ${escapeHtml(u)}` : ""} (${s.guardrail.passed === true ? (ko ? "통과" : "Pass") : s.guardrail.passed === false ? (ko ? "미달" : "Fail") : ko ? "미측정" : "Missing"})`
            : "-";
          return `<tr><td>${escapeHtml(s.metric)}</td><td>${s.baseline != null ? escapeHtml(measureText(s.baseline, u, s.baselineStdDev)) : "-"}</td><td>${s.condition != null ? escapeHtml(measureText(s.condition, u, s.conditionStdDev)) : "-"}</td><td>${g}</td></tr>`;
        })
        .join("")}</tbody></table></section>`
    : "";

  const checksHtml = m.checks.length
    ? `<section><h2>${ko ? "자동 검사" : "Checks"}</h2><ul>${m.checks
        .map(
          (c) =>
            `<li><strong>${escapeHtml(c.name)}</strong>: ${escapeHtml(c.status)} (${escapeHtml(c.evaluator)})</li>`,
        )
        .join("")}</ul></section>`
    : "";

  return `<!doctype html>
<html lang="${ko ? "ko" : "en"}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(m.question)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; background: #ffffff; max-width: 780px; margin: 0 auto; padding: 32px 20px; line-height: 1.65; }
  h1 { font-size: 1.6rem; margin: 0 0 8px; letter-spacing: -0.02em; }
  h2 { font-size: 1.1rem; margin: 28px 0 10px; padding-top: 16px; border-top: 1px solid #e2e8f0; }
  .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; background: #f1f5f9; font-size: 0.85rem; font-weight: 600; }
  .badge.supported { background: #dcfce7; color: #166534; }
  .badge.contradicted { background: #fee2e2; color: #991b1b; }
  .badge.inconclusive { background: #fef3c7; color: #92400e; }
  table { width: 100%; border-collapse: collapse; font-size: 0.92rem; margin-top: 8px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #e2e8f0; }
  th { background: #f8fafc; font-weight: 600; }
  .meta { color: #64748b; font-size: 0.85rem; }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 18px 0 6px; }
  .kpi-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
  .kpi-label { font-size: 0.75rem; color: #64748b; margin-bottom: 2px; }
  .kpi-val { font-size: 1.05rem; font-weight: 700; color: #0f172a; font-variant-numeric: tabular-nums; }
  code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 0.82rem; }
  footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid #e2e8f0; color: #64748b; font-size: 0.8rem; }
  @page { margin: 16mm 14mm; }
  @media print {
    body { max-width: none; padding: 0; font-size: 10.5pt; color: #0f172a; background: #ffffff; }
    section, table, svg, .kpi-grid, .kpi-card { break-inside: avoid; page-break-inside: avoid; }
    h1, h2 { break-after: avoid; page-break-after: avoid; }
    .badge, .kpi-card { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .badge { border: 1px solid currentColor; }
    footer { margin-top: 20px; }
  }${REPORT_SECTION_CSS}</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(m.question)}</h1>
    <p><span class="badge ${escapeHtml(view.assessment)}">${escapeHtml(assessmentLabel(view.assessment, ko))}</span>${delta ? ` <strong style="margin-left:8px">Δ ${escapeHtml(delta)}</strong>` : ""}</p>
    ${m.synthetic ? `<p><strong>${syntheticLabel(ko)}</strong></p>` : ""}
    <p class="meta">${ko ? "실행 상태" : "Execution"}: ${escapeHtml(m.execution)} · ${ko ? "대상" : "Target"}: ${escapeHtml(view.proposal.target)}</p>
  </header>
  ${kpiHtml}
  <section>
    <h2>${ko ? "결과 해석" : "Interpretation"}</h2>
    <p>${escapeHtml(m.interpretation)}</p>
  </section>
  ${chartHtml ? `<section><h2>${ko ? "측정값 비교" : "Comparison"}</h2>${chartHtml}${statsHtml}</section>` : ""}
  ${progressionHtml ? `<section><h2>${ko ? "실행 추이" : "Run progression"}</h2>${progressionHtml}</section>` : ""}
  ${matrixHtml}
  ${secondaryHtml}
  ${checksHtml}
  ${pinnedVisualsHtml(pinnedVisuals, ko)}
  ${experimentLogTimelineHtml(buildExperimentLogTimeline(decisionEntries), ko)}
  <section>
    <h2>${ko ? "한계" : "Limitations"}</h2>
    <p>${escapeHtml(m.limitation)}</p>
  </section>
  <section>
    <h2>${ko ? "다음 제안" : "Next proposal"}</h2>
    <p>${escapeHtml(m.next)}</p>
  </section>
  <footer>
    <p>Report digest: <code>${escapeHtml(view.digest)}</code></p>
    <p>Proposal digest: <code>${escapeHtml(view.proposal.digest)}</code> · Recipe: <code>${escapeHtml(view.proposal.recipe)}</code></p>
  </footer>
</body>
</html>`;
}

export function buildStudyCsv({
  view,
  runs,
  secondaryMetrics,
}: {
  readonly view: StudyView;
  readonly runs: ReadonlyArray<ResearchStudyRun>;
  readonly secondaryMetrics?: ReadonlyArray<SecondaryMetricView> | undefined;
}): string {
  const m = view.material;
  const sec = secondaryMetrics ?? secondaryMetricsOf(m);
  const lines: string[] = [
    ["section", "condition", "metric", "value", "unit", "std_dev", "sample", "note"]
      .map(csvCell)
      .join(","),
  ];

  for (const [role, row] of [
    ["baseline", m.comparison.baseline],
    ["condition", m.comparison.condition],
  ] as const) {
    if (!row) continue;
    const stats = measureStats(row);
    lines.push(
      ["comparison", row.condition, row.metric, row.value, row.unit, stats.stdDev, "mean", role]
        .map(csvCell)
        .join(","),
    );
    stats.samples.forEach((sample, idx) => {
      lines.push(
        ["sample", row.condition, row.metric, sample, row.unit, "", idx + 1, role]
          .map(csvCell)
          .join(","),
      );
    });
  }

  for (const s of sec) {
    const guardrailNote = s.guardrail
      ? `guardrail ${s.guardrail.operator} ${s.guardrail.threshold} (${s.guardrail.passed === true ? "pass" : s.guardrail.passed === false ? "fail" : "missing"})`
      : "";
    lines.push(
      [
        "secondary",
        "baseline",
        s.metric,
        s.baseline,
        s.unit ?? "",
        s.baselineStdDev ?? "",
        "summary",
        guardrailNote,
      ]
        .map(csvCell)
        .join(","),
    );
    lines.push(
      [
        "secondary",
        "condition",
        s.metric,
        s.condition,
        s.unit ?? "",
        s.conditionStdDev ?? "",
        "summary",
        guardrailNote,
      ]
        .map(csvCell)
        .join(","),
    );
  }

  for (const run of runs) {
    lines.push(
      [
        "run",
        run.conditionLabel,
        m.comparison.baseline?.metric ?? "",
        run.conditionValue,
        run.unit ?? m.comparison.baseline?.unit ?? "",
        "",
        run.runId,
        `baseline=${run.baselineValue ?? ""};target=${run.targetId};status=${run.status}`,
      ]
        .map(csvCell)
        .join(","),
    );
  }

  return lines.join("\n") + "\n";
}

// The second half holds symbols that print as another glyph or stop pdfLaTeX with an error.
const LATEX_ESCAPES: Readonly<Record<string, string>> = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  $: "\\$",
  "&": "\\&",
  "#": "\\#",
  _: "\\_",
  "%": "\\%",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
  "<": "\\textless{}",
  ">": "\\textgreater{}",
  "|": "\\textbar{}",
  "−": "$-$",
  "±": "$\\pm$",
  "×": "$\\times$",
  "≤": "$\\leq$",
  "≥": "$\\geq$",
  "≈": "$\\approx$",
  "→": "$\\rightarrow$",
  "°": "$^\\circ$",
  µ: "$\\mu$",
  μ: "$\\mu$",
  Δ: "$\\Delta$",
};

/** One pass, so the braces an escape adds are not escaped again. A blank line would end a caption. */
export function escapeLatex(text: string): string {
  return text
    .replace(/\s*[\r\n]\s*/gu, " ")
    .replace(/[\\{}$&#_%~^<>|−±×≤≥≈→°µμΔ]/gu, (char) => LATEX_ESCAPES[char] ?? char);
}

// A row that opens with "[" or "*" would be read as an option of the preceding \\ or \midrule.
const latexRowLabel = (label: string) => (/^[[*]/u.test(label) ? `{}${label}` : label);

/** Builds a publication-ready booktabs LaTeX table for a study report. */
export function buildStudyLatexTable({
  view,
  secondaryMetrics,
  ko,
}: {
  readonly view: StudyView;
  readonly secondaryMetrics?: ReadonlyArray<SecondaryMetricView> | undefined;
  readonly ko: boolean;
}): string {
  const m = view.material;
  const { baseline, condition } = m.comparison;
  const sec = secondaryMetrics ?? secondaryMetricsOf(m);
  const unit = baseline?.unit ?? condition?.unit ?? "";
  const metric = baseline?.metric ?? condition?.metric ?? "metric";
  const baseStats = measureStats(baseline);
  const condStats = measureStats(condition);
  const canCompare =
    view.comparable &&
    m.comparison.compatible &&
    baseline?.value != null &&
    condition?.value != null &&
    baseline.unit === condition.unit &&
    baseline.metric === condition.metric &&
    !hasFailedCheck(m.checks);
  const delta =
    canCompare && baseline?.value != null && condition?.value != null
      ? changeLabel(baseline.value, condition.value, unit, false)
      : null;

  const fmtCell = (val: number | null | undefined, stdDev?: number | null) => {
    if (val == null) return "--";
    if (stdDev != null && stdDev > 0) return `${formatNum(val)} $\\pm$ ${formatNum(stdDev)}`;
    return formatNum(val);
  };

  const rows: string[] = [];
  if (baseline || condition) {
    const label = unit ? `${escapeLatex(metric)} (${escapeLatex(unit)})` : escapeLatex(metric);
    rows.push(
      `${latexRowLabel(label)} & ${fmtCell(baseline?.value, baseStats.stdDev)} & ${fmtCell(condition?.value, condStats.stdDev)} & ${delta ? escapeLatex(delta.replace("−", "-")) : "--"} \\\\`,
    );
  }
  for (const s of sec) {
    const u = s.unit ?? "";
    const status = s.guardrail
      ? s.guardrail.passed === true
        ? " [pass]"
        : s.guardrail.passed === false
          ? " [fail]"
          : " [not measured]"
      : "";
    const label =
      (u ? `${escapeLatex(s.metric)} (${escapeLatex(u)})` : escapeLatex(s.metric)) +
      escapeLatex(status);
    const secDelta =
      canCompare && s.baseline != null && s.condition != null
        ? changeLabel(s.baseline, s.condition, u, false)
        : null;
    rows.push(
      `${latexRowLabel(label)} & ${fmtCell(s.baseline, s.baselineStdDev)} & ${fmtCell(s.condition, s.conditionStdDev)} & ${secDelta ? escapeLatex(secDelta.replace("−", "-")) : "--"} \\\\`,
    );
  }

  const inf =
    canCompare && baseline?.value != null && condition?.value != null
      ? inferenceOf(baseline.value, baseStats, condition.value, condStats)
      : null;

  const header = ko
    ? "지표 & 기준선 & 실험 & $\\Delta$ \\\\"
    : "Metric & Baseline & Condition & $\\Delta$ \\\\";
  const comment = inf
    ? `% 95% CI ${inf.ciLow > 0 ? "+" : ""}${formatNum(inf.ciLow)} to ${inf.ciHigh > 0 ? "+" : ""}${formatNum(inf.ciHigh)}${escapeLatex(differenceUnit(unit, false))}, ${formatWelchP(inf.pValue)} (df=${inf.df.toFixed(1)})${inf.hedgesG !== null ? `, Hedges' g = ${Math.abs(inf.hedgesG).toFixed(2)}` : ""}${inf.smallSample ? ", small sample (n<5), directional" : ""}\n`
    : "";

  return (
    comment +
    [
      "\\begin{table}[t]",
      "\\centering",
      `\\caption{${escapeLatex(m.question)}${m.synthetic ? ` (${syntheticLabel(ko)})` : ""}}`,
      "\\begin{tabular}{lrrr}",
      "\\toprule",
      header,
      "\\midrule",
      ...rows,
      "\\bottomrule",
      "\\end{tabular}",
      "\\end{table}",
    ].join("\n")
  );
}

export function downloadBlob(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens the report in an off-screen iframe and its print/PDF dialog; onError runs if that fails. */
export function printHtmlReport(html: string, onError: () => void): void {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  let timer = 0;
  const cleanup = () => {
    window.clearTimeout(timer);
    iframe.remove();
  };
  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (!win) throw new Error("The print frame has no window.");
      win.addEventListener("afterprint", cleanup, { once: true });
      timer = window.setTimeout(cleanup, 60_000);
      win.focus();
      win.print();
    } catch {
      cleanup();
      onError();
    }
  };
  iframe.srcdoc = html;
  document.body.append(iframe);
}
