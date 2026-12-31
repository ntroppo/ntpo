import { initialMeasure, shortMeasure } from "./tableMeasures";
import { PlotStatsStrip } from "./PlotStatsStrip";
import { Button } from "~/components/ui/button";
import { CollapsibleRegion } from "~/components/ui/collapsible";
import { Checkbox } from "~/components/ui/checkbox";
import { ChartNoAxesColumnIcon, Columns2Icon } from "~/components/solar";
import { observeSelectionActions } from "~/lib/selectionActions";
import { observeResize } from "~/lib/observeResize";
import { Input } from "~/components/ui/input";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { tr } from "./translations";

import {
  Fragment,
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  useImperativeHandle,
  type RefObject,
} from "react";
import {
  numeric,
  span,
  type Locator,
} from "../../../../../packages/research-workbench-core/src/locators.ts";
import type {
  DocumentData,
  FileMeta,
  Source,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { MarkdownMath } from "~/components/chat/MarkdownMath";
import { mathRuns } from "./reportMath";
import type { ReactNode } from "react";
import { ImageRegion } from "./ImageRegion";
import { ReadingFigures } from "./ReadingFigures";
import { reportTables, renderReportTable } from "./ReportTable";
type Props = {
  raw?: boolean;
  inserts?: ReadonlyMap<number, ReactNode> | undefined;
  annotations?: ReadonlyMap<number, ReactNode>;
  file: FileMeta;
  data: DocumentData;
  filter: string;
  setFilter: (s: string) => void;
  select: (s: Source, text: string) => void;
  selected: Locator | null;
  readPassage?: RefObject<null | (() => Passage | null)>;
  passageActions?: ((source: Source, text: string) => ReactNode) | undefined;
  hidden: number[];
  hide: (columns: number[]) => void;
};
function flattenJsonEntries(
  node: unknown,
  path = "",
  label = "",
  out: { path: string; label: string; value: string }[] = [],
) {
  if (out.length >= 200) return out;
  if (node === null || typeof node !== "object") {
    out.push({ path, label: label || tr("값"), value: String(node) });
    return out;
  }
  const entries = Array.isArray(node)
    ? node.map((item, i) => [String(i), item] as const)
    : Object.entries(node);
  if (!entries.length) {
    out.push({ path, label: label || tr("값"), value: Array.isArray(node) ? "[]" : "{}" });
    return out;
  }
  for (const [key, value] of entries) {
    const escaped = key.replaceAll("~", "~0").replaceAll("/", "~1");
    const nextPath = `${path}/${escaped}`;
    const nextLabel = label ? `${label}.${key}` : key;
    flattenJsonEntries(value, nextPath, nextLabel, out);
  }
  return out;
}
function lineStyle(line: string, number: number, inserts: Props["inserts"]) {
  if (inserts && !line.trim() && !inserts.has(number)) return "block h-3 leading-3";
  if (/^#{1,4} /u.test(line)) {
    if (!inserts) return "my-2 block text-base font-semibold tracking-tight";
    return line.startsWith("# ")
      ? "block text-page font-semibold tracking-tight"
      : "block pt-2 text-section font-semibold tracking-tight first:pt-0";
  }
  return line.startsWith(">") ? "block border-l-2 border-info pl-4 text-muted-foreground" : "";
}

type Passage = { source: Source; text: string };
function currentPassage(body: HTMLElement | null, file: string, original: string): Passage | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed || !body?.getClientRects().length)
    return null;
  const range = selection.getRangeAt(0);
  if (!body.contains(range.commonAncestorContainer)) return null;
  if (
    [range.startContainer, range.endContainer].some((n) =>
      (n instanceof Element ? n : n.parentElement)?.closest("[data-generated]"),
    )
  )
    return null;
  const before = document.createRange();
  before.selectNodeContents(body);
  before.setEnd(range.startContainer, range.startOffset);
  function length(r: Range) {
    const fragment = r.cloneContents();
    fragment.querySelectorAll("[data-generated]").forEach((el) => el.remove());
    return fragment.textContent?.length ?? 0;
  }
  const start = length(before);
  const end = start + length(range);
  const text = original.slice(start, end);
  return text.trim() ? { source: { file, locator: span(original, start, end) }, text } : null;
}

