import {
  Dialog,
  DialogTrigger,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogPanel,
} from "~/components/ui/dialog";
import { LoadingText } from "~/components/micro/loading";
import { Button } from "~/components/ui/button";
import { createPortal } from "react-dom";
import { ReviewHandoff } from "../board/ReviewHandoff";
import type { ResearchReportDocument } from "@ntpo/contracts";
import {
  BoardResult,
  ResultSummary,
  comparablePair,
  comparableRuns,
  resultChange,
  resultMetricLabel,
  resultConditionLabel,
  resultExplanation,
} from "../board/BoardResult";
import { focusPassage } from "./ReportFind";
import type {
  ResearchReportVersion,
  ResearchStudyRun,
  StudyMaterial,
  StudyView,
} from "@ntpo/contracts";
import { type ReactNode, useContext, useState, useSyncExternalStore } from "react";
import { ResearchHost, useResearch, useResearchResource } from "../context";
import { useResearchLocale, useResearchText } from "../i18n";
import { createResource } from "../resource";
import { MetricText } from "../MetricText";
import { StudyProvenance } from "./StudyProvenance";
import { StudyRunRow } from "../study/StudyRunRow";
import { StudyRunMatrix } from "../study/StudyRunMatrix";
import { StudySecondaryMetrics } from "../study/StudySecondaryMetrics";
import { StudyExecutiveStrip, trustedPair } from "../study/StudyExecutiveStrip";
import { IndependentReviewPanel } from "../study/IndependentReviewPanel";
import { VerificationProtocolPanel } from "../study/VerificationProtocolPanel";
import { ExperimentMemoryTimeline } from "../memory/ExperimentMemoryTimeline";
import { saveExperimentMemoryToProject } from "../memory/saveExperimentMemoryToProject";
import { PinnedVisualsSection } from "./PinnedVisualsSection";
import { RunAutoCompareMatrix } from "./RunAutoCompareMatrix";
import { StudyExportBar } from "./StudyExportBar";
import { measureStats, secondaryMetricsOf } from "../study/studyStats";
import { StudyBarComparisonSvg, StudyProgressionSvg } from "../study/StudyMetricChart";
import { approvalAmount } from "../study/approvalBudget";
import { DisclosureSummary, ResearchFailureNotice } from "../ui";

