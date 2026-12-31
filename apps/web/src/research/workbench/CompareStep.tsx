import { MarkdownMath } from "~/components/chat/MarkdownMath";
import { equation } from "./reportMath";
import { Button } from "~/components/ui/button";
import { CollapsibleRegion } from "~/components/ui/collapsible";
import { Input } from "~/components/ui/input";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { initialMeasure, inferMeasure, measures, shortMeasure } from "./tableMeasures";
import { tr } from "./translations";

import { useState, useEffect, useEffectEvent, useRef, useId } from "react";
import type { Panel } from "./Inspector";
import type {
  ComparisonInput,
  Comparison as SavedComparison,
  DocumentData,
  MetricSource,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { latest } from "../../../../../packages/research-workbench-core/src/model.ts";
import {
  controls,
  labels,
  type Question,
} from "../../../../../packages/research-workbench-core/src/index.ts";

type Pair = SavedComparison["results"][number];

function changeLabel(math: NonNullable<Pair["math"]>) {
  const improvement = math.unit === "%p" ? null : math.improvement;
  const n = improvement ?? math.diff;
  const unit = improvement === null ? math.unit : "%";
  const sign = n < 0 ? "−" : n > 0 ? "+" : "";
  const magnitude = Math.abs(n);
  const digits = improvement !== null && !Number.isInteger(n) ? 2 : 1;
  const amount = n !== 0 && magnitude < 0.1 ? magnitude.toPrecision(2) : magnitude.toFixed(digits);
  const display = sign + amount + (unit.startsWith("%") ? "" : " ") + unit;
  return (improvement === null ? tr("차이") : tr("개선율")) + " " + display;
}

function differences(pair: Pair) {
  return pair.checks.filter((c) => c.state === "mismatch" || c.state === "unrecorded");
}

function missingFields(pair: Pair) {
  return differences(pair).map((c) => tr(labels[c.key] ?? c.key));
}

export function ComparisonSummary({
  comparison,
}: {
  comparison: Pick<SavedComparison, "metrics" | "results">;
}) {
  const pairs = comparison.results;
  const pair =
    pairs.find((p) => p.status === "incompatible") ??
    pairs.find((p) => p.status === "incomplete") ??
    pairs[0];
  if (!pair) return null;
  const base = comparison.metrics?.[0];
  const next = comparison.metrics?.[1];
  const value = (n: number) => (Number.isSafeInteger(n) ? n.toFixed(1) : shortMeasure(String(n)));
  const values =
    base && next
      ? " (" +
        value(base.value) +
        (base.unit !== next.unit ? " " + base.unit : "") +
        " → " +
        value(next.value) +
        " " +
        next.unit +
        ")"
      : "";
  const summary = pair.math
    ? tr("조건 일치") + " · " + changeLabel(pair.math) + values
    : [
        pair.status === "incompatible" ? tr("조건 불일치") : tr("기록 부족"),
        ...new Set(pairs.flatMap(missingFields)),
      ].join(" · ");
  const text =
    pair.math && pairs.length > 1
      ? summary + " · " + tr("그 외 {n}건").replace("{n}", String(pairs.length - 1))
      : summary;
  return (
    <p
      data-review="comparison-summary"
      className="line-clamp-2 pt-1 text-meta leading-relaxed text-muted-foreground tabular-nums"
    >
      {text}
    </p>
  );
}

function withoutUnit(column: string, unit: string) {
  if (!unit) return column;
  const suffix = ["(" + unit + ")", "[" + unit + "]", " " + unit].find((s) => column.endsWith(s));
  return suffix ? column.slice(0, -suffix.length).trimEnd() || column : column;
}

function comparisonValues(comparison: SavedComparison, index: number) {
  const a = comparison.metrics?.[0],
    b = comparison.metrics?.[index + 1];
  if (!a || !b) return null;
  return [
    shortMeasure(String(a.value)) + (a.unit && a.unit !== b.unit ? " " + a.unit : ""),
    shortMeasure(String(b.value)) + (b.unit ? " " + b.unit : ""),
  ].join(" → ");
}

export function CompareStep(props: Panel & { ask: (text: string) => void; close: () => void }) {
  const { state, claim, version, ask } = props;
  const compare =
    state.comparisons.find((x) => x.id === props.selectedComparison && x.claim === claim?.id) ??
    latest(state.comparisons, claim?.id ?? "");
  const [editing, edit] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const baselineId = useId();
  const hasTable = version.files.some((file) => file.kind === "csv");
  function switchMode(id: string | null) {
    // Keep focus in the dialog while the button that initiated the change unmounts.
    document.activeElement?.closest("fieldset")?.focus({ preventScroll: true });
    edit(id);
    requestAnimationFrame(() => {
      const target = id ? document.getElementById(baselineId) : trigger.current;
      target?.focus();
    });
  }
  if (!compare?.results.length || editing === compare.id) {
    if (!hasTable)
      return <p className="text-muted-foreground">{tr("이 버전에는 비교할 표가 없어요.")}</p>;
    return (
      <Comparison
        key={compare?.id ?? claim?.id}
        {...props}
        baselineId={baselineId}
        previous={compare}
        cancel={compare?.results.length ? () => switchMode(null) : undefined}
      />
    );
  }
  const { base } = compare;
  const openFile =
    version.files.find((f) => f.name === props.resume.file) ??
    version.files.find((f) => f.kind === "markdown");
  const column = version.files.find((file) => file.name === base.file)?.columns?.[base.column - 1];
  const unit = compare.metrics?.[0]?.unit;
  const metric =
    column && unit && compare.metrics?.every((m) => m.unit === unit)
      ? withoutUnit(column, unit)
      : column;
  const direction = base.direction === "lower" ? tr("낮을수록 좋음") : tr("높을수록 좋음");
  return (
    <div className="min-w-0 space-y-4">
      {compare.results.map((pair, index) => {
        const before =
          compare.metrics?.[0]?.conditions.model || tr("{n}행").replace("{n}", String(base.record));
        const after =
          compare.metrics?.[index + 1]?.conditions.model ||
          tr("{n}행").replace("{n}", String(compare.candidates[index]?.record));
        const rows = differences(pair);
        const values = comparisonValues(compare, index);
        const matched = pair.status === "comparable";
        return (
          <section
            data-review="result"
            className="space-y-2 wrap-anywhere tabular-nums not-first:border-t not-first:border-border not-first:pt-4"
            tabIndex={-1}
            key={compare.id + ":" + String(index)}
          >
            {matched ? (
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="text-section font-semibold">
                  {before} → {after}
                </h3>
                <span className="font-medium text-success-foreground">{tr("비교 가능")}</span>
              </div>
            ) : (
              <>
                <h3 className="flex items-baseline gap-2 text-section font-semibold text-warning-foreground">
                  <span>
                    {pair.status === "incompatible" ? tr("조건 불일치") : tr("기록 부족")}
                  </span>
                  <span className="text-sm font-medium">({rows.length})</span>
                </h3>
                <table className="w-full table-fixed border-y text-start text-sm leading-relaxed [&_td]:p-2 [&_th]:p-2 [&_th]:text-start [&_tr]:align-top">
                  <caption className="sr-only">{tr("비교 조건")}</caption>
                  <thead className="bg-muted/60">
                    <tr>
                      <th scope="col">{tr("항목")}</th>
                      <th scope="col">
                        {before === after ? tr("기준") + " · " : null}
                        {before}
                      </th>
                      <th scope="col">
                        {before === after ? tr("후보") + " · " : null}
                        {after}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {rows.map(({ key, a, b }) => (
                      <tr key={key}>
                        <th scope="row" className="font-medium text-muted-foreground">
                          {tr(labels[key] ?? key)}
                        </th>
                        <td>{a || tr("미기록")}</td>
                        <td>{b || tr("미기록")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              {matched && pair.math && (
                <p className="text-page font-semibold">{changeLabel(pair.math)}</p>
              )}
              {values && <p className="text-reading">{values}</p>}
            </div>
            {matched && pair.math && openFile?.kind !== "markdown" && (
              <SideEquation comparison={compare} index={index} />
            )}
            {!matched && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  ask(
                    tr("{fields} 조건을 맞춘 결과가 있나요?").replace("{fields}", () =>
                      missingFields(pair).join(", "),
                    ),
                  )
                }
              >
                {tr("조건 질문 작성")}
              </Button>
            )}
          </section>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className="min-w-0 text-sm text-muted-foreground wrap-anywhere">
          {[base.file, metric || tr("열") + " " + base.column, direction].join(" · ")}
        </p>
        {hasTable && (
          <Button ref={trigger} variant="outline" size="lg" onClick={() => switchMode(compare.id)}>
            {tr("조건 변경")}
          </Button>
        )}
      </div>
    </div>
  );
}
function SideEquation({
  comparison,
  index,
}: {
  comparison: import("../../../../../packages/research-workbench-core/src/model.ts").Comparison;
  index: number;
}) {
  const math = equation(comparison, index);
  return math ? (
    <div className="text-sm">
      <MarkdownMath tex={math.tex} display />
    </div>
  ) : null;
}
function Comparison({
  version,
  run,
  write,
  claim,
  previous,
  baselineId,
  cancel,
  close,
}: Panel & {
  previous: SavedComparison | undefined;
  baselineId: string;
  cancel: (() => void) | undefined;
  close: () => void;
}) {
  const files = version.files.filter((f) => f.kind === "csv");
  const prior = previous?.base;
  const [name, file] = useState(prior?.file ?? files[0]?.name ?? ""),
    [rows, set] = useState<string[][]>([]),
    [manualQuestion, kind] = useState<Question | undefined>(previous?.question);
  const [base, baseline] = useState(prior?.record ?? 2),
    [candidates, choose] = useState(() => previous?.candidates.map((m) => m.record) ?? [3]),
    [column, col] = useState(prior?.column ?? 0),
    [manualUnit, units] = useState(prior?.unit),
    [manualDirection, way] = useState(prior?.direction);
  const [vary, setVary] = useState(previous ? (previous.vary[0] ?? "") : "model");
  const numeric = measures(rows);
  const inferred = inferMeasure(rows, column, base);
  const question = manualQuestion ?? inferred.question;
  const unit = manualUnit ?? inferred.unit;
  const direction = manualDirection ?? inferred.direction;
  const selectColumn = (next: number) => {
    col(next);
    kind(undefined);
    units(undefined);
    way(undefined);
    setVary("model");
  };
  const [more, setMore] = useState(false);
  const [fields, change] = useState<Record<string, string>>(prior?.conditions ?? {});
  const read = useEffectEvent((version: string, file: string) =>
    run<DocumentData>("document", { version, file }),
  );
  // oxlint-disable-next-line ntpo/react-effect-budget -- Read the selected version's immutable table for the comparison controls.
  useEffect(() => {
    let active = true;
    void read(version.id, name)
      .then((d) => {
        if (active) {
          const rows = d.rows ?? [];
          set(rows);
          col((current) => current || (measures(rows)[0]?.i ?? initialMeasure(rows)) + 1);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [name, version.id]);
  const header = rows[0] ?? [];
  const choices = rows.slice(1, 101);
  const options = choices.map((r, i) => {
    const name = shortMeasure(r[0]?.trim() || "");
    const row = tr("행") + " " + (i + 2);
    return {
      value: String(i + 2),
      label: !name
        ? row
        : choices.some((o, j) => i !== j && shortMeasure(o[0]?.trim() || "") === name)
          ? name + " · " + row
          : name,
    };
  });
  const metric = (record: number): MetricSource => ({
    file: name,
    record,
    column,
    unit,
    direction,
    conditions: fields,
  });
  const data: ComparisonInput = {
    claim: claim?.id ?? "",
    base: metric(base),
    candidates: candidates.map(metric),
    vary: vary ? [vary] : [],
    question,
  };
  const metricName = header[column - 1] ?? "";
  const chooseMetric = more || numeric.length > 1;
  const source = [
    name,
    !chooseMetric && metricName,
    metricName !== unit && withoutUnit(metricName, unit) === metricName && unit,
    direction === "lower" ? tr("낮을수록 좋음") : tr("높을수록 좋음"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="space-y-4">
      {!more && <p className="text-reading text-muted-foreground wrap-anywhere">{source}</p>}
      <div className="grid min-w-0 grid-cols-2 gap-3">
        <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
          {tr("기준")}
          <ChoiceSelect
            id={baselineId}
            aria-label={tr("기준")}
            value={String(base ?? "")}
            options={options}
            onValueChange={(selected) => baseline(Number(selected))}
          />
        </label>
        {candidates.map((record, index) => {
          const title = candidates.length === 1 ? tr("후보") : tr("후보") + " " + (index + 1);
          return (
            <label key={title} className="grid min-w-0 gap-1 text-sm text-muted-foreground">
              {title}
              <ChoiceSelect
                aria-label={title}
                value={String(record)}
                options={options}
                onValueChange={(selected) =>
                  choose((current) => current.with(index, Number(selected)))
                }
              />
            </label>
          );
        })}
      </div>
      {chooseMetric && (
        <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
          {tr("측정 기준")}
          <ChoiceSelect
            aria-label={tr("측정 기준")}
            value={String(column ?? "")}
            options={(more ? header.map((name, i) => ({ name, i })) : numeric).map(
              ({ name, i }) => ({ value: String(i + 1), label: name }),
            )}
            onValueChange={(selected) => selectColumn(Number(selected))}
          />
        </label>
      )}
      <CollapsibleRegion open={more}>
        <div className="min-w-0 space-y-3 border-t border-border py-2">
          <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
            {tr("비교 표")}
            <ChoiceSelect
              aria-label={tr("비교 표")}
              value={String(name ?? "")}
              options={files.map((f) => ({ value: String(f.name), label: String(f.name) }))}
              onValueChange={(selected) => {
                if (selected === name) return;
                set([]);
                selectColumn(0);
                change({});
                baseline(2);
                choose([3]);
                file(selected);
              }}
            />
          </label>
          <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
            {tr("비교 질문")}
            <ChoiceSelect
              aria-label={tr("비교 질문")}
              value={String(question ?? "")}
              options={[
                { value: String("latency"), label: String(tr("지연시간")) },
                { value: String("accuracy"), label: String(tr("정확도")) },
                { value: String("loss"), label: String(tr("손실")) },
                { value: String("general"), label: String(tr("일반 실증 비교")) },
              ]}
              onValueChange={(selected) => {
                kind(selected as Question);
                if (selected !== "latency" && vary === "device") setVary("model");
              }}
            />
          </label>
          <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
            {tr("의도적으로 바꾸는 조건")}
            <ChoiceSelect
              aria-label={tr("의도적으로 바꾸는 조건")}
              value={String(vary ?? "")}
              options={[
                { value: String("model"), label: String(tr("방법/모델")) },
                { value: String(""), label: String(tr("없음")) },
                ...(question === "latency"
                  ? [{ value: String("device"), label: String(tr("장비")) }]
                  : []),
              ]}
              onValueChange={(selected) => setVary(selected)}
            />
          </label>
          <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
            {tr("단위")}
            <Input nativeInput size="sm" value={unit} onChange={(e) => units(e.target.value)} />
          </label>
          <ChoiceSelect
            inline
            aria-label={tr("개선 방향")}
            value={String(direction ?? "")}
            options={[
              { value: String("lower"), label: String(tr("낮을수록 좋음")) },
              { value: String("higher"), label: String(tr("높을수록 좋음")) },
            ]}
            onValueChange={(selected) => way(selected as "lower" | "higher")}
          />
          {controls(question)
            .filter((k) => !header.includes(k))
            .map((k) => (
              <label key={k}>
                {tr(labels[k] ?? k)} {tr("· 공통 확인값")}
                <Input
                  nativeInput
                  size="sm"
                  value={fields[k] ?? ""}
                  onChange={(e) => change({ ...fields, [k]: e.target.value })}
                />
              </label>
            ))}
        </div>
      </CollapsibleRegion>
      <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-popover py-2">
        <Button
          variant="ghost-muted"
          size="sm"
          className="me-auto"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          {more ? tr("세부 조건 닫기") : tr("비교 조건 세부 설정")}
        </Button>
        <div className="flex items-center gap-2">
          {cancel && (
            <Button variant="ghost" onClick={cancel}>
              {tr("취소")}
            </Button>
          )}
          <Button
            size="lg"
            disabled={rows.length < 3}
            onClick={() => write("comparisons.check", { ...data }, close)}
          >
            {tr("조건 확인")}
          </Button>
        </div>
      </div>
    </div>
  );
}