function PassageActions({
  body,
  file,
  original,
  render,
}: {
  body: RefObject<HTMLDivElement | null>;
  file: string;
  original: string;
  render: (source: Source, text: string) => ReactNode;
}) {
  const toolbar = useRef<HTMLDivElement>(null);
  const [quote, setQuote] = useState<Passage | null>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- The floating actions must fit the reader even when a lazy chat action arrives or the labels wrap.
  useLayoutEffect(() => {
    const bar = toolbar.current;
    const parent = bar?.parentElement;
    if (!quote || !bar || !parent) return;
    const position = () => {
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return;
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      const bounds = parent.getBoundingClientRect();
      const pane = parent.closest("[data-review=content]")?.getBoundingClientRect();
      const height = bar.offsetHeight,
        width = bar.offsetWidth;
      const above = rect.top - 6 - height;
      const top = pane?.top ?? 0,
        bottom = pane?.bottom ?? window.innerHeight;
      const y = above >= top ? above : Math.max(top, Math.min(rect.bottom + 6, bottom - height));
      const x = (rect.left + rect.right - width) / 2 - bounds.left;
      bar.style.left = Math.max(0, Math.min(x, bounds.width - width)) + "px";
      bar.style.top = y - bounds.top + "px";
    };
    position();
    return observeResize([parent, bar], position);
  }, [quote]);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Bind the native selection for this document only. Never restore a previous selection as an available action.
  useEffect(() => {
    const element = body.current;
    if (!element) return;
    const actions = observeSelectionActions({
      element,
      getActionElement: () => toolbar.current,
      immediateMultiClick: true,
      onDismiss: () => setQuote(null),
      onSelection: () => {
        setQuote(currentPassage(element, file, original));
      },
    });
    const focus = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.isComposing &&
        event.keyCode !== 229 &&
        !event.defaultPrevented &&
        toolbar.current
      ) {
        window.getSelection()?.removeAllRanges();
      }
      if (!(event.target instanceof Node && element.contains(event.target))) return;
      if (event.key === "Tab" && !event.shiftKey && !event.defaultPrevented) {
        const button = toolbar.current?.querySelector("button");
        if (button) {
          event.preventDefault();
          button.focus();
        }
      }
    };
    document.addEventListener("keydown", focus, true);
    document.addEventListener("selectionchange", actions.selectionChanged);
    return () => {
      document.removeEventListener("keydown", focus, true);
      document.removeEventListener("selectionchange", actions.selectionChanged);
      actions.dispose();
    };
  }, [body, file, original]);
  return quote ? (
    <div
      ref={toolbar}
      data-review="passage-actions"
      role="group"
      aria-label={tr("선택한 문장")}
      className="absolute z-10 flex w-max max-w-full flex-wrap divide-x divide-border overflow-hidden rounded-lg border border-border bg-popover shadow-md [&>button]:min-h-9 [&>button]:rounded-none [&>button]:px-2"
      onPointerDown={(event) => event.preventDefault()}
    >
      {render(quote.source, quote.text)}
    </div>
  ) : null;
}