type Source = StudyMaterial["sources"][number];
type Locator = Pick<ResearchReportVersion, "reportId" | "version" | "projectId" | "sha256">;
const labels = {
  supported: ["Supported under these conditions", "이 조건에서 가설을 지지함"],
  contradicted: ["Evidence against the hypothesis", "가설에 반하는 증거"],
  unassessed: ["No experiment result", "실험 결과 없음"],
  inconclusive: ["Inconclusive", "결론을 내릴 수 없음"],
  not_started: ["Experiment has not started", "실험 시작 전"],
  completed: ["Process completed", "프로세스 완료"],
  unknown: ["Execution unknown", "실행 상태 알 수 없음"],
  failed: ["Failed", "실패"],
  passed: ["Passed", "통과"],
  missing: ["Missing", "누락"],
  redacted: ["Withheld", "비공개"],
  available: ["Available", "확인 가능"],
} as const;
function useRead(locator: Locator, ref?: { source: Source; digest: string; denied: () => void }) {
  const { calls } = useResearch();
  const { reportId, projectId, version, sha256 } = locator;
  const make = () =>
    createResource(async () => {
      const result = await calls.reportRead({
        reportId,
        version,
        study: {
          schema: 1,
          projectId,
          shellDigest: sha256,
          ...(ref
            ? {
                evidence: {
                  id: ref.source.id,
                  attempt: ref.source.attempt,
                  digest: ref.source.digest,
                  reportDigest: ref.digest,
                },
              }
            : {}),
        },
      });
      if (
        !result.ok ||
        !result.value.study ||
        result.value.version.reportId !== reportId ||
        result.value.version.projectId !== projectId ||
        result.value.version.version !== version ||
        result.value.version.sha256 !== sha256
      ) {
        ref?.denied();
        return {
          ok: false as const,
          failure: { kind: "unavailable" as const, message: "Unavailable" },
        };
      }
      return { ok: true as const, value: result.value.study };
    });
  const identity = JSON.stringify([
    reportId,
    projectId,
    version,
    sha256,
    ref?.source.id,
    ref?.source.attempt,
    ref?.source.digest,
    ref?.digest,
  ]);
  const [entry, setEntry] = useState(() => ({ identity, calls, resource: make() }));
  if (entry.identity !== identity || entry.calls !== calls)
    setEntry({ identity, calls, resource: make() });
  const resource = entry.resource;
  const state = useSyncExternalStore(resource.subscribe, resource.getSnapshot);
  return {
    view: state.loading || state.failure ? null : state.value,
    failed: state.failure !== null,
  };
}
function EvidenceContent({
  locator,
  source,
  digest,
  denied,
}: {
  locator: Locator;
  source: Source;
  digest: string;
  denied: () => void;
}) {
  const ko = useResearchLocale() === "ko";
  const text = useResearchText();
  const ref = { source, digest, denied };
  const { view, failed } = useRead(locator, ref);
  return (
    <div role="status">
      {failed ? (
        ko ? (
          "증거를 열 수 없음"
        ) : (
          "Evidence unavailable"
        )
      ) : view ? (
        <>
          <p>
            <MetricText unit={view.material.comparison.baseline?.unit}>
              {view.evidenceText ?? labels[source.availability][ko ? 1 : 0]}
            </MetricText>
          </p>
          {source.id === "ev-budget" ? (
            <p>{text.studyBudgetAccounting(view.proposal.unit)}</p>
          ) : null}
          <details className="mt-2 text-sm text-muted-foreground wrap-anywhere">
            <DisclosureSummary>{ko ? "출처 정보" : "Source details"}</DisclosureSummary>
            <p>
              {source.id} · {source.attempt}
            </p>
            <p className="font-mono">SHA-256 {source.digest}</p>
            <p>
              {ko ? "보고서" : "Report"} {locator.version} · SHA-256 {digest}
            </p>
            <p>
              {ko ? "제안" : "Proposal"} · SHA-256 {view.proposal.digest}
            </p>
            <p>
              {ko ? "실행 방식" : "Recipe"} · SHA-256 {view.proposal.recipe}
            </p>
          </details>
        </>
      ) : ko ? (
        "불러오는 중"
      ) : (
        "Loading evidence"
      )}
    </div>
  );
}
function Evidence({
  locator,
  source,
  digest,
  denied,
}: {
  locator: Locator;
  source: Source;
  digest: string;
  denied: () => void;
}) {
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button
            className="max-w-full text-start wrap-anywhere"
            variant="link"
            size="sm-multiline"
          />
        }
      >
        {source.name}
      </DialogTrigger>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{source.name}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <EvidenceContent locator={locator} source={source} digest={digest} denied={denied} />
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
function accountingState(value: string, ko: boolean) {
  const names: Readonly<Record<string, readonly [string, string]>> = {
    queued: ["Reserved, awaiting start", "예약됨 · 시작 대기"],
    unknown: ["Execution unknown, funds held", "실행 미확인 · 예약 유지"],
    running: ["Recorded as running", "실행 중으로 기록됨"],
    cancel_requested: ["Cancellation requested", "취소 요청됨"],
    never_started: ["Recorded as never started", "미시작으로 기록됨"],
    completed: ["Recorded completion", "완료 기록됨"],
    stopped: ["Recorded stop", "중지 기록됨"],
  };
  return names[value]?.[ko ? 1 : 0] ?? (ko ? "상태 미확인" : "Unknown state");
}
function formatTime(time: number, ko: boolean) {
  const date = new Date(time);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", {
        dateStyle: "medium",
        timeStyle: "long",
      }).format(date)
    : ko
      ? "시각 알 수 없음"
      : "Time unknown";
}

