import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import type {
  OrchestrationV2ThreadProjection,
  ResearchStudyRun,
  ResearchLiveProgress,
  ResearchMetricDirection,
  ScopedThreadRef,
} from "@ntpo/contracts";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { useQuietThreadProjection } from "~/state/entities";
import { metricLabel } from "../i18n";
import { useReadingChoice } from "../shell/readingPosition";
import { Fragment, useState } from "react";
import { composerDraftHasUserContent, useComposerDraftStore } from "~/composerDraftStore";
import { revealChat } from "./revealChat";
import { liveMonitorPrompt, monitorProposal, type MonitorBlock } from "./liveMonitorSpec";
import { LivePlot } from "./LivePlot";
import { LiveSampleConvergence } from "./LiveSampleConvergence";
import { DisclosureSummary } from "../ui";

type View = "auto" | Extract<MonitorBlock, string>;

function formatValue(value: number, ko: boolean) {
  const abs = Math.abs(value);
  return value.toLocaleString(ko ? "ko-KR" : "en-US", {
    maximumSignificantDigits: 6,
    notation: abs >= 1e8 || (abs > 0 && abs < 0.0001) ? "scientific" : "standard",
  });
}

function comparison(
  from: number,
  to: number,
  unit: string,
  direction: ResearchMetricDirection,
  ko: boolean,
) {
  const trend =
    from === to ? "neutral" : to < from === (direction === "lower_is_better") ? "better" : "worse";
  const label =
    trend === "neutral"
      ? ko
        ? "변화 없음"
        : "Unchanged"
      : trend === "better"
        ? ko
          ? "개선"
          : "Improved"
        : ko
          ? "악화"
          : "Worse";
  const delta = to - from;
  const ratio = unit !== "%" && from > 0 && to >= 0 ? (delta / from) * 100 : null;
  const prefix = delta > 0 ? "+" : "";
  const amount =
    ratio != null && Number.isFinite(ratio)
      ? prefix +
        formatValue(
          Math.abs(ratio) < 1 ? Number(ratio.toPrecision(2)) : Number(ratio.toFixed(1)),
          ko,
        ) +
        "%"
      : Number.isFinite(delta)
        ? prefix + formatValue(delta, ko) + " " + (unit === "%" ? (ko ? "%p" : "pp") : unit)
        : null;
  return (
    <p data-trend={trend} className="text-reading font-medium text-muted-foreground">
      {ko ? "기준선 대비 잠정 변화" : "Change so far"} {amount && amount + " · "}
      {label}
    </p>
  );
}

function latestProposal(messages: OrchestrationV2ThreadProjection["messages"], runId: string) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (
      !message ||
      message.role !== "assistant" ||
      message.streaming ||
      !message.text.includes(runId)
    )
      continue;
    const blocks = monitorProposal(message.text, runId);
    if (blocks !== undefined) return blocks;
  }
  return null;
}