export function DataView(props: Props) {
  const { file, data, select, raw = false } = props;
  const body = useRef<HTMLDivElement>(null);
  useImperativeHandle(
    props.readPassage,
    () => () => currentPassage(body.current, file.name, data.text),
    [file.name, data.text],
  );
  const line = props.selected?.kind === "markdown_span" ? props.selected.line : 0;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Scroll to the source line when navigating to an existing citation.
  useLayoutEffect(() => {
    if (!line || raw) return;
    const node = body.current?.querySelector<HTMLElement>('[data-line="' + line + '"]');
    if (!node) return;
    node.scrollIntoView({ block: "nearest" });
  }, [line, raw]);
  if (data.rows) return <Table {...props} rows={data.rows} />;
  if (data.url) {
    const selected = props.selected;
    return (
      <ImageRegion
        url={data.url}
        name={file.name}
        initial={
          selected?.kind === "image_region"
            ? { x: selected.x, y: selected.y, w: selected.w, h: selected.h }
            : { x: 0, y: 0, w: 1, h: 1 }
        }
        onSelect={(region) =>
          select({ file: file.name, locator: { kind: "image_region", ...region } }, file.name)
        }
      />
    );
  }
  if (file.kind === "json") {
    let entries: { path: string; label: string; value: string }[] | null = null;
    try {
      entries = flattenJsonEntries(JSON.parse(data.text));
    } catch {
      entries = null;
    }
    const activePath = props.selected?.kind === "json_pointer" ? props.selected.path : "";
    return entries ? (
      <div className="divide-y divide-border rounded-lg border border-border">
        {entries.map((entry) => (
          <button
            key={entry.path}
            type="button"
            aria-pressed={activePath === entry.path}
            className="flex w-full items-baseline justify-between gap-4 px-3 py-2 text-left text-sm hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-accent"
            onClick={() =>
              select(
                { file: file.name, locator: { kind: "json_pointer", path: entry.path } },
                `${entry.label}: ${entry.value}`,
              )
            }
          >
            <span className="min-w-0 truncate text-muted-foreground">{entry.label}</span>
            <span className="shrink-0 font-mono text-foreground">{entry.value}</span>
          </button>
        ))}
      </div>
    ) : (
      <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 text-reading whitespace-pre-wrap">
        {data.text}
      </pre>
    );
  }
  const formulas = raw ? [] : mathRuns(data.text);
  let cursor = 0;
  function richLine(start: number, end: number, prefix: string) {
    const children: ReactNode[] = [];
    let pos = start;
    if (prefix && (formulas[cursor]?.start ?? Infinity) >= start + prefix.length) {
      children.push(
        <span hidden key="prefix">
          {prefix}
        </span>,
      );
      pos += prefix.length;
    }
    while (pos < end) {
      const match = formulas[cursor];
      if (!match || match.start >= end) break;
      if (pos < match.start) children.push(data.text.slice(pos, match.start));
      const at = Math.max(pos, match.start);
      children.push(
        <span hidden key={at}>
          {data.text.slice(at, Math.min(end, match.end))}
        </span>,
      );
      if (match.start >= pos)
        children.push(
          <span
            key={"math-" + at}
            data-generated=""
            data-review="formula"
            className="select-none whitespace-normal"
          >
            <MarkdownMath tex={match.tex} display={match.display} />
          </span>,
        );
      pos = match.end;
      if (pos <= end) cursor++;
    }
    if (pos < end) children.push(data.text.slice(pos, end));
    return children;
  }
  let offset = 0;
  const lines = raw ? [] : data.text.split(/(?<=\n)/u);
  const tables = reportTables(lines);
  let tableEnd = 0;
  return (
    <div data-review="article" className="relative mx-auto min-w-0 max-w-3xl space-y-4">
      <div
        data-review="paper"
        className="select-text text-reading whitespace-pre-wrap wrap-anywhere break-keep text-foreground"
        ref={body}
        tabIndex={0}
      >
        {raw
          ? data.text
          : lines.map((line, index) => {
              const start = offset;
              const prefix = line.match(/^(?:#{1,4} |> )/u)?.[0] ?? "";
              offset += line.length;
              if (index < tableEnd) return null;
              const table = tables.get(index);
              if (table) {
                tableEnd = table.end;
                return renderReportTable(
                  table,
                  start,
                  props.selected?.kind === "markdown_span" ? props.selected.line : 0,
                  richLine,
                  props.inserts,
                );
              }
              return (
                <Fragment key={start}>
                  <span
                    data-line={index + 1}
                    data-cited={
                      props.selected?.kind === "markdown_span" && props.selected.line === index + 1
                    }
                    tabIndex={line.trim() ? 0 : undefined}
                    className={
                      lineStyle(line, index + 1, props.inserts) +
                      " data-[cited=true]:border-s-2 data-[cited=true]:border-evidence-highlight data-[cited=true]:bg-evidence-highlight/14 data-[cited=true]:ps-2.5"
                    }
                  >
                    {prefix.startsWith("#") ? (
                      <span role="heading" aria-level={prefix.trim().length}>
                        {richLine(start, offset, prefix)}
                      </span>
                    ) : (
                      richLine(start, offset, prefix)
                    )}
                    {props.inserts?.has(index + 1) && (
                      <span data-generated="" className="block select-none whitespace-normal">
                        {props.inserts.get(index + 1)}
                      </span>
                    )}
                  </span>
                  {props.annotations?.has(index + 1) && (
                    <span data-generated="" className="block select-none whitespace-normal">
                      {props.annotations.get(index + 1)}
                    </span>
                  )}
                </Fragment>
              );
            })}
      </div>
      {!raw && <ReadingFigures text={data.text} />}
      {props.passageActions && (
        <PassageActions
          key={raw ? "raw" : "read"}
          body={body}
          file={file.name}
          original={data.text}
          render={props.passageActions}
        />
      )}
    </div>
  );
}
type Row = { record: number; cells: string[] };
const collator = new Intl.Collator(undefined, { numeric: true });
function Table({
  rows,
  file,
  filter,
  setFilter,
  selected,
  select,
  hide,
  hidden,
}: Props & { rows: string[][] }) {
  const head = rows[0] ?? [];
  const [sort, order] = useState({ col: -1, asc: true });
  const [chart, mode] = useState("bar"),
    [x, xcol] = useState(0),
    [y, ycol] = useState(() => initialMeasure(rows, hidden));
  const [precise, setPrecise] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const rowHeight = 36;
  const data: Row[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row && (!filter || row.some((v) => v.includes(filter))))
      data.push({ record: i + 1, cells: row });
  }
  if (sort.col >= 0)
    data.sort(
      (a, b) =>
        (sort.asc ? 1 : -1) * collator.compare(a.cells[sort.col] ?? "", b.cells[sort.col] ?? ""),
    );

  const [graphOpen, showGraph] = useState(false);
  const [columnsOpen, showColumns] = useState(false);
  const [jump, requestJump] = useState(0);
  const column = selected?.kind === "csv_cell" ? selected.column - 1 : -1;
  const record = selected?.kind === "csv_cell" && !hidden.includes(column) ? selected.record : null;
  const filtered = record !== null && !!filter && !data.some((row) => row.record === record);
  const cols = head.map((name, i) => ({
    value: String(i),
    label: name || tr("열") + " " + (i + 1),
  }));
  const choosePoint = (n: number) => {
    const value = rows[n - 1]?.[y];
    if (value === undefined || hidden.includes(y)) return;
    select({ file: file.name, locator: { kind: "csv_cell", record: n, column: y + 1 } }, value);
    requestJump(jump + 1);
  };
  return (
    <div data-review="data" className="min-w-0 space-y-3">
      <div data-review="row" className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-auto basis-44 items-center gap-2">
          <Input
            nativeInput
            aria-label={tr("행 필터")}
            placeholder={tr("행 필터")}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              if (viewport.current) viewport.current.scrollTop = 0;
            }}
          />
          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
            {data.length} {tr("행")}
          </span>
        </div>
        <Button
          aria-label={tr("표시할 열")}
          variant={columnsOpen ? "secondary" : "outline"}
          aria-expanded={columnsOpen}
          onClick={() => showColumns(!columnsOpen)}
        >
          <Columns2Icon />
          {tr("표시할 열")}
          {hidden.length > 0 && (
            <span className="text-muted-foreground">
              {head.length - hidden.length}/{head.length}
            </span>
          )}
        </Button>
        <Button
          variant={graphOpen ? "secondary" : "outline"}
          aria-expanded={graphOpen}
          onClick={() => showGraph(!graphOpen)}
        >
          <ChartNoAxesColumnIcon />
          {tr("그래프")}
        </Button>
        <Button
          size="sm"
          variant="ghost-muted"
          aria-pressed={precise}
          onClick={() => setPrecise(!precise)}
        >
          {precise ? tr("소수점 줄이기") : tr("원래 자릿수 보기")}
        </Button>
        {record !== null && rows[record - 1]?.[column] !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (filtered) setFilter("");
              requestJump(jump + 1);
            }}
          >
            {filtered ? tr("필터 해제 후 보기") : tr("해당 데이터 보기")}
          </Button>
        )}
      </div>
      <CollapsibleRegion open={columnsOpen}>
        <div
          role="group"
          aria-label={tr("표시할 열")}
          className="flex max-h-44 flex-wrap gap-x-5 gap-y-1 overflow-y-auto border-y border-border py-2"
        >
          {cols.map(({ label, value }, i) => (
            <label
              key={value}
              className="flex min-h-8 min-w-0 cursor-pointer items-center gap-2 px-1 text-sm"
            >
              <Checkbox
                checked={!hidden.includes(i)}
                onCheckedChange={(checked) =>
                  hide(checked ? hidden.filter((n) => n !== i) : [...hidden, i])
                }
              />
              <span className="wrap-anywhere">{label}</span>
            </label>
          ))}
        </div>
      </CollapsibleRegion>
      {graphOpen && (
        <>
          <div data-review="row" className="flex min-w-0 flex-wrap items-center gap-2">
            <ChoiceSelect
              inline
              aria-label={tr("차트")}
              value={chart}
              options={[
                { value: "bar", label: tr("막대") },
                { value: "line", label: tr("선") },
                { value: "scatter", label: tr("산점도") },
              ]}
              onValueChange={mode}
            />
            <ChoiceSelect
              inline
              aria-label={tr("X축")}
              value={String(x)}
              options={cols}
              onValueChange={(value) => xcol(Number(value))}
            />
            <ChoiceSelect
              inline
              aria-label={tr("Y축")}
              value={String(y)}
              options={cols}
              onValueChange={(value) => ycol(Number(value))}
            />
          </div>
          {hidden.includes(x) || hidden.includes(y) ? (
            <p className="text-sm text-muted-foreground">
              {tr("표시 중인 열을 차트 축으로 선택해 주세요.")}
            </p>
          ) : (
            <Plot
              data={data}
              hidden={hidden}
              head={head}
              x={x}
              y={y}
              chart={chart}
              record={record}
              jump={choosePoint}
            />
          )}
        </>
      )}
      <Viewport
        viewport={viewport}
        data={data}
        record={record}
        column={column}
        jump={jump}
        hidden={hidden}
        rowHeight={rowHeight}
        head={head}
        sort={sort}
        order={order}
        pointsAvailable={data.some((row) => numeric(row.cells[y]).kind === "number")}
        precise={precise}
        y={y}
        select={select}
        file={file}
      />
    </div>
  );
}

