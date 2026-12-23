import { useState } from "react";
import { CheckIcon } from "~/components/solar";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "~/components/ui/select";
import { Textarea } from "~/components/ui/textarea";
import { describe, origin, seriesFor, type Intake, type Measurement } from "./evidence";
import { DisclosureSummary } from "../ui";

function changeLabel(a: Measurement, b: Measurement, ko: boolean) {
  if (a.value === b.value) return ko ? "변화 없음" : "No change";
  const up = b.value > a.value;
  const delta = Math.abs(b.value - a.value);
  if (!Number.isFinite(delta)) return up ? (ko ? "증가" : "Increase") : ko ? "감소" : "Decrease";
  const amount = Number(delta.toPrecision(8)) + (b.unit === "%" ? "%p" : b.unit);
  return ko ? amount + (up ? " 증가" : " 감소") : (up ? "Up " : "Down ") + amount;
}

function EvidenceSelect({
  name,
  options,
  value,
  source,
  onChange,
}: {
  name: string;
  options: { value: string; label: string }[];
  value: string;
  source?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger aria-label={name} className={source ? "min-w-0" : "w-auto min-w-0 max-w-full"}>
        <span className="min-w-0 py-1.5 text-sm wrap-anywhere">
          {source ?? options.find((option) => option.value === value)?.label}
        </span>
      </SelectTrigger>
      <SelectPopup
        alignItemWithTrigger={false}
        sideOffset={5}
        className="max-w-[min(max(24rem,var(--anchor-width)),var(--available-width))]"
      >
        {options.map((option) => (
          <SelectItem key={option.value} label={option.label} value={option.value}>
            <span className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 wrap-anywhere">{option.label}</span>
              <CheckIcon
                aria-hidden
                className={option.value === value ? "size-4" : "invisible size-4"}
              />
            </span>
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

function Compare({ points, ko }: { points: Measurement[]; ko: boolean }) {
  const [start, setStart] = useState("0");
  const [end, setEnd] = useState(String(points.length - 1));
  const a = points[Number(start)];
  const b = points[Number(end)];
  if (!a || !b) return null;
  const options = points.map((item, i) => ({
    value: String(i),
    label: i + 1 + ". " + item.value + item.unit + " · " + origin(item),
  }));
  return (
    <>
      <div
        className="flex flex-wrap items-baseline gap-x-3 gap-y-1 wrap-anywhere tabular-nums"
        role="status"
      >
        <span className="text-xl font-semibold">
          {a.value}
          {a.unit} → {b.value}
          {b.unit}
        </span>
        <span className="text-sm font-medium text-secondary-ink">{changeLabel(a, b, ko)}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {[
          { name: ko ? "기준" : "Reference", value: start, point: a, change: setStart },
          { name: ko ? "비교" : "Comparison", value: end, point: b, change: setEnd },
        ].map((row) => (
          <div className="min-w-0 space-y-1" key={row.name}>
            <p className="text-sm text-muted-foreground">{row.name}</p>
            <EvidenceSelect
              name={row.name}
              options={options}
              value={row.value}
              source={Number(row.value) + 1 + ". " + origin(row.point)}
              onChange={row.change}
            />
          </div>
        ))}
      </div>
      <p className="text-sm break-keep wrap-anywhere text-muted-foreground">
        {ko ? "파일 순서로 표시해요." : "Shown in file order."}{" "}
        <span className="inline-block">
          {ko ? "실험 순서와 조건을 확인해 주세요." : "Check the run order and conditions."}
        </span>
      </p>
    </>
  );
}

export function EvidenceView({
  report,
  ko,
  notes,
  onNotes,
}: {
  report: Intake;
  ko: boolean;
  notes: string;
  onNotes: (notes: string) => void;
}) {
  const groups = seriesFor(report);
  const [metric, select] = useState<string>();
  const options = Array.from(groups, ([value, points]) => ({
    value,
    label: value + " (" + points.length + ")",
  })).sort(
    (a, b) =>
      Number((groups.get(b.value)?.length ?? 0) > 1) -
      Number((groups.get(a.value)?.length ?? 0) > 1),
  );
  const current = metric ?? options[0]?.value;
  const points = current ? groups.get(current) : undefined;
  const timeline = report.findings.filter((f) => f.kind !== "measurement");

  return (
    <>
      {current && points?.[0] && (
        <section className="min-w-0 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="shrink-0 text-sm font-medium">
              {points.length > 1
                ? ko
                  ? "수치 변화"
                  : "Value change"
                : ko
                  ? "측정값"
                  : "Measurement"}
            </h3>
            <EvidenceSelect
              name={ko ? "측정 기준" : "Metric"}
              options={options}
              value={current}
              onChange={select}
            />
          </div>
          {points.length > 1 ? (
            <Compare key={current} ko={ko} points={points} />
          ) : (
            <div className="space-y-1 wrap-anywhere" role="status">
              <p className="text-xl font-semibold tabular-nums">
                {points[0].value}
                {points[0].unit}
              </p>
              <p className="text-sm text-muted-foreground">{origin(points[0])}</p>
            </div>
          )}
        </section>
      )}
      {report.skipped.length > 0 && (
        <p role="alert" className="wrap-anywhere text-reading">
          {ko ? "읽기 실패 또는 512 KB 초과" : "Unreadable or over 512 KB"} ·{" "}
          {report.skipped.join(", ")}
        </p>
      )}
      {report.partial.length > 0 && (
        <p role="status" className="wrap-anywhere text-reading">
          {ko
            ? "형식 또는 추출 한도 때문에 일부만 확인"
            : "Partial due to format or extraction limit"}{" "}
          · {report.partial.join(", ")}
        </p>
      )}
      {timeline.length > 0 && (
        <details className="border-t">
          <DisclosureSummary>
            <span>{ko ? "질문과 판단 기록" : "Questions and decisions"}</span>
            <span className="ml-2 text-muted-foreground tabular-nums">{timeline.length}</span>
          </DisclosureSummary>
          <ol className="space-y-3 pt-1">
            {timeline.map((f) => (
              <li key={JSON.stringify([f.path, f.ordinal])} className="wrap-anywhere text-sm">
                {describe(f, ko)}
                <p className="text-sm text-muted-foreground">{origin(f)}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
      {!report.findings.length && (
        <p role="status" className="text-sm">
          {ko
            ? "읽을 수 있는 수치나 기록이 없어요. 메모를 추가할 수 있어요."
            : "No measurements or decisions found. You can add notes."}
        </p>
      )}
      <details className="border-t">
        <DisclosureSummary>
          <span>{ko ? "내 메모" : "My notes"}</span>
          {notes.trim() && (
            <span className="ml-2 text-muted-foreground">{ko ? "내용 있음" : "Has notes"}</span>
          )}
        </DisclosureSummary>
        <Textarea
          size="sm"
          value={notes}
          onChange={(e) => onNotes(e.target.value)}
          maxLength={1500}
          aria-label={ko ? "내 메모" : "My notes"}
          placeholder={
            ko
              ? "당시 내린 판단과 다음에 확인할 질문을 적어 주세요."
              : "Record your decision and what to check next."
          }
        />
      </details>
    </>
  );
}
