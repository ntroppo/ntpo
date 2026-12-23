import type { ResearchStudyRun, StudyView } from "@ntpo/contracts";
import {
  changeLabel,
  formatNum,
  measureStats,
  measureText,
  secondaryMetricsOf,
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
  const s = value == null ? "" : String(value);
  return /[",\r\n]/u.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

const assessmentLabel = (assessment: StudyView["assessment"], ko: boolean) => {
  const map: Record<StudyView["assessment"], readonly [string, string]> = {
    supported: ["Supported under these conditions", "이 조건에서 가설을 지지함"],
    contradicted: ["Evidence against the hypothesis", "가설에 반하는 증거"],
    inconclusive: ["Inconclusive", "결론을 내릴 수 없음"],
    unassessed: ["No experiment result", "실험 결과 없음"],
  };
  return map[assessment][ko ? 1 : 0];
};

function renderBarSvg(
  baseline: { label: string; value: number; stdDev: number | null; samples: readonly number[] },
  condition: { label: string; value: number; stdDev: number | null; samples: readonly number[] },
  unit: string,
): string {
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
        `<text x="${labelW - 10}" y="${midY + 4}" text-anchor="end" font-size="13" fill="#334155">${escapeHtml(b.label.slice(0, 22))}</text>` +
        `<rect x="${labelW}" y="${y + 4}" width="${plotW}" height="20" rx="4" fill="#f1f5f9" />` +
        `<rect x="${x1.toFixed(1)}" y="${y + 4}" width="${barW.toFixed(1)}" height="20" rx="4" fill="${fill}" />` +
        whisker +
        dots +
        `<text x="${labelW + plotW + 10}" y="${midY + 4}" text-anchor="start" font-size="13" font-weight="600" fill="#0f172a">${escapeHtml(measureText(b.value, unit, b.stdDev))}</text>`
      );
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Comparison chart" style="width:100%;max-width:680px;height:auto;display:block"><line x1="${zeroX.toFixed(1)}" y1="8" x2="${zeroX.toFixed(1)}" y2="${h - 8}" stroke="#cbd5e1" stroke-width="1" />${items}</svg>`;
}

function renderProgressionSvg(runs: ReadonlyArray<ResearchStudyRun>, unit: string): string {
  const ordered = runs
    .filter((r) => r.baselineValue != null || r.conditionValue != null)
    .toSorted((a, b) => a.startedAt - b.startedAt);
  if (ordered.length < 2) return "";
  const vals = ordered.flatMap((r) =>
    [r.baselineValue, r.conditionValue].filter((v): v is number => v != null && Number.isFinite(v)),
  );
  if (vals.length === 0) return "";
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
        `<text x="${toX(i).toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#64748b">R${i + 1}</text>` +
        (r.baselineValue != null
          ? `<circle cx="${toX(i).toFixed(1)}" cy="${toY(r.baselineValue).toFixed(1)}" r="3.5" fill="#94a3b8" />`
          : "") +
        (r.conditionValue != null
          ? `<circle cx="${toX(i).toFixed(1)}" cy="${toY(r.conditionValue).toFixed(1)}" r="4" fill="#2563eb" stroke="#ffffff" stroke-width="1" />`
          : ""),
    )
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Progression chart (${escapeHtml(unit)})" style="width:100%;max-width:680px;height:auto;display:block">
    <line x1="${left}" y1="${toY(rawMax).toFixed(1)}" x2="${w - right}" y2="${toY(rawMax).toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 3" />
    <line x1="${left}" y1="${toY(rawMin).toFixed(1)}" x2="${w - right}" y2="${toY(rawMin).toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 3" />
    <text x="${left - 8}" y="${toY(rawMax).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">${escapeHtml(formatNum(rawMax))}</text>
    <text x="${left - 8}" y="${toY(rawMin).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">${escapeHtml(formatNum(rawMin))}</text>
    <path d="${path((r) => r.baselineValue)}" fill="none" stroke="#94a3b8" stroke-width="1.75" />
    <path d="${path((r) => r.conditionValue)}" fill="none" stroke="#2563eb" stroke-width="2.25" />
    ${labels}
  </svg>`;
}

export function buildStandaloneHtmlReport({
  view,
  runs,
  secondaryMetrics,
  ko,
}: {
  readonly view: StudyView;
  readonly runs: ReadonlyArray<ResearchStudyRun>;
  readonly secondaryMetrics?: ReadonlyArray<SecondaryMetricView> | undefined;
  readonly lowerIsBetter?: boolean | undefined;
  readonly ko: boolean;
}): string {
  const m = view.material;
  const { baseline, condition } = m.comparison;
  const sec = secondaryMetrics ?? secondaryMetricsOf(m);
  const unit = baseline?.unit ?? condition?.unit ?? "";
  const baseStats = measureStats(baseline);
  const condStats = measureStats(condition);
  const delta =
    baseline?.value != null && condition?.value != null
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

  const secondaryHtml = sec.length
    ? `<section><h2>${ko ? "보조 지표 및 보호 조건" : "Secondary & Guardrail Metrics"}</h2><table><thead><tr><th>${ko ? "지표" : "Metric"}</th><th>${ko ? "기준선" : "Baseline"}</th><th>${ko ? "실험" : "Condition"}</th><th>${ko ? "보호 조건" : "Guardrail"}</th></tr></thead><tbody>${sec
        .map((s) => {
          const u = s.unit ?? "";
          const g = s.guardrail
            ? `${escapeHtml(s.guardrail.operator)} ${escapeHtml(String(s.guardrail.threshold))} ${escapeHtml(u)} (${s.guardrail.passed === true ? (ko ? "통과" : "Pass") : s.guardrail.passed === false ? (ko ? "미달" : "Fail") : ko ? "미측정" : "Missing"})`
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
  code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 0.82rem; }
  footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid #e2e8f0; color: #64748b; font-size: 0.8rem; }
</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(m.question)}</h1>
    <p><span class="badge ${escapeHtml(view.assessment)}">${escapeHtml(assessmentLabel(view.assessment, ko))}</span>${delta ? ` <strong style="margin-left:8px">Δ ${escapeHtml(delta)}</strong>` : ""}</p>
    <p class="meta">${ko ? "실행 상태" : "Execution"}: ${escapeHtml(m.execution)} · ${ko ? "대상" : "Target"}: ${escapeHtml(view.proposal.target)}</p>
  </header>
  <section>
    <h2>${ko ? "결과 해석" : "Interpretation"}</h2>
    <p>${escapeHtml(m.interpretation)}</p>
  </section>
  ${chartHtml ? `<section><h2>${ko ? "측정값 비교" : "Comparison"}</h2>${chartHtml}</section>` : ""}
  ${progressionHtml ? `<section><h2>${ko ? "실행 추이" : "Run progression"}</h2>${progressionHtml}</section>` : ""}
  ${secondaryHtml}
  ${checksHtml}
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