function Plot({
  data,
  head,
  x,
  y,
  chart,
  record,
  jump,
  hidden,
}: {
  hidden: number[];
  data: Row[];
  head: string[];
  x: number;
  y: number;
  chart: string;
  record: number | null;
  jump: (record: number) => void;
}) {
  const unit = head.indexOf("unit");
  const units = new Set(data.map((r) => r.cells[unit] ?? ""));
  const points = data.flatMap((r, i) => {
    const value = numeric(r.cells[y]),
      xValue = numeric(r.cells[x]);
    if (value.kind !== "number") return [];
    return [
      {
        record: r.record,
        x: chart === "scatter" && xValue.kind === "number" ? xValue.value : i,
        y: value.value,
        label: r.cells[x] ?? "",
        pos: i,
        unit: value.unit,
      },
    ];
  });
  const cellUnits = new Set(points.map((p) => p.unit));
  const min = points.reduce((v, p) => Math.min(v, p.y), 0),
    max = points.reduce((v, p) => Math.max(v, p.y), 0);
  const minX = points.reduce((v, p) => Math.min(v, p.x), Infinity),
    maxX = points.reduce((v, p) => Math.max(v, p.x), -Infinity);
  const xx = (n: number) => 56 + ((n - minX) * 408) / (maxX - minX || 1),
    yy = (n: number) => 148 - ((n - min) * 117) / (max - min || 1);
  const longLabels =
    chart === "bar" &&
    min >= 0 &&
    points.length <= 10 &&
    points.some((p) => p.label.length > Math.min(10, Math.floor(54 / points.length)));
  const canvas = useRef<HTMLCanvasElement>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Draw a dense plot without mounting a DOM element per record.
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 520, 180);
    ctx.fillStyle = getComputedStyle(ctx.canvas).color;
    ctx.strokeStyle = getComputedStyle(ctx.canvas).color;
    ctx.beginPath();
    let last = -2;
    for (const p of points) {
      const a = xx(p.x),
        b = yy(p.y);
      if (chart === "bar") ctx.fillRect(a, b, 1, yy(0) - b);
      else if (chart === "line") {
        if (last === p.pos - 1) ctx.lineTo(a, b);
        else ctx.moveTo(a, b);
        last = p.pos;
      } else ctx.fillRect(a, b, 2, 2);
    }
    ctx.stroke();
  });
  return (
    <>
      {!hidden.includes(unit) && units.size === 1 && data[0]?.cells[unit] && (
        <small className="text-sm text-muted-foreground">{data[0].cells[unit]}</small>
      )}
      {units.size > 1 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {tr("단위가 달라요. 같은 단위만 필터링해 주세요.")}
        </p>
      ) : points.length ? (
        <>
          <div data-review="plot" className="relative mx-auto w-full max-w-xl">
            {longLabels ? (
              <svg
                viewBox={`0 0 520 ${points.length * 25}`}
                role="img"
                aria-label={head[y] + tr(" 차트")}
              >
                {points.map((p, i) => (
                  <g
                    key={p.record}
                    transform={`translate(0 ${i * 25})`}
                    onClick={() => jump(p.record)}
                    className={
                      record === p.record
                        ? "cursor-pointer fill-warning"
                        : "cursor-pointer fill-info hover:fill-success"
                    }
                  >
                    <title>{p.label + " · " + p.y}</title>
                    <foreignObject x="0" y="0" width="201" height="25">
                      <div className="truncate text-meta leading-6 text-foreground">
                        {p.label || tr("{n}행").replace("{n}", String(p.record))}
                      </div>
                    </foreignObject>
                    <rect x="207" y="5" width={(p.y / (max || 1)) * 241} height="15" rx="2" />
                    <text
                      x="517"
                      y="17"
                      textAnchor="end"
                      className="fill-foreground text-meta tabular-nums"
                    >
                      {shortMeasure(String(p.y))}
                    </text>
                  </g>
                ))}
              </svg>
            ) : (
              <svg viewBox="0 0 520 180" role="img" aria-label={head[y] + tr(" 차트")}>
                <line x1="24" x2="505" y1={yy(0)} y2={yy(0)} stroke="currentColor" opacity=".35" />
                {points.length > 10 && (
                  <text className="fill-foreground text-sm" x="4" y="16">
                    {shortMeasure(String(max))}
                  </text>
                )}
                {points.length <= 500 &&
                  points.map((p, i) => {
                    const prev = points[i - 1],
                      px = xx(p.x),
                      py = yy(p.y),
                      w = Math.min(46, 340 / points.length);
                    return (
                      <g
                        key={p.record}
                        onClick={() => jump(p.record)}
                        className={
                          record === p.record
                            ? "cursor-pointer fill-evidence-highlight text-evidence-highlight"
                            : "cursor-pointer fill-experiment text-experiment hover:fill-success"
                        }
                      >
                        <title>{p.label + " · " + p.y}</title>
                        {chart === "line" && prev && prev.pos === p.pos - 1 && (
                          <line
                            x1={xx(prev.x)}
                            y1={yy(prev.y)}
                            x2={px}
                            y2={py}
                            stroke="currentColor"
                          />
                        )}
                        {chart === "bar" ? (
                          <rect
                            x={px - w / 2}
                            width={w}
                            y={Math.min(py, yy(0))}
                            height={Math.max(1, Math.abs(yy(0) - py))}
                            rx="2"
                          />
                        ) : (
                          <circle cx={px} cy={py} r={4} />
                        )}
                        {points.length <= 10 && (
                          <>
                            <text
                              className="fill-foreground text-sm"
                              x={px}
                              y={py - 7}
                              textAnchor="middle"
                            >
                              {shortMeasure(String(p.y))}
                            </text>
                            <text
                              className="fill-foreground text-sm"
                              x={px}
                              y="170"
                              textAnchor="middle"
                            >
                              {p.label.length > Math.min(10, Math.floor(54 / points.length))
                                ? tr("{n}행").replace("{n}", String(p.record))
                                : p.label}
                            </text>
                          </>
                        )}
                      </g>
                    );
                  })}
              </svg>
            )}
            {points.length > 500 && (
              <canvas
                className="absolute inset-0 h-full w-full text-info"
                ref={canvas}
                width={520}
                height={180}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const d = (p: (typeof points)[number]) =>
                    Math.hypot(
                      xx(p.x) - ((e.clientX - rect.left) * 520) / rect.width,
                      yy(p.y) - ((e.clientY - rect.top) * 180) / rect.height,
                    );
                  const best = points.reduce((a, b) => (d(a) < d(b) ? a : b));
                  jump(best.record);
                }}
              />
            )}
          </div>
          {cellUnits.size === 1 && (
            <PlotStatsStrip
              values={points.map((p) => p.y)}
              unit={
                points[0]?.unit ||
                (!hidden.includes(unit) && units.size === 1 ? (data[0]?.cells[unit] ?? "") : "")
              }
            />
          )}
        </>
      ) : (
        <small className="text-sm text-muted-foreground">{tr("숫자 열을 선택해 주세요.")}</small>
      )}
    </>
  );
}