export function LiveMeasurements({
  progress,
  metric,
  unit,
  direction,
  thread,
  run,
  hypothesis,
  ko,
}: {
  progress: ResearchLiveProgress;
  metric: string;
  unit: string;
  direction: ResearchMetricDirection;
  thread: ScopedThreadRef | undefined;
  run: ResearchStudyRun;
  hypothesis: string | undefined;
  ko: boolean;
}) {
  const { runId, studyId } = run;
  const [conflict, warn] = useState(false);
  const [override, change] = useReadingChoice<View>(
    thread ? "live:" + JSON.stringify([scopedThreadKey(thread), studyId, runId]) : null,
    (raw) => (raw === "chart" || raw === "table" || raw === "summary" ? raw : "auto"),
  );
  const { partialBaseline: baseline, partialCondition: condition } = progress;
  const complete = baseline != null && condition != null;
  const messages = useQuietThreadProjection(
    complete && override === "auto" && thread ? thread : null,
  )?.projection.messages;
  if (baseline == null && condition == null) return null;
  const proposal =
    complete && override === "auto" && thread && messages ? latestProposal(messages, runId) : null;
  const blocks: readonly MonitorBlock[] = !complete
    ? ["summary"]
    : (proposal ?? [override === "auto" ? "chart" : override]);
  const primary = blocks[0];
  const mode = blocks.length > 1 ? "composed" : typeof primary === "string" ? primary : "plot";
  const labels = {
    auto: ko ? "자동" : "Auto",
    chart: ko ? "그래프" : "Chart",
    table: ko ? "비교표" : "Table",
    summary: ko ? "요약" : "Summary",
  };
  const rows = [
    { label: ko ? "기준선" : "Baseline", value: baseline, step: 1 },
    { label: ko ? "실험" : "Experiment", value: condition, step: 2 },
  ].flatMap(({ label, value, step }) =>
    value == null
      ? []
      : [
          {
            label,
            value,
            step,
            samples:
              step === progress.currentStep ? progress.completedSamples : progress.totalSamples,
          },
        ],
  );

  const choose = (next: View | "request") => {
    warn(false);
    if (next !== "request") {
      change(next);
      return;
    }
    if (!thread || !hypothesis) return;
    const store = useComposerDraftStore.getState();
    const target = store.getDraftIdByRef(thread) ?? thread;
    if (composerDraftHasUserContent(store.getComposerDraft(target))) {
      warn(true);
      return;
    }
    const study = { hypothesis, metric, metricUnit: unit, metricDirection: direction };
    store.setPrompt(target, liveMonitorPrompt(study, run, ko));
    revealChat(thread);
  };
  const summary = complete && comparison(baseline, condition, unit, direction, ko);
  const blockContent = (block: MonitorBlock, index: number) => {
    if (typeof block !== "string")
      return (
        complete && (
          <LivePlot
            spec={block}
            baseline={baseline}
            condition={condition}
            unit={unit}
            metric={metric}
            ko={ko}
          />
        )
      );
    if (block === "summary") {
      if (blocks.length > 1) return null;
      return (
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          {rows.map(({ label, value }) => (
            <div key={label}>
              <dt className="text-detail text-muted-foreground">{label}</dt>
              <dd>
                <strong className="text-page font-semibold">{formatValue(value, ko)}</strong> {unit}
              </dd>
            </div>
          ))}
        </dl>
      );
    }
    if (block === "table") {
      const table = (
        <table className="w-full text-right [&_td]:py-2 [&_th]:py-2 [&_th]:font-medium">
          <thead className="text-detail text-muted-foreground">
            <tr>
              <th scope="col" className="text-left">
                {ko ? "조건" : "Condition"}
              </th>
              <th scope="col">{ko ? "샘플 수" : "Samples"}</th>
              <th scope="col">
                {ko ? "평균" : "Mean"} ({unit})
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, value, samples }) => (
              <tr key={label} className="border-t border-border/60">
                <th scope="row" className="text-left">
                  {label}
                </th>
                <td>{samples}</td>
                <td className="text-reading font-semibold">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
      if (!blocks.slice(0, index).some((item) => typeof item !== "string" || item === "chart"))
        return table;
      return (
        <details className="min-w-0 border-t border-border/60 pt-3">
          <DisclosureSummary>{labels.table}</DisclosureSummary>
          {table}
        </details>
      );
    }
    const low = Math.min(0, baseline ?? 0, condition ?? 0);
    const high = Math.max(0, baseline ?? 0, condition ?? 0);
    const scale = Math.max(-low, high) || 1;
    const width = high / scale - low / scale || 1;
    const zero = (-low / scale / width) * 100;

    return (
      <figure
        aria-label={ko ? "측정값 비교 차트" : "Measured comparison chart"}
        className="grid gap-3.5"
      >
        {rows.map(({ label, value, step }) => {
          const pos = zero + (value / scale / width) * 100;
          const start = Math.min(zero, pos);
          const span = Math.abs(pos - zero);
          return (
            <div key={label} className="grid gap-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="flex items-center gap-2 font-medium">
                  <span
                    aria-hidden
                    className={
                      step === 1
                        ? "size-2 rounded-full bg-muted-foreground/75"
                        : "size-2 rounded-xs bg-experiment"
                    }
                  />
                  {label}
                </span>
                <span className="text-muted-foreground">
                  <strong className="text-page font-semibold text-foreground">
                    {formatValue(value, ko)}
                  </strong>{" "}
                  {unit}
                </span>
              </div>
              <div aria-hidden className="relative h-3">
                <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border/80" />
                <span
                  className={`absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full ${step === 1 ? "bg-muted-foreground/55" : "bg-experiment"}`}
                  style={{ left: start + "%", width: span + "%" }}
                />
                <span
                  className={
                    step === 1
                      ? "absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-muted-foreground"
                      : "absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-xs border-2 border-background bg-experiment"
                  }
                  style={{ left: pos + "%" }}
                />
                {low < 0 && (
                  <span
                    className="absolute inset-y-0 w-px bg-foreground/50"
                    style={{ left: zero + "%" }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </figure>
    );
  };
  const canRequest = !!(thread && hypothesis);
  return (
    <div
      className="grid min-w-0 gap-4 border-t border-border/70 pt-5 tabular-nums"
      data-measurement-view={mode}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="mr-auto flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h3 className="text-section font-semibold">{metricLabel(metric, ko)}</h3>
          <span className="text-detail text-muted-foreground">
            {ko ? "잠정 평균" : "Provisional mean"}
          </span>
        </div>
        {(complete || canRequest) && (
          <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
            {proposal && (
              <span className="text-meta text-muted-foreground">
                {ko ? "AI 제안" : "AI"}
                {proposal.length === 1 && typeof primary === "string" && " · " + labels[primary]}
              </span>
            )}
            <ChoiceSelect<View | "request">
              inline
              aria-label={ko ? "측정값 표시" : "Display measurements"}
              value={override}
              options={[
                ...(["auto", "chart", "table", "summary"] as const).map((value) => ({
                  value,
                  label: labels[value],
                  disabled: !complete && (value === "chart" || value === "table"),
                })),
                ...(canRequest
                  ? [
                      {
                        value: "request" as const,
                        label: ko ? "AI 맞춤 보기 요청…" : "Request a custom AI view…",
                      },
                    ]
                  : []),
              ]}
              onValueChange={choose}
            />
          </div>
        )}
      </div>
      {conflict && (
        <p role="alert" className="text-detail text-warning-foreground">
          {ko
            ? "대화에 작성 중인 내용이 있어요. 초안을 정리한 뒤 다시 요청해 주세요."
            : "Finish your existing chat draft before requesting a custom view."}
        </p>
      )}
      {summary}
      <LiveSampleConvergence progress={progress} unit={unit} ko={ko} />
      {blocks.map((block, index) => (
        <Fragment key={typeof block === "string" ? block : "plot"}>
          {blockContent(block, index)}
        </Fragment>
      ))}
    </div>
  );
}
