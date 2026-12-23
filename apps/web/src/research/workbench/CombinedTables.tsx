import { Bars, ReportFigures, type TableControls } from "./ReportFigures";
import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { MarkdownMath } from "~/components/chat/MarkdownMath";
import {
  flagColumn,
  comparisonsFor,
  resolveViews,
  type Entry,
  type Chart,
  type Block,
} from "./reportView";
import type {
  Claim,
  Comparison,
  Version,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import type { Brief } from "../../../../../packages/research-workbench-core/src/tableBrief.ts";
import type { Run } from "./client";
import { shortMeasure } from "./tableMeasures";
import { tr } from "./translations";

function compact(n: number) {
  return shortMeasure(String(n));
}
type Grid = { unit: string; names: string[]; rows: { label: string; values: string[] }[] };
// Preserve the compact Markdown grid for small tables.
function grid({ summary }: Entry): Grid | null {
  if (!summary || summary.mixed || !summary.metrics.length) return null;
  if (summary.rows > 8) {
    return {
      unit: summary.unit,
      names: summary.metrics.map((m) => m.name),
      rows: summary.series?.map((row, index) => ({
        label: [row.condition, row.label || tr("행") + " " + (index + 2)]
          .filter(Boolean)
          .join(" · "),
        values: row.values.map((n) => (n === null ? "" : compact(n))),
      })) ?? [
        { label: tr("최솟값"), values: summary.metrics.map((m) => compact(m.low.value)) },
        { label: tr("최댓값"), values: summary.metrics.map((m) => compact(m.high.value)) },
      ],
    };
  }
  const metrics = summary.metrics.filter((m) => m.points.length > 0);
  if (!metrics.length) return null;
  const labels = new Map<number, string>();
  for (const m of metrics)
    for (const pt of m.points) if (!labels.has(pt.record)) labels.set(pt.record, pt.label);
  return {
    unit: summary.unit,
    names: metrics.map((m) => m.name),
    rows: [...labels]
      .toSorted(([a], [b]) => a - b)
      .map(([record, label]) => ({
        label: label || tr("행") + " " + record,
        values: metrics.map((m) => {
          const pt = m.points.find((p) => p.record === record);
          return pt ? compact(pt.value) : "";
        }),
      })),
  };
}
function markdownTable(t: Grid) {
  const cell = (s: string) =>
    s
      .replace(/[\r\n]+/gu, " ")
      .replaceAll("<", "&lt;")
      .replaceAll("|", "\\|");
  return [
    "| " + ["", ...t.names].map(cell).join(" | ") + " |",
    "|" + " --- |".repeat(t.names.length + 1),
    ...t.rows.map((r) => "| " + [r.label, ...r.values].map(cell).join(" | ") + " |"),
  ].join("\n");
}
export function CombinedTables({
  version,
  render,
  claims,
  comparisons,
  run,
  hidden,
  body,
  notify,
  ready,
  exporter,
  expanded,
  onExpand,
  renderTable,
  onPoint,
}: TableControls & {
  version: Version;
  render: (inserts: ReadonlyMap<number, ReactNode>) => ReactNode;
  claims: Claim[];
  comparisons: Comparison[];
  run: Run;
  hidden: Record<string, number[]> | undefined;
  body: string;
  notify: (s: string) => void;
  ready: () => void;
  exporter: RefObject<null | (() => void)>;
}) {
  const [view, setView] = useState<string | null>(null);
  const visibility = JSON.stringify(hidden ?? {});
  const [snapshot, setSnapshot] = useState<{ visibility: string; tables: Entry[] } | null>(null);
  const done = snapshot?.visibility === visibility;
  const tables = done ? snapshot.tables : [];

  const collect = useEffectEvent(async (visibility: string, live: () => boolean) => {
    const raw = await run<string | null>("report.view", { version: version.id }).catch(() => null);
    if (!live()) return;
    const result: Entry[] = [];
    for (const file of version.files) {
      if (file.kind !== "csv") continue;
      const summary = await run<Brief>("table.brief", {
        version: version.id,
        file: file.name,
        hidden: hidden?.[file.sha] ?? [],
        flagColumn: flagColumn(raw, file),
      }).catch(() => null);
      if (!live()) return;
      result.push({ file, summary });
    }
    setView(raw);
    setSnapshot({ visibility, tables: result });
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- Serialize worker reads and discard a previous version's summaries on navigation.
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void collect(visibility, () => active);
    });
    return () => {
      active = false;
    };
  }, [visibility]);
  const restored = useEffectEvent(ready);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Restore the saved offset only once the summary has a measured height.
  useLayoutEffect(() => {
    if (done) restored();
  }, [done]);
  const charts = resolveViews(view, body, tables, hidden);
  const blocks = [...comparisonsFor(version, claims, comparisons, hidden), ...charts];
  const inserts = new Map<number, ReactNode>();
  for (const block of blocks) {
    inserts.set(
      block.line,
      <>
        {inserts.get(block.line)}
        <span
          key={block.key}
          data-review="inline-analysis"
          className="my-3 block space-y-2 border-l-2 border-info/60 bg-info/5 px-3 py-2 text-sm font-normal"
        >
          <span className="block text-sm font-medium text-muted-foreground">{block.caption}</span>
          {"tex" in block ? (
            <MarkdownMath tex={block.tex} display />
          ) : (
            <Bars
              chart={block.chart}
              onSelect={onPoint && ((record, column) => onPoint(block.chart.file, record, column))}
            />
          )}
        </span>
      </>,
    );
  }
  const inBody = new Set(charts.flatMap((b) => ("chart" in b ? [b.chart.file] : [])));
  const shown = () =>
    tables.filter((t) => !!grid(t) || (!inBody.has(t.file.name) && !!automatic(t)));

  const save = async () => {
    const escape = (s: string) =>
      s
        .replace(/[\r\n]+/gu, " ")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll("[", "&#91;");

    function markdown(block: Block) {
      const figure =
        "tex" in block
          ? "$$\n" + block.tex + "\n$$"
          : block.chart.points
              .map(
                (pt) =>
                  "- " +
                  (pt.accent ? "**" : "") +
                  escape(pt.label) +
                  (pt.accent ? "**" : "") +
                  " · " +
                  compact(pt.value),
              )
              .join("\n");
      return "\n\n" + escape(block.caption) + "\n\n" + figure + "\n\n";
    }
    const extra = new Map<number, string>();
    for (const block of blocks)
      extra.set(block.line, (extra.get(block.line) ?? "") + markdown(block));
    const text = [
      body
        .split("\n")
        .map((line, i) => line + (extra.get(i + 1) ?? ""))
        .join("\n"),
      "## " + tr("표 분석"),
      ...shown().map((t) => {
        const series = automatic(t);
        const table = grid(t);
        return [
          "### " + escape(t.file.name),
          ...(series && !inBody.has(t.file.name)
            ? [markdown({ chart: series, line: 0, key: t.file.name, caption: series.label })]
            : []),
          ...(table ? [markdownTable(table)] : []),
        ].join("\n");
      }),
    ].join("\n\n");
    try {
      await run("report.export", { text });
      notify(tr("통합 보고서를 저장했어요."));
    } catch {
      return;
    }
  };
  const saveable = done && tables.every((t) => !!t.summary);
  useImperativeHandle(
    exporter,
    () => () => (saveable ? void save() : notify(tr("표 분석이 끝나면 저장할 수 있어요."))),
    [saveable, save, notify],
  );
  return (
    <>
      {render(inserts)}
      {!snapshot ? (
        <p role="status" className="text-sm text-muted-foreground">
          {tr("표를 분석하는 중…")}
        </p>
      ) : (
        <div data-review="summary-table" className="min-w-0 space-y-4">
          <h2 className="mx-auto max-w-3xl text-section font-semibold">{tr("표 분석")}</h2>
          {snapshot.tables.map((entry) => (
            <ReportFigures
              key={entry.file.name}
              entry={entry}
              refreshing={!done}
              version={version.id}
              run={run}
              inline={inBody.has(entry.file.name)}
              expanded={expanded}
              onExpand={onExpand}
              renderTable={renderTable}
              onPoint={onPoint}
            />
          ))}
        </div>
      )}
    </>
  );
}
function automatic({ file, summary }: Entry): Chart | null {
  const metric = summary?.metrics[0];
  if (
    !summary ||
    summary.mixed ||
    !metric ||
    !metric.points.length ||
    metric.points.length !== summary.rows
  )
    return null;
  return {
    file: file.name,
    label: (metric.name + " " + summary.unit).trim(),
    points: metric.points.map((pt) => ({
      label: pt.label || tr("행") + " " + pt.record,
      value: pt.value,
      accent: false,
    })),
  };
}