function measurementSentence(view: StudyView, ko: boolean) {
  const pair = trustedPair(view);
  if (!pair) return null;
  const { metric, from, to, unit } = pair;
  const value = (n: number) => n + (unit === "%" ? "" : " ") + unit;
  // Stock study reports already quote both values in a single baseline → condition sentence.
  const original = view.material.interpretation;
  if (
    (original.includes(from + " →") || original.includes(value(from))) &&
    (original.includes(value(to)) || original.includes(to + " " + unit))
  )
    return null;
  const name = resultMetricLabel(metric, ko);
  const delta = unit === "%" || (from > 0 && to >= 0) ? resultChange(pair, ko) : null;
  const amount = delta?.amount ? delta.label.replace(/^[+-]/u, "") : "";
  if (!ko) {
    if (to === from) return `${name} stayed at ${value(from)}.`;
    return `${name} ${to < from ? "fell" : "rose"}${amount ? " by " + amount + "," : ""} from ${value(from)} to ${value(to)}.`;
  }
  const final = (text: string) => (text.charCodeAt(text.length - 1) - 0xac00) % 28;
  const subject = name + (/[가-힣]$/u.test(name) ? (final(name) ? "은" : "는") : " 값은");
  const ending = /[가-힣]$/u.test(unit) ? final(unit) : 0;
  if (from === to)
    return `${subject} 두 조건 모두 ${value(from)}${ending ? "이었어요" : "였어요"}.`;
  const suffix = ending && ending !== 8 ? "으로" : "로";
  return `${subject} ${value(from)}에서 ${value(to)}${suffix} ${amount && amount + " "}${to < from ? "줄었어요" : "늘었어요"}.`;
}