function revealColumn(viewport: HTMLElement, cell: HTMLElement) {
  const pinned = cell.closest("tr")?.firstElementChild?.getBoundingClientRect().width ?? 0;
  const bounds = viewport.getBoundingClientRect();
  const rect = cell.getBoundingClientRect();
  if (rect.left < bounds.left + pinned || rect.right > bounds.right)
    viewport.scrollBy({ left: rect.left - bounds.left - pinned - 4 });
}

function trackWidth(table: HTMLTableElement | null) {
  const viewport = table?.parentElement;
  if (!viewport || !table) return;
  return observeResize([viewport, table], () => {
    const selected = table.querySelector<HTMLElement>('[aria-current="true"]');
    if (selected) revealColumn(viewport, selected);
  });
}

function Viewport({
  viewport,
  data,
  record,
  column,
  jump,
  hidden,
  rowHeight,
  head,
  sort,
  order,
  pointsAvailable,
  precise,
  y,
  select,
  file,
}: Pick<Props, "file" | "hidden" | "select"> & {
  viewport: RefObject<HTMLDivElement | null>;
  data: Row[];
  record: number | null;
  column: number;
  jump: number;
  rowHeight: number;
  head: string[];
  sort: { col: number; asc: boolean };
  order: (value: { col: number; asc: boolean }) => void;
  pointsAvailable: boolean;
  precise: boolean;
  y: number;
}) {
  const [top, scroll] = useState(0);
  const start = Math.max(0, Math.floor(top / rowHeight) - 3),
    end = Math.min(data.length, start + 36);
  const target = record === null ? -1 : data.findIndex((r) => r.record === record);
  const revealed = useRef({ target: -1, column: -1, jump: 0 });
  const active = useRef<HTMLButtonElement>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Reveal a logical cell after virtualization mounts it, without trapping manual scrolling.
  useLayoutEffect(() => {
    const el = viewport.current;
    const last = revealed.current;
    if (!el || (last.target === target && last.column === column && last.jump === jump)) return;
    if (target >= 0) {
      if (
        target * rowHeight < el.scrollTop ||
        (target + 2) * rowHeight > el.scrollTop + el.clientHeight
      )
        el.scrollTo({ top: Math.max(0, (target - 2) * rowHeight) });
      if (target < start || target >= end) return;
      const cell = active.current;
      if (cell) {
        revealColumn(el, cell);
        if (last.jump !== jump) {
          cell.scrollIntoView({ block: "nearest", inline: "nearest" });
          cell.focus({ preventScroll: true });
        }
      }
    }
    revealed.current = { target, column, jump };
  });
  return (
    <div
      data-review="gridbox"
      className="max-h-96 overflow-auto scroll-pt-10 scroll-pl-12 rounded-lg border border-border bg-card text-sm tabular-nums"
      ref={viewport}
      onScroll={(e) => scroll(e.currentTarget.scrollTop)}
    >
      <table ref={trackWidth} className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-20 border-b border-border bg-card px-2 text-left text-sm font-medium text-muted-foreground">
              {tr("행")}
            </th>
            {head.map((name, i) =>
              hidden.includes(i) ? null : (
                <th
                  aria-sort={sort.col === i ? (sort.asc ? "ascending" : "descending") : undefined}
                  className="sticky top-0 z-10 border-b border-border bg-card px-1 text-left text-sm font-medium"
                  key={name + ":" + i.toString()}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => order({ col: i, asc: sort.col !== i || !sort.asc })}
                  >
                    {name}
                    {sort.col === i ? (sort.asc ? " ↑" : " ↓") : ""}
                  </Button>
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          <tr style={{ height: start * rowHeight }} />
          {data.slice(start, end).map((r) => (
            <tr
              key={r.record}
              data-selected={record === r.record}
              className="h-9 border-t border-border data-[selected=true]:bg-info/10"
            >
              <td className="sticky left-0 z-1 bg-card px-2 font-mono text-sm text-muted-foreground">
                {r.record}
              </td>
              {r.cells.map((cell, i) =>
                hidden.includes(i) ? null : (
                  <td
                    className={
                      i === 0
                        ? "max-w-48 truncate px-1"
                        : numeric(cell).kind === "invalid"
                          ? "max-w-64 truncate px-1"
                          : "max-w-64 truncate px-1 text-right font-mono text-meta"
                    }
                    key={head[i] + ":" + i.toString()}
                  >
                    <Button
                      ref={record === r.record && column === i ? active : null}
                      aria-current={record === r.record && column === i ? true : undefined}
                      variant={record === r.record && column === i ? "highlight" : "ghost"}
                      size="sm"
                      title={cell}
                      onClick={() =>
                        select(
                          {
                            file: file.name,
                            locator: { kind: "csv_cell", record: r.record, column: i + 1 },
                          },
                          cell,
                        )
                      }
                    >
                      {cell === ""
                        ? tr("결측")
                        : i === y && pointsAvailable && numeric(cell).kind === "invalid"
                          ? tr("오류 ·") + " " + cell
                          : precise || i === 0
                            ? cell
                            : shortMeasure(cell)}
                    </Button>
                  </td>
                ),
              )}
            </tr>
          ))}
          <tr style={{ height: Math.max(0, data.length - end) * rowHeight }} />
        </tbody>
      </table>
    </div>
  );
}
