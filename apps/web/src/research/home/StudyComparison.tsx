import { useState } from "react";
import { Button } from "~/components/ui/button";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { useResearchLocale } from "../i18n";
import { studyInfo } from "../study/studyNavigation";
import { fittedTextLength, hasFailedCheck, reportsUnit } from "../study/studyStats";
import type { HomeStudy } from "./useHomeStudies";
const identity = ({ project, state }: HomeStudy) =>
  JSON.stringify([project.environmentId, project.id, state.study?.studyId]);

function targetSignature({ state }: HomeStudy) {
  return JSON.stringify(
    (state.targets ?? [])
      .map((t) => JSON.stringify([t.targetId, t.mode, t.allowed, t.sshHost, t.sshConfigFile]))
      .sort(),
  );
}

function BranchPath({
  rows,
  tip,
  reference,
  compare,
  ko,
}: {
  rows: HomeStudy[];
  tip: HomeStudy;
  reference: HomeStudy;
  compare: (row: HomeStudy) => void;
  ko: boolean;
}) {
  const byId = new Map(
    rows
      .filter((row) => row.project === tip.project)
      .map((row) => [String(row.state.study?.studyId), row]),
  );
  const path: HomeStudy[] = [];
  const seen = new Set<HomeStudy>();
  let cursor: HomeStudy | undefined = tip;
  let incomplete = false;
  while (cursor) {
    if (seen.has(cursor)) {
      incomplete = true;
      break;
    }
    seen.add(cursor);
    path.push(cursor);
    const parent: string | undefined = studyInfo(cursor.state).branch?.source;
    if (!parent) break;
    cursor = byId.get(parent);
    if (!cursor) incomplete = true;
  }
  if (path.length < 2 && !incomplete) return null;
  const title = ko ? "가설 변경 경로" : "Hypothesis history";
  return (
    <div className="mb-3 space-y-1">
      <p className="font-medium">{title}</p>
      <p className="text-muted-foreground">
        {ko
          ? "이전 가설을 누르면 비교 기준이 바뀌어요."
          : "Select an earlier hypothesis to use it as the reference."}
      </p>
      {incomplete && (
        <p className="text-warning-foreground">
          {ko ? "이전 기록 일부를 확인할 수 없어요." : "Part of this history is unavailable."}
        </p>
      )}
      <ol aria-label={title} className="max-h-60 overflow-auto">
        {path.reverse().map((row) => {
          const reason = studyInfo(row.state).branch?.text;
          const hypothesis = row.state.study?.hypothesis;
          return (
            <li className="ml-1 border-l pl-2 py-0.5" key={identity(row)}>
              {reason && (
                <p className="py-1 text-muted-foreground wrap-anywhere">
                  <span aria-hidden>↳ </span>
                  {reason}
                </p>
              )}
              {row === tip ? (
                <p className="font-medium text-info-foreground wrap-anywhere">{hypothesis}</p>
              ) : (
                <Button
                  size="sm-multiline"
                  variant={row === reference ? "secondary" : "ghost"}
                  aria-pressed={row === reference}
                  className="max-w-full text-left"
                  onClick={() => compare(row)}
                >
                  <span className="min-w-0 wrap-anywhere">{hypothesis}</span>
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function StudyComparison({
  entries,
  open,
}: {
  entries: HomeStudy[];
  open: (row: HomeStudy, run?: string) => void;
}) {
  const ko = useResearchLocale() === "ko";

  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const counts = new Map<HomeStudy["project"], number>();
  for (const row of entries) {
    if (row.state.study?.studyId) counts.set(row.project, (counts.get(row.project) ?? 0) + 1);
  }
  const pairs = entries.filter((e) => e.state.study?.studyId && (counts.get(e.project) ?? 0) > 1);
  const first = pairs[0];
  const parent = first ? studyInfo(first.state).branch?.source : undefined;
  const a =
    pairs.find((e) => identity(e) === left) ??
    pairs.find((e) => e.project === first?.project && e.state.study?.studyId === parent) ??
    first;
  if (!a) return null;
  const others = pairs.filter((e) => e.project === a.project && e !== a);
  const b =
    others.find((e) => identity(e) === right) ??
    others.find((e) => studyInfo(e.state).branch?.source === a.state.study?.studyId) ??
    others.find((e) => e.state.study?.studyId === studyInfo(a.state).branch?.source) ??
    others[0];
  if (!b) return null;
  const source =
    studyInfo(a.state).branch?.source === b.state.study?.studyId
      ? b
      : studyInfo(b.state).branch?.source === a.state.study?.studyId
        ? a
        : null;
  const pair = [a, b];
  const leftStudy = a.state.study;
  const rightStudy = b.state.study;
  const changes = [
    leftStudy?.hypothesis !== rightStudy?.hypothesis && (ko ? "가설" : "Hypothesis"),
    (leftStudy?.metric !== rightStudy?.metric ||
      leftStudy?.metricUnit !== rightStudy?.metricUnit ||
      leftStudy?.metricDirection !== rightStudy?.metricDirection) &&
      (ko ? "측정 기준" : "Metric"),
    leftStudy?.baselineCommand !== rightStudy?.baselineCommand && (ko ? "기준선" : "Baseline"),
    leftStudy?.experimentCommand !== rightStudy?.experimentCommand && (ko ? "비교 방법" : "Method"),
    leftStudy?.followUpCommand !== rightStudy?.followUpCommand && (ko ? "후속 확인" : "Follow-up"),
    leftStudy?.policy !== rightStudy?.policy && (ko ? "배치 정책" : "Placement"),
    targetSignature(a) !== targetSignature(b) && (ko ? "후보 장비" : "Targets"),
  ].filter(Boolean);
  const same =
    a.state.study?.metric === b.state.study?.metric &&
    a.state.study?.metricUnit === b.state.study?.metricUnit &&
    a.state.study?.metricDirection === b.state.study?.metricDirection;
  const titleCounts = new Map<string, number>();
  for (const row of pairs) {
    const key = studyInfo(row.state).title + " · " + row.project.title;
    titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
  }
  const studyLabel = (row: HomeStudy) => {
    const base = studyInfo(row.state).title + " · " + row.project.title;
    if ((titleCounts.get(base) ?? 0) <= 1) return base;
    const createdAt = row.state.study?.createdAt;
    const stamp = createdAt
      ? new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date(createdAt))
      : row.state.study?.studyId.slice(-4);
    return `${base} (${stamp})`;
  };
  const latestMeasured = (row: HomeStudy) =>
    row.state.runs
      .filter((r) => r.conditionValue != null && r.baselineValue != null)
      .toSorted((x, y) => y.startedAt - x.startedAt)[0];
  const runA = latestMeasured(a);
  const runB = latestMeasured(b);
  // A failed check or another reported unit leaves the values readable but not comparable.
  const trusted = (row: HomeStudy, run: ReturnType<typeof latestMeasured>) =>
    run !== undefined &&
    run.status === "completed" &&
    !hasFailedCheck(run.checks) &&
    reportsUnit(run, row.state.study?.metricUnit ?? "");
  const comparable = same && trusted(a, runA) && trusted(b, runB);
  const changeText = (delta: number, unit: string, from?: number) => {
    const amount = `${delta > 0 ? "+" : ""}${Number(delta.toPrecision(5))}`;
    // A difference between two percentages is in points, not another percentage.
    if (unit === "%") return amount + (ko ? " %p" : " pp");
    const rate = from ? (delta / Math.abs(from)) * 100 : null;
    return `${amount} ${unit}${rate !== null ? ` (${rate > 0 ? "+" : ""}${rate.toFixed(1)}%)` : ""}`;
  };
  const crossDelta =
    comparable && runA?.conditionValue != null && runB?.conditionValue != null
      ? runB.conditionValue - runA.conditionValue
      : null;
  const crossText =
    crossDelta !== null
      ? changeText(crossDelta, a.state.study?.metricUnit ?? "", runA?.conditionValue ?? undefined)
      : null;
  const chartBars =
    comparable &&
    runA?.baselineValue != null &&
    runA?.conditionValue != null &&
    runB?.baselineValue != null &&
    runB?.conditionValue != null
      ? ([
          {
            key: "a-base",
            label: ko ? "기준 연구 · 기준선" : "Ref · baseline",
            value: runA.baselineValue,
            fillClass: "fill-muted-foreground/45",
          },
          {
            key: "a-cond",
            label: ko ? "기준 연구 · 실험" : "Ref · condition",
            value: runA.conditionValue,
            fillClass: "fill-experiment",
          },
          {
            key: "b-base",
            label: ko ? "비교 연구 · 기준선" : "Comp · baseline",
            value: runB.baselineValue,
            fillClass: "fill-muted-foreground/45",
          },
          {
            key: "b-cond",
            label: ko ? "비교 연구 · 실험" : "Comp · condition",
            value: runB.conditionValue,
            fillClass: "fill-experiment/45 stroke-experiment",
          },
        ] as const)
      : null;
  const renderCrossChart = () => {
    if (!chartBars) return null;
    const unit = a.state.study?.metricUnit ?? "";
    const metric = a.state.study?.metric ?? "";
    const vals = chartBars.map((bar) => bar.value);
    const min = Math.min(0, ...vals);
    const max = Math.max(0, ...vals);
    const span = max - min || 1;
    const w = 640;
    const labelW = 148;
    const valueW = 120;
    const plotW = w - labelW - valueW;
    const rowH = 32;
    const h = 18 + chartBars.length * rowH;
    const toX = (v: number) => labelW + ((v - min) / span) * plotW;
    const zeroX = toX(0);
    return (
      <figure
        data-study="cross-comparison-chart"
        className="mb-3 rounded-lg border border-border/70 bg-muted/20 p-3"
      >
        <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2 text-meta text-muted-foreground">
          <span className="font-medium text-foreground">
            {metric}
            {unit ? ` (${unit})` : ""}
          </span>
          {crossText !== null && (
            <span className="tabular-nums text-info-foreground">
              {ko ? "실험값 차이" : "Condition Δ"} <strong>{crossText}</strong>
            </span>
          )}
        </figcaption>
        <svg
          viewBox={`0 0 ${w} ${h}`}
          role="img"
          aria-label={
            ko ? `${metric} 연구 간 비교 막대 차트` : `Cross-study bar chart for ${metric}`
          }
          className="h-auto w-full max-w-full"
        >
          <line x1={zeroX} y1={6} x2={zeroX} y2={h - 6} className="stroke-border" strokeWidth={1} />
          {chartBars.map((bar, i) => {
            const y = 10 + i * rowH;
            const x1 = toX(Math.min(0, bar.value));
            const x2 = toX(Math.max(0, bar.value));
            const barW = Math.max(3, x2 - x1);
            const valueText = `${Number(bar.value.toPrecision(5))}${unit && unit !== "%" ? ` ${unit}` : unit}`;
            return (
              <g key={bar.key}>
                <text
                  x={labelW - 10}
                  y={y + 16}
                  textAnchor="end"
                  className="fill-muted-foreground text-xs"
                >
                  {bar.label}
                </text>
                <rect
                  x={labelW}
                  y={y + 2}
                  width={plotW}
                  height={20}
                  rx={4}
                  className="fill-muted/70"
                />
                <rect x={x1} y={y + 2} width={barW} height={20} rx={4} className={bar.fillClass} />
                <text
                  x={labelW + plotW + 10}
                  y={y + 16}
                  textAnchor="start"
                  textLength={fittedTextLength(valueText, valueW - 12, 12)}
                  lengthAdjust="spacingAndGlyphs"
                  className="fill-foreground text-xs font-semibold tabular-nums"
                >
                  {valueText}
                </text>
              </g>
            );
          })}
        </svg>
      </figure>
    );
  };
  return (
    <section
      aria-label={ko ? "결과 비교" : "Compare results"}
      className="min-w-0 border-t border-border/70 pt-4 text-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-foreground">
            {ko ? "연구 결과 비교" : "Compare studies"}
          </h3>
          {crossText !== null ? (
            <span className="rounded bg-info/10 px-1.5 py-0.5 font-medium tabular-nums text-info-foreground">
              {crossText}
            </span>
          ) : null}
        </div>
      </div>

      <>
        <div className="my-3 grid gap-3 sm:grid-cols-2">
          {([true, false] as const).map((first) => (
            <ChoiceSelect
              key={String(first)}
              aria-label={
                first
                  ? ko
                    ? "기준 연구"
                    : "Reference study"
                  : ko
                    ? "비교 연구"
                    : "Comparison study"
              }
              value={identity(first ? a : b)}
              options={(first ? pairs : others).map((row) => ({
                value: identity(row),
                label: studyLabel(row),
              }))}
              onValueChange={
                first
                  ? (id) => {
                      setLeft(id);
                      setRight("");
                    }
                  : setRight
              }
            />
          ))}
        </div>
        <BranchPath
          rows={pairs}
          tip={source === b ? a : b}
          reference={source === b ? b : a}
          ko={ko}
          compare={(row) => {
            setLeft(identity(row));
            setRight(identity(source === b ? a : b));
          }}
        />
        <p className="my-3 text-muted-foreground">
          {source === b
            ? ko
              ? "분기한 가설 ← 이전 가설"
              : "Branch ← Parent"
            : source
              ? ko
                ? "이전 가설 → 분기한 가설"
                : "Parent → Branch"
              : ko
                ? "같은 프로젝트의 연구"
                : "Studies in this project"}{" "}
          ·{" "}
          {same
            ? ko
              ? "지표가 같아도 측정 조건을 확인해 주세요."
              : "Check conditions even for matching metrics."
            : ko
              ? "지표·단위·방향이 달라요."
              : "Different metrics, units or directions."}
        </p>
        {changes.length > 0 && (
          <p className="mb-3 font-medium text-info-foreground">
            {ko ? "달라진 항목" : "Changed"} · {changes.join(" · ")}
          </p>
        )}
        {renderCrossChart()}
        <div className="grid gap-3 sm:grid-cols-2">
          {pair.map((row) => {
            const info = studyInfo(row.state);
            const run = latestMeasured(row);
            const runDelta =
              trusted(row, run) && run?.baselineValue != null && run.conditionValue != null
                ? run.conditionValue - run.baselineValue
                : null;
            return (
              <div
                className="flex min-w-0 flex-col gap-2 border-l pl-3 wrap-anywhere"
                key={identity(row)}
              >
                <strong>{row.state.study?.hypothesis}</strong>
                <p className="text-muted-foreground tabular-nums">
                  {ko ? `실행 ${row.state.runs.length}건` : `${row.state.runs.length} runs`}
                  {runDelta !== null
                    ? ` · ${ko ? "최근 변화" : "Latest delta"} ${changeText(runDelta, row.state.study?.metricUnit ?? "")}`
                    : ""}
                </p>
                {info.branch && (
                  <p>
                    {ko ? "분기 이유" : "Reason"} · {info.branch.text}
                  </p>
                )}
                <p className="tabular-nums">
                  {row.state.study?.metric} ·{" "}
                  {run
                    ? run.baselineValue +
                      " → " +
                      run.conditionValue +
                      " " +
                      row.state.study?.metricUnit
                    : ko
                      ? "측정 전"
                      : "No measurements"}
                </p>
                {run && (
                  <p className="text-muted-foreground">
                    {run.conditionLabel} · {run.targetId} · {run.runId}
                  </p>
                )}
                <p>
                  {ko ? "관찰" : "Observation"} · {info.observed ?? "–"}
                </p>
                <p>
                  {ko ? "판단" : "Decision"} · {info.decision?.text ?? "–"}
                </p>
                <Button
                  className="mt-auto self-start"
                  variant="outline"
                  size="compact"
                  onClick={() => open(row, run?.runId)}
                >
                  {ko ? "연구 열기" : "Open study"}
                </Button>
              </div>
            );
          })}
        </div>
      </>
    </section>
  );
}