type Inspected = { source: Source } | { run: ResearchStudyRun };
function Comparison({
  view,
  board,
  sourceLink,
  inspect,
}: {
  view: StudyView;
  board: React.ContextType<typeof BoardResult>;
  sourceLink?: (source: Source) => ReactNode;
  inspect?: (target: Inspected) => void;
}) {
  const ko = useResearchLocale() === "ko";
  const { baseline, condition, explanation } = view.material.comparison;
  const rows = [baseline, condition];
  const pair = trustedPair(view);
  const reference = (id: string) => {
    const source = view.material.sources.find((s) => s.id === id);
    if (!source)
      return <span className="text-warning-foreground">{ko ? "출처 누락" : "Source missing"}</span>;
    return sourceLink ? sourceLink(source) : source.name;
  };
  const study = board?.state.study;
  const displayMetric = pair ? resultMetricLabel(pair.metric, ko) : undefined;
  const runs = board ? comparableRuns(view, board.state) : [];
  const lowerIsBetter =
    study && pair && study.metric === pair.metric && study.metricUnit === pair.unit
      ? study.metricDirection === "lower_is_better"
      : undefined;
  const secondaryMetrics = secondaryMetricsOf(view.material);
  const baseStats = measureStats(baseline);
  const condStats = measureStats(condition);
  const table = (
    <div className="min-w-0 overflow-x-auto border-y border-border">
      <table className="w-full table-fixed text-start text-sm leading-relaxed tabular-nums [&_td]:p-2 [&_th]:p-2 [&_tr]:align-top @md/reader:[&_td]:p-3 @md/reader:[&_th]:p-3 @max-md/reader:[&_tr]:grid @max-md/reader:[&_tr]:grid-cols-[2fr_3fr] @max-md/reader:[&_tr>*:last-child]:col-span-full @max-md/reader:[&_tr>*:last-child]:pt-0 @max-md/reader:[&_thead_th:last-child]:sr-only">
        <caption className="sr-only">{ko ? "측정값과 출처" : "Measurements and sources"}</caption>
        <thead className="bg-muted/60">
          <tr>
            {(ko ? ["조건", "측정값", "출처"] : ["Condition", "Measurement", "Source"]).map((h) => (
              <th key={h} scope="col" className="text-start">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) =>
            r ? (
              <tr key={r.condition + r.source}>
                <th scope="row" className="text-start">
                  {r.condition}
                </th>
                <td>
                  {r.metric} ·{" "}
                  <MetricText
                    unit={r.unit}
                  >{`${r.value ?? (ko ? "알 수 없음" : "Unknown")} ${r.unit}`}</MetricText>
                </td>
                <td>
                  <span
                    aria-hidden
                    className="mr-2 font-semibold text-muted-foreground @md/reader:hidden"
                  >
                    {ko ? "출처" : "Source"}
                  </span>
                  {reference(r.source)}
                </td>
              </tr>
            ) : null,
          )}
        </tbody>
      </table>
    </div>
  );
  const bars =
    pair && baseline && condition ? (
      <StudyBarComparisonSvg
        board
        metric={displayMetric ?? pair.metric}
        {...(lowerIsBetter !== undefined ? { lowerIsBetter } : {})}
        unit={pair.unit}
        ko={ko}
        onSelect={
          inspect &&
          ((index) => {
            const id = rows[index]?.source;
            const source = view.material.sources.find((s) => s.id === id);
            if (source) inspect({ source });
          })
        }
        bars={[
          {
            label: resultConditionLabel(baseline.condition, ko),
            value: pair.from,
            stdDev: baseStats.stdDev,
            sampleCount: baseStats.sampleCount,
            samples: baseStats.samples,
            accent: false,
          },
          {
            label: resultConditionLabel(condition.condition, ko),
            value: pair.to,
            stdDev: condStats.stdDev,
            sampleCount: condStats.sampleCount,
            samples: condStats.samples,
            accent: true,
          },
        ]}
      />
    ) : null;
  const current = ko ? "현재 비교" : "Current comparison";
  return (
    <section className="min-w-0">
      {pair && runs.length >= 2 && runs[0] ? (
        <>
          <StudyProgressionSvg
            runs={runs}
            activeRunId={runs[0].runId}
            board
            metric={displayMetric ?? pair.metric}
            unit={pair.unit}
            {...(lowerIsBetter !== undefined ? { lowerIsBetter } : {})}
            ko={ko}
            onSelectRun={inspect && ((run) => inspect({ run }))}
          />
          <RunAutoCompareMatrix
            runs={runs}
            secondaryMetrics={secondaryMetrics}
            lowerIsBetter={lowerIsBetter}
            metric={displayMetric ?? pair.metric}
            unit={pair.unit}
            decisionId={view.proposal.decision}
          />
          <StudyRunMatrix
            runs={runs}
            activeRunId={runs[0].runId}
            metric={displayMetric ?? pair.metric}
            unit={pair.unit}
            {...(lowerIsBetter !== undefined ? { lowerIsBetter } : {})}
            ko={ko}
            onSelectRun={inspect && ((run) => inspect({ run }))}
          />
          <details className="min-w-0 border-t border-border/60">
            <DisclosureSummary>{current}</DisclosureSummary>
            {bars}
          </details>
        </>
      ) : (
        <>
          {board && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t pt-4">
              <h4 className="text-section font-semibold">{current}</h4>
              <p className="text-sm text-muted-foreground">
                <MetricText unit={baseline?.unit}>
                  {pair
                    ? (displayMetric ?? pair.metric) + (pair.unit ? " (" + pair.unit + ")" : "")
                    : resultExplanation(explanation, ko)}
                </MetricText>
              </p>
            </div>
          )}
          {!baseline ? (
            <p role="note">{ko ? "기준 측정값 누락" : "Baseline measurement missing"}</p>
          ) : null}
          {!condition ? (
            <p role="note">{ko ? "실험 측정값 누락" : "Experiment measurement missing"}</p>
          ) : null}
          {bars && !board ? (
            <div className="my-3 rounded-xl border border-border/70 bg-card/50 p-4">{bars}</div>
          ) : (
            bars
          )}
        </>
      )}
      {secondaryMetrics.length > 0 && (
        <StudySecondaryMetrics items={secondaryMetrics} comparable={pair !== null} ko={ko} />
      )}
      {!board && (
        <div className="space-y-1 border-t py-4">
          <h4 className="text-section font-semibold">{ko ? "평가 기준" : "Evaluation criteria"}</h4>
          <p className="text-reading">
            <MetricText unit={baseline?.unit}>{view.proposal.evaluation}</MetricText>
          </p>
          {pair && explanation !== view.proposal.evaluation && (
            <p className="text-sm text-muted-foreground">
              <MetricText unit={pair.unit}>{resultExplanation(explanation, ko)}</MetricText>
            </p>
          )}
        </div>
      )}
      {board && pair ? (
        <details className="min-w-0 border-t border-border/60 pt-2">
          <DisclosureSummary>
            {ko ? "측정 원본과 출처" : "Original data and sources"}
          </DisclosureSummary>
          {table}
        </details>
      ) : baseline || condition ? (
        table
      ) : null}
    </section>
  );
}
function AssessmentReason({ view, board = false }: { view: StudyView; board?: boolean }) {
  const ko = useResearchLocale() === "ko";
  const m = view.material;
  if (!board && (view.assessment === "supported" || view.assessment === "contradicted"))
    return null;
  const named = (status: "failed" | "missing") =>
    m.checks.filter((c) => c.status === status).map((c) => c.name);
  const failed = named("failed");
  const missing = named("missing");
  const parts = [
    m.execution !== "completed"
      ? (ko ? "실행 결과: " : "Execution: ") + labels[m.execution][ko ? 1 : 0]
      : null,
    failed.length > 0 ? (ko ? "실패한 검사: " : "Failed checks: ") + failed.join(", ") : null,
    missing.length > 0 ? (ko ? "누락된 검사: " : "Missing checks: ") + missing.join(", ") : null,
    !board &&
    m.execution === "completed" &&
    failed.length + missing.length === 0 &&
    !comparablePair(view)
      ? !m.comparison.compatible
        ? resultExplanation(m.comparison.explanation, ko)
        : ko
          ? "측정값을 비교할 수 없음"
          : "Measurements are not comparable"
      : null,
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) return null;
  return (
    <p role="note" data-assessment-reason className="font-medium">
      {board
        ? parts.join(" · ")
        : (ko ? "평가하지 않은 이유: " : "Not assessed because: ") + parts.join(" · ")}
    </p>
  );
}
const generatedNext = new Set([
  "다음 결정 대기: 재현 확인, 새 조건, 마무리 중 선택",
  "예산 결정 대기: 재현 확인 또는 마무리",
  "Waiting for the next decision: replicate, new condition or wrap up",
  "Waiting for a budget decision: replicate or wrap up",
]);

