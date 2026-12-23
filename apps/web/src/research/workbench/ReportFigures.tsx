import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { ChevronRightIcon } from "~/components/solar";
import type { DocumentData } from "../../../../../packages/research-workbench-core/src/model";
import type { Brief } from "../../../../../packages/research-workbench-core/src/tableBrief";
import type { Run } from "./client";
import type { Chart, Entry } from "./reportView";
import { shortMeasure } from "./tableMeasures";
import { tr } from "./translations";

const compact = (n: number) => shortMeasure(String(n));
const meanTime =
  /^(?:e2e_)?(?:mean|avg|average)(?:_time|_latency)?_(?:ms|s|us|ns)$|(?:^|_)(?:time|latency)_(?:avg|mean)(?:_|$)|평균.*시간/iu;
function description(name: string) {
  if (/^(?:e2e_)?(?:mean|avg)_(?:ms|s|us|ns)$/iu.test(name)) return tr("평균 처리 시간");
  if (/^(?:e2e_)?(?:p50|median)_(?:ms|s|us|ns)$/iu.test(name)) return tr("중앙값");
  if (/^(?:e2e_)?p95_(?:ms|s|us|ns)$/iu.test(name)) return "P95";
  return name;
}
type Value = { label: string; value: number; record: number };
function Summary({
  points,
  unit,
  time,
  extremes,
}: {
  points: Value[];
  unit: string;
  time: boolean;
  extremes: boolean;
}) {
  const low = points.reduce((a, b) => (a.value <= b.value ? a : b));
  const high = points.reduce((a, b) => (a.value >= b.value ? a : b));
  const bases = points.filter((p) => /^(?:baseline|dense|기준|기준군)$/iu.test(p.label));
  const base = !extremes && time && low.value >= 0 && bases.length === 1 ? bases[0] : undefined;
  const rate = base && base.value > 0 ? ((base.value - low.value) / base.value) * 100 : undefined;
  const withUnit = (v: number) => [compact(v), unit].filter(Boolean).join(" ");
  const sentence = time
    ? tr("{method}의 처리 시간이 {value}로 가장 짧아요.")
    : tr("측정 범위는 {low}에서 {high}까지예요.");
  const stats = [
    [time ? tr("최단 시간") : tr("최솟값"), withUnit(low.value), low.label],
    [base ? tr("기준 시간") : tr("최댓값"), withUnit((base ?? high).value), (base ?? high).label],
    rate !== undefined && base
      ? [tr("단축률"), rate.toFixed(2) + "%", tr("{method} 대비").replace("{method}", base.label)]
      : [tr("측정값 차이"), withUnit(high.value - low.value), tr("최댓값 − 최솟값")],
  ];
  return (
    <>
      <p className="text-reading leading-relaxed wrap-anywhere">
        {sentence
          .replace("{method}", () => low.label)
          .replace("{value}", withUnit(low.value))
          .replace("{low}", withUnit(low.value))
          .replace("{high}", withUnit(high.value))}
        {base &&
          base.value > low.value &&
          " " +
            tr("{method}보다 {value} 짧아요.")
              .replace("{method}", base.label)
              .replace("{value}", withUnit(base.value - low.value))}
      </p>
      <dl className="grid grid-cols-3 divide-x divide-border py-1">
        {stats.map(([title, value, label]) => (
          <div
            key={title}
            className="min-w-0 space-y-0.5 px-2 wrap-anywhere first:ps-0 last:pe-0 @lg/fig:px-5"
          >
            <dt className="text-meta text-muted-foreground">{title}</dt>
            <dd className="text-sm font-semibold tabular-nums @lg/fig:text-xl">{value}</dd>
            <dd className="text-meta text-muted-foreground">{label}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Measurements({
  summary,
  file,
  onPoint,
}: {
  summary: Brief;
  file: string;
  onPoint: TableControls["onPoint"];
}) {
  const [metric, setMetric] = useState("");
  const [group, setGroup] = useState("");
  const options = summary.metrics.map((m, index) => ({
    value: String(index),
    label: description(m.name),
  }));
  const initial = summary.metrics.findIndex((m) => meanTime.test(m.name));
  const index = metric && options[Number(metric)] ? Number(metric) : Math.max(0, initial);
  const selected = summary.metrics[index];
  if (!selected)
    return (
      <p className="text-sm text-muted-foreground">
        {summary.mixed ? tr("단위가 달라 직접 비교할 수 없어요.") : tr("비교할 수치가 없어요.")}
      </p>
    );
  const unit = summary.unit || selected.name.match(/(?:^|_)(ms|s|ns|us|sec|µs|%)$/iu)?.[1] || "";
  const time =
    /^(?:ms|s|ns|us|sec|µs|초|밀리초)$/iu.test(unit) ||
    /(?:^|_)(time|latency|duration)(?:_|$)|시간/iu.test(selected.name);
  const groups = new Map<string, Value[]>();
  const add = (key: string, point: Value) => {
    const next = groups.get(key);
    if (next) next.push(point);
    else groups.set(key, [point]);
  };
  const extremes = !summary.series && !selected.points.length;
  if (summary.series) {
    summary.series.forEach((row, i) => {
      const value = row.values[index];
      if (typeof value === "number") add(row.condition, { value, label: row.label, record: i + 2 });
    });
  } else {
    const values = extremes
      ? selected.low.record === selected.high.record
        ? [selected.low]
        : [selected.low, selected.high]
      : selected.points;
    for (const pt of values) add("", pt);
  }
  const conditions = Array.from(groups.keys());
  const current = groups.has(group) ? group : (conditions[0] ?? "");
  const points = (groups.get(current) ?? []).map((p) => ({
    ...p,
    label: p.label || tr("행") + " " + p.record,
  }));
  const counts = new Map<string, number>();
  for (const p of points) counts.set(p.label, (counts.get(p.label) ?? 0) + 1);
  for (const p of points)
    if ((counts.get(p.label) ?? 0) > 1) p.label += " · " + tr("행") + " " + p.record;
  // Repeated labels may represent trials or a missing axis. Preserve the raw
  // records and range, without recommending an individual trial as the winner.
  const comparableTime = time && !extremes && counts.size === points.length && points.length > 1;
  const best = Math.min(...points.map((p) => p.value));
  return (
    <div className="@container/fig min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {conditions.length > 1 ? (
          <ChoiceSelect
            inline
            aria-label={tr("실험 조건")}
            value={current}
            onValueChange={setGroup}
            options={conditions.map((c) => ({ value: c, label: c || tr("조건 미지정") }))}
          />
        ) : (
          <span className="min-w-0 text-reading font-medium wrap-anywhere">
            {current || description(selected.name)}
          </span>
        )}
        {options.length > 1 && (
          <ChoiceSelect
            inline
            aria-label={tr("지표")}
            options={options}
            value={String(index)}
            onValueChange={setMetric}
          />
        )}
      </div>
      {points.length > 0 && (
        <>
          <Summary points={points} unit={unit} time={comparableTime} extremes={extremes} />
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3 text-meta text-muted-foreground">
              <span className="wrap-anywhere">
                {extremes ? tr("전체 행의 최솟값과 최댓값") : selected.name}
              </span>
              <span>{unit}</span>
            </div>
            <Bars
              chart={{
                file,
                label: selected.name,
                column: selected.column,
                points: points.map((p) => ({ ...p, accent: comparableTime && p.value === best })),
              }}
              onSelect={onPoint && ((record, column) => onPoint(file, record, column))}
            />
          </div>
        </>
      )}
    </div>
  );
}
function RawTable({
  version,
  file,
  run,
  render,
}: {
  version: string;
  file: Entry["file"];
  run: Run;
  render: (file: Entry["file"], data: DocumentData) => ReactNode;
}) {
  const [result, setResult] = useState<DocumentData | null | "error">(null);
  const start = useRef<HTMLDivElement>(null);
  const load = useEffectEvent((version: string, file: string) =>
    run<DocumentData>("document", { version, file }),
  );
  // oxlint-disable-next-line ntpo/react-effect-budget -- Load raw rows only while expanded and discard late responses when switching files.
  useEffect(() => {
    let active = true;
    start.current?.scrollIntoView({ block: "nearest" });
    void load(version, file.name)
      .then((data) => {
        if (active) setResult(data);
      })
      .catch(() => {
        if (active) setResult("error");
      });
    return () => {
      active = false;
    };
  }, [file.name, version]);
  return (
    <div ref={start} className="min-w-0 py-2">
      {result === "error" ? (
        <p role="alert">{tr("사본을 열 수 없어요.")}</p>
      ) : result ? (
        render(file, result)
      ) : (
        <p role="status">{tr("표를 분석하는 중…")}</p>
      )}
    </div>
  );
}
export type TableControls = {
  expanded: string;
  onExpand: (name: string) => void;
  renderTable: (file: Entry["file"], data: DocumentData) => ReactNode;
  onPoint?: ((file: string, record: number, column: number) => void) | undefined;
};
export function ReportFigures({
  entry,
  version,
  run,
  expanded,
  onExpand,
  renderTable,
  onPoint,
  inline,
  refreshing,
}: TableControls & {
  refreshing: boolean;
  entry: Entry;
  version: string;
  run: Run;
  inline: boolean;
}) {
  const { file, summary } = entry;
  const open = expanded === file.name;
  return (
    <section className="min-w-0 space-y-4">
      <div className="mx-auto max-w-3xl space-y-3 border-t border-border/70 pt-4">
        <h3 className="text-section font-semibold wrap-anywhere">
          {file.name.replace(/\.csv$/iu, "").replaceAll("_", " ")}
        </h3>
        {refreshing ? (
          <p role="status">{tr("표를 분석하는 중…")}</p>
        ) : summary ? (
          (!inline || summary.metrics.length > 1) && (
            <Measurements summary={summary} file={file.name} onPoint={onPoint} />
          )
        ) : (
          <p role="alert">{tr("사본을 열 수 없어요.")}</p>
        )}
      </div>
      <Collapsible open={open} onOpenChange={(v) => onExpand(v ? file.name : "")}>
        <CollapsibleTrigger className="mx-auto flex w-full max-w-3xl items-center gap-2 border-t border-border/70 py-3 text-start text-sm hover:text-info-foreground">
          <ChevronRightIcon
            aria-hidden
            className={`size-4 motion-safe:transition-[rotate] duration-enter ${open ? "rotate-90" : ""}`}
          />
          {tr("원본 표")}
          {summary && (
            <span className="ms-auto text-meta text-muted-foreground">
              {tr("{n}행").replace("{n}", String(summary.rows))}
            </span>
          )}
        </CollapsibleTrigger>
        <CollapsiblePanel animate={false}>
          {open && <RawTable file={file} version={version} run={run} render={renderTable} />}
        </CollapsiblePanel>
      </Collapsible>
    </section>
  );
}

export function Bars({
  chart,
  onSelect,
}: {
  chart: Chart;
  onSelect?: ((record: number, column: number) => void) | undefined;
}) {
  const points = chart.points;
  const minimum = Math.min(0, ...points.map((p) => p.value));
  const scale = Math.max(0, ...points.map((p) => p.value)) - minimum;
  const emphasized = points.some((p) => p.accent);
  const row = "col-span-full grid grid-cols-subgrid items-center";
  return (
    <span
      data-review="bars"
      className="grid grid-cols-[minmax(0,1fr)_minmax(0,3fr)_fit-content(32%)] gap-x-3 gap-y-2 text-reading"
    >
      {points.map((pt, i) => {
        const cells = (
          <>
            <span className={pt.accent ? "font-semibold wrap-anywhere" : "wrap-anywhere"}>
              {pt.label}
            </span>
            <span aria-hidden className="relative flex h-2 min-w-0 flex-1 items-center">
              {minimum < 0 && (
                <span
                  className="absolute h-5 border-l border-muted-foreground/50"
                  style={{ left: (scale ? (-minimum / scale) * 100 : 0) + "%" }}
                />
              )}
              <span
                className={
                  emphasized && !pt.accent
                    ? "h-full rounded-sm bg-info/60"
                    : pt.value < 0
                      ? "h-full rounded-sm bg-warning/80"
                      : "h-full rounded-sm bg-info"
                }
                style={{
                  marginLeft: (scale ? ((Math.min(0, pt.value) - minimum) / scale) * 100 : 0) + "%",
                  width: (scale ? (Math.abs(pt.value) / scale) * 100 : 0) + "%",
                }}
              />
            </span>
            <span className="min-w-10 text-end font-medium tabular-nums wrap-anywhere">
              {compact(pt.value)}
            </span>
          </>
        );
        const key = pt.label + ":" + String(i);
        const { record } = pt;
        const column = chart.column;
        return onSelect && record && column ? (
          <button
            key={key}
            type="button"
            className={
              row +
              " cursor-pointer rounded-sm text-start hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
            }
            onClick={() => onSelect(record, column)}
          >
            {cells}
          </button>
        ) : (
          <span key={key} className={row}>
            {cells}
          </span>
        );
      })}
    </span>
  );
}