function NextChoices({ locator }: { locator: Locator }) {
  const ko = useResearchLocale() === "ko";
  const state = useResearchResource(`study:${locator.projectId}`, (calls) =>
    calls.studyStateGet({ projectId: locator.projectId }),
  );
  if (state.failure)
    return <ResearchFailureNotice failure={state.failure} onRetry={() => void state.refresh()} />;
  if (state.loading) return <p role="status">{ko ? "선택지 불러오는 중" : "Loading choices"}</p>;
  const question =
    state.value?.latestReportId === locator.reportId
      ? state.value.questions.find(
          (q) => q.kind !== "plan_approval" && (q.status === "open" || q.status === "hold"),
        )
      : null;
  return question ? (
    <ol
      aria-label={ko ? "현재 다음 단계 선택지" : "Current next-step choices"}
      className="list-inside list-decimal"
    >
      {question.options.map((option) => (
        <li key={option.id}>{option.label}</li>
      ))}
    </ol>
  ) : (
    <p>
      {ko
        ? "이 보고서에 연결된 열린 결정 카드가 없어요."
        : "No open decision card is linked to this report."}
    </p>
  );
}

function focusResult(node: HTMLElement | null) {
  const conditions = node?.closest("details");
  if (conditions) conditions.open = true;
  focusPassage(node);
}

export function StudyReader({
  document,
  current,
  locator,
  hitLine,
  reviewTarget,
}: {
  current?: boolean;
  reviewTarget?: HTMLDivElement | null;
  document?: ResearchReportDocument;
  locator: Locator;
  hitLine?: number | undefined;
}) {
  const ko = useResearchLocale() === "ko";
  const [denied, setDenied] = useState(false);
  const [inspected, inspect] = useState<Inspected | null>(null);
  const { view, failed } = useRead(locator);
  const context = useContext(BoardResult);
  const environmentId = useContext(ResearchHost);
  const board = current && context?.state.latestReportId === locator.reportId ? context : null;
  if (!view || denied)
    return failed || denied ? (
      <p role="status">{ko ? "이 버전을 볼 수 없어요." : "This revision is unavailable."}</p>
    ) : (
      <LoadingText>{ko ? "보고서 불러오는 중" : "Loading study"}</LoadingText>
    );
  const m = view.material,
    p = view.proposal,
    lang = ko ? 1 : 0;
  // Keep source line numbers stable when the board leads with limits and next steps.
  const passages = [m.interpretation, m.changes, m.limitation, m.next] as const;
  const hit = (index: number) => (hitLine === index + 2 ? { ref: focusResult, tabIndex: -1 } : {});
  const limits = (
    <p {...hit(2)} className="text-reading">
      <span className="me-2 font-medium text-warning-foreground">
        {ko ? "한계" : "Limitations"}
      </span>
      <span>
        <MetricText unit={m.comparison.baseline?.unit}>{m.limitation}</MetricText>
      </span>
    </p>
  );
  const next = (
    <div {...hit(3)}>
      {generatedNext.has(m.next) ? (
        <NextChoices locator={locator} />
      ) : (
        <MetricText unit={m.comparison.baseline?.unit}>{m.next}</MetricText>
      )}
    </div>
  );
  const interpretation = m.interpretation.trim();
  const changes = m.changes.trim();
  const showChanges = !board || Boolean(interpretation && changes && changes !== interpretation);
  const focusChanges = !interpretation || (changes === interpretation && hitLine === 3);
  const { baseline, condition } = m.comparison;
  const summaryValues =
    board &&
    showChanges &&
    baseline &&
    condition &&
    comparablePair(view) &&
    (view.assessment === "supported" || view.assessment === "contradicted") &&
    !/[\d?!…]/u.test(interpretation)
      ? [baseline, condition]
          .map(
            (row) =>
              resultConditionLabel(row.condition, ko) +
              " " +
              row.value +
              (row.unit === "%" ? "" : " ") +
              row.unit,
          )
          .join(" → ")
      : null;
  const findings = (index: 0 | 2 | 3) => {
    const body = passages[index];
    return (
      <span {...hit(index)}>
        <MetricText unit={m.comparison.baseline?.unit}>{body}</MetricText>
        {/[.!?。！？…]$/u.test(body.trim()) ? "" : "."}
      </span>
    );
  };
  const reading = (interpretation || changes) && (
    <p {...hit(focusChanges ? 1 : 0)} className="text-reading">
      <span className="me-2 font-medium text-muted-foreground">
        {interpretation ? (ko ? "AI 해석" : "AI reading") : ko ? "달라진 점" : "What changed"}
      </span>
      <span>
        <MetricText unit={baseline?.unit}>
          {summaryValues ? interpretation.replace(/\.$/u, "") : interpretation || changes}
        </MetricText>
      </span>
      {summaryValues && (
        <span className="tabular-nums">
          {" "}
          (<MetricText unit={baseline?.unit}>{summaryValues}</MetricText>).
        </span>
      )}
    </p>
  );
  const measured = !board && measurementSentence(view, ko);
  const rows = [m.comparison.baseline, m.comparison.condition].filter((row) => row !== null);
  const sourceLink = (source: Source) => (
    <span key={source.id} className="inline-flex max-w-full flex-wrap items-center gap-1">
      <Evidence
        locator={locator}
        source={source}
        digest={view.digest}
        denied={() => setDenied(true)}
      />
      {source.availability !== "available" && (
        <span className="text-detail text-warning-foreground">
          {labels[source.availability][lang]}
        </span>
      )}
    </span>
  );
  const otherSources = m.sources.filter((s) => !rows.some((r) => r.source === s.id));
  const secondaryMetrics = secondaryMetricsOf(m);
  const runsForExport = board ? comparableRuns(view, board.state) : [];
  const lowerIsBetterForExport =
    board?.state.study?.metric === m.comparison.baseline?.metric &&
    board?.state.study?.metricUnit === m.comparison.baseline?.unit
      ? board?.state.study?.metricDirection === "lower_is_better"
      : undefined;
  const exportBar = (
    <StudyExportBar
      view={view}
      runs={runsForExport}
      secondaryMetrics={secondaryMetrics}
      lowerIsBetter={lowerIsBetterForExport}
      markdown={document?.markdown}
      projectKey={locator.projectId}
      ko={ko}
    />
  );
  return (
    <article
      lang={ko ? "ko" : "en"}
      className={
        "@container/reader mx-auto w-full min-w-0 space-y-5 text-base leading-7 text-foreground [overflow-wrap:anywhere] [:lang(ko)]:break-keep " +
        (board ? "max-w-2xl" : "max-w-prose border-t pt-5")
      }
      aria-label={ko ? "연구 보고서" : "Study report"}
    >
      {board?.target &&
        createPortal(
          <ResultSummary
            view={view}
            state={board.state}
            ko={ko}
            onNextRound={board.onNextRound}
            suggestion={next}
            reason={<AssessmentReason view={view} board />}
            reading={reading}
            limits={limits}
            actions={exportBar}
          >
            <Comparison view={view} board={board} sourceLink={sourceLink} inspect={inspect} />
          </ResultSummary>,
          board.target,
        )}
      {board?.target &&
        document &&
        reviewTarget &&
        createPortal(<ReviewHandoff summary document={document} />, reviewTarget)}
      {(!board?.target || hitLine === 1) && (
        <header className="space-y-3">
          {current && document && !board && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ReviewHandoff document={document} />
              {exportBar}
            </div>
          )}
          {(!current || !document) && !board && exportBar}
          {m.synthetic && !board ? (
            <p className="text-reading font-semibold text-warning-foreground">
              {ko ? "데모 · 합성 연구 데이터" : "DEMO · Synthetic study data"}
            </p>
          ) : null}
          <h3
            ref={hitLine === 1 ? focusPassage : undefined}
            tabIndex={hitLine === 1 ? -1 : undefined}
            className="text-xl leading-snug font-semibold tracking-tight"
          >
            {m.question}
          </h3>
          {!board?.target && (
            <div className="flex flex-wrap items-center gap-2">
              <p
                role="status"
                data-assessment={view.assessment}
                className={
                  "w-fit rounded-md bg-muted px-2.5 py-1 font-medium text-muted-foreground data-[assessment=supported]:bg-success/10 data-[assessment=supported]:text-success-foreground data-[assessment=inconclusive]:bg-warning/10 data-[assessment=inconclusive]:text-warning-foreground data-[assessment=contradicted]:text-destructive-foreground"
                }
              >
                {labels[view.assessment][lang]}
              </p>
              <p className="text-detail text-muted-foreground">
                {labels[m.execution][lang]} ·{" "}
                {m.checks.length > 0
                  ? (ko ? "검사 " : "Checks ") +
                    m.checks.filter((c) => c.status === "passed").length +
                    "/" +
                    m.checks.length
                  : ko
                    ? "확인 기록 없음"
                    : "No checks recorded"}
              </p>
              <AssessmentReason view={view} />
            </div>
          )}
        </header>
      )}
      {!board && (
        <StudyExecutiveStrip
          view={view}
          secondaryMetrics={secondaryMetrics}
          lowerIsBetter={lowerIsBetterForExport}
          ko={ko}
        />
      )}
      {board ? (
        <>
          {!board.target && (
            <>
              <Comparison view={view} board={board} sourceLink={sourceLink} inspect={inspect} />
              {limits}
              {next}
            </>
          )}
          {!board.target && reading}
        </>
      ) : (
        <section aria-label={ko ? "연구 결과" : "Study findings"} className="space-y-2">
          <p>
            {findings(0)}{" "}
            {measured && (
              <>
                <strong className="font-semibold tabular-nums">
                  <MetricText unit={m.comparison.baseline?.unit}>{measured}</MetricText>
                </strong>{" "}
              </>
            )}
            {findings(2)}
            {!generatedNext.has(m.next) && <> {findings(3)}</>}
          </p>
          {generatedNext.has(m.next) && (
            <div className="text-reading">
              <h4 className="font-semibold">
                {ko ? "현재 다음 단계 선택지" : "Current next-step choices"}
              </h4>
              {next}
            </div>
          )}
        </section>
      )}
      {m.replication === "requested" && (
        <p role="note" className="text-reading text-warning-foreground">
          {ko
            ? "연결된 제안에서 재현 실험을 요청했어요. 결과는 평가되지 않았어요."
            : "Replication was requested for the linked proposal. Its outcome has not been assessed."}
        </p>
      )}
      {!board && (
        <>
          <Comparison view={view} board={null} sourceLink={sourceLink} inspect={inspect} />
          <VerificationProtocolPanel view={view} ko={ko} />
          <IndependentReviewPanel reportId={locator.reportId} version={locator.version} ko={ko} />
        </>
      )}
      {board && (
        <details className="border-t text-reading">
          <DisclosureSummary>{ko ? "평가 기준" : "Evaluation criteria"}</DisclosureSummary>
          <p className="pb-2">
            <MetricText unit={m.comparison.baseline?.unit}>{p.evaluation}</MetricText>
          </p>
        </details>
      )}
      {otherSources.length > 0 && (
        <section className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h4 className="text-sm font-medium">{ko ? "출처" : "Sources"}</h4>
          {otherSources.map(sourceLink)}
        </section>
      )}
      {p.accounting !== null && (
        <p className="text-reading">
          {ko ? "예산 상태" : "Budget status"} · {accountingState(p.accounting, ko)}
        </p>
      )}
      <PinnedVisualsSection projectKey={locator.projectId} />
      <ExperimentMemoryTimeline
        inReport
        projectKey={locator.projectId}
        onUseInChat={context?.onNextRound}
        onSyncRepo={
          environmentId
            ? (entries) =>
                saveExperimentMemoryToProject(
                  { environmentId, projectId: locator.projectId },
                  entries,
                )
            : undefined
        }
      />
      {m.execution === "not_started" && (
        <p className="text-reading text-warning-foreground">
          {ko
            ? "아직 실행되지 않음 · 승인 후 대상 장비에서 백그라운드로 실행돼요."
            : "Not yet executed. Approved runs execute in the background on the selected target."}
        </p>
      )}
      <details className="border-t text-reading">
        <DisclosureSummary>{ko ? "실행 조건" : "Execution conditions"}</DisclosureSummary>
        <dl className="grid gap-3 [&>div]:grid [&>div]:grid-cols-[5rem_minmax(0,1fr)] [&>div]:gap-x-3 [&_dt]:text-muted-foreground @md/reader:[&>div]:grid-cols-[7rem_minmax(0,1fr)]">
          {showChanges && (
            <div {...hit(1)}>
              <dt>{ko ? "달라진 점" : "What changed"}</dt>
              <dd>
                <MetricText unit={m.comparison.baseline?.unit}>{m.changes}</MetricText>
              </dd>
            </div>
          )}
          <div>
            <dt>{ko ? "장비" : "Machine"}</dt>
            <dd>{p.target}</dd>
          </div>
          <div>
            <dt>{ko ? "용도" : "Purpose"}</dt>
            <dd>
              {p.purpose === "replication"
                ? ko
                  ? "명시적으로 요청한 재현 실험"
                  : "Explicitly requested replication"
                : ko
                  ? "새 조건 탐색"
                  : "Explore a new condition"}
            </dd>
          </div>
          <div>
            <dt>{ko ? "예산 한도" : "Budget limit"}</dt>
            <dd>{approvalAmount(p.ceiling, p.unit, ko)}</dd>
          </div>
          {m.execution !== "completed" && (
            <div>
              <dt>{ko ? "만료 시각" : "Expires"}</dt>
              <dd>{formatTime(p.expires, ko)}</dd>
            </div>
          )}
          {p.policy === "throughput-fairness" && (
            <div>
              <dt>{ko ? "실행 정책" : "Policy"}</dt>
              <dd>
                {ko
                  ? "이 프로젝트 안의 실행 간 공정성만 평가해요."
                  : "Recorded policy balances runs within this project."}
              </dd>
            </div>
          )}
          {p.previous &&
            (p.previous.evaluation !== p.evaluation ||
              p.previous.directionDigest !== p.directionDigest ||
              p.previous.direction !== p.direction ||
              p.previous.evaluationRevision !== p.evaluationRevision) && (
              <div>
                <dt>{ko ? "기존 평가 기준" : "Prior criteria"}</dt>
                <dd>{p.previous.evaluation}</dd>
              </div>
            )}
          {rows.length > 0 &&
            (
              [
                ["evaluator", ko ? "평가 도구" : "Evaluator"],
                ["inputVersion", ko ? "입력" : "Inputs"],
                ["codeVersion", ko ? "코드" : "Code"],
              ] as const
            ).map(([field, label]) => (
              <div key={field}>
                <dt>{label}</dt>
                <dd>
                  {rows[0] && rows[0][field] === rows[1]?.[field] ? (
                    <StudyProvenance value={rows[0][field]} />
                  ) : (
                    rows.map((r) => (
                      <p key={r.condition + r.source}>
                        {resultConditionLabel(r.condition, ko)} ·{" "}
                        <StudyProvenance value={r[field]} />
                      </p>
                    ))
                  )}
                </dd>
              </div>
            ))}
          {m.checks.map((c) => (
            <div key={c.name + c.evaluator}>
              <dt>{c.name}</dt>
              <dd>
                {labels[c.status][lang]} · <StudyProvenance value={c.evaluator} />
                {!c.source && (ko ? " · 출처 없음" : " · No source")}
              </dd>
            </div>
          ))}
        </dl>
      </details>
      <Dialog open={inspected !== null} onOpenChange={(open) => !open && inspect(null)}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              {inspected && "run" in inspected
                ? inspected.run.conditionLabel
                : (inspected?.source.name ?? "")}
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            {inspected && "run" in inspected ? (
              <StudyRunRow run={inspected.run} unit={view.proposal.unit} onCancel={null} />
            ) : inspected ? (
              <EvidenceContent
                locator={locator}
                source={inspected.source}
                digest={view.digest}
                denied={() => setDenied(true)}
              />
            ) : null}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </article>
  );
}
