import type { ResearchStudyRun, StudyView } from "@ntpo/contracts";
import { useId, useState } from "react";
import { ChevronDownIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import {
  changedCriteria,
  displayBucketOf,
  summarizeVerificationReport,
  verifyCriteriaDrift,
  verifyStudyRunsCoverage,
  type VerificationCategory,
  type VerificationCheckItem,
  type VerificationCitation,
  type VerificationCriteriaChange,
  type VerificationDisplayBucket,
  type VerificationStatus,
} from "../../../../../packages/research-workbench-core/src/verificationProtocol.ts";
import { DisclosureSummary } from "../ui";
import { meanLabel, meanMismatches, reaggregateMean, shownValue } from "./meanReaggregation";
import type { MeanSide } from "./meanReaggregation";
import { formatNum } from "./studyStats";

type Material = StudyView["material"];
type Source = Material["sources"][number];
type StudyEvidence = {
  readonly runs?: ReadonlyArray<ResearchStudyRun> | undefined;
  readonly lowerIsBetter?: boolean | undefined;
};
type Inspectors = {
  readonly onInspectSource?: ((source: Source) => void) | undefined;
  readonly onInspectRun?: ((run: ResearchStudyRun) => void) | undefined;
};
type Copy = readonly [en: string, ko: string];

const bucketLabel: Record<VerificationDisplayBucket, Copy> = {
  matched: ["Matched", "기록과 일치"],
  contradicted: ["Contradicted", "모순"],
  needs_review: ["Needs review", "확인 필요"],
  not_checked: ["Not checked", "검사 못 함"],
};
const categoryLabel: Record<VerificationCategory, Copy> = {
  design: ["Design", "설계"],
  implementation: ["Execution", "실행"],
  fairness: ["Fairness", "공정성"],
  integrity: ["Data integrity", "데이터 무결성"],
  conclusion: ["Conclusion", "결론"],
};
const bucketTone: Record<VerificationDisplayBucket, string> = {
  matched: "text-success-foreground",
  contradicted: "text-destructive-foreground",
  needs_review: "text-warning-foreground",
  not_checked: "text-muted-foreground",
};
const recordedStatus = { passed: "PASS", failed: "FAIL", missing: "NO_COVERAGE" } as const;
const criteriaLabel: Record<VerificationCriteriaChange, Copy> = {
  evaluation: ["criteria text", "평가 문구"],
  direction: ["research direction", "연구 방향"],
  revision: ["criteria revision", "기준 버전"],
  context: ["research context", "연구 맥락"],
};

function checkItem(
  checkId: string,
  category: VerificationCategory,
  status: VerificationStatus,
  summary: string,
  citations: readonly VerificationCitation[] = [],
): VerificationCheckItem {
  return {
    checkId,
    category,
    status,
    displayBucket: displayBucketOf(status),
    summary,
    checkVersion: "v1",
    assumptions: [],
    citations,
  };
}

function cite({ sources }: Material, id: string | null | undefined): VerificationCitation[] {
  if (!id) return [];
  const source = sources.find((candidate) => candidate.id === id);
  return [
    { label: source?.name ?? id, locator: id, resolved: source?.availability === "available" },
  ];
}

function reaggregation(side: MeanSide, material: Material, ko: boolean): VerificationCheckItem {
  const lang = ko ? 1 : 0;
  const row = material.comparison[side];
  const name = meanLabel[side][lang];
  const citations = cite(material, row?.source);
  const item = reaggregateMean(side, row);
  if (!item) {
    const recorded = row?.samples?.length ?? 0;
    const reason: Copy =
      row?.value == null
        ? ["no measurement recorded", "기록된 측정값 없음"]
        : recorded === 0
          ? ["no raw samples to recompute from", "재계산할 원본 표본 없음"]
          : [
              `only ${recorded} of ${row.sampleCount} samples recorded`,
              `표본 ${row.sampleCount}개 중 ${recorded}개만 기록됨`,
            ];
    return checkItem(
      `${side}_reaggregation`,
      "integrity",
      "NO_COVERAGE",
      `${name}: ${reason[lang]}`,
      citations,
    );
  }
  const outcome: Copy =
    item.status === "PASS"
      ? ["recomputed value matches the report", "재계산 결과가 보고값과 일치"]
      : item.status === "FAIL"
        ? ["recomputed value differs from the report", "재계산 결과가 보고값과 다름"]
        : ["could not be recomputed", "재계산하지 못함"];
  return { ...item, summary: `${name}: ${outcome[lang]}`, citations };
}

function sourceCheck(material: Material, ko: boolean) {
  const { comparison, checks, sources } = material;
  const available = new Set(
    sources.filter((source) => source.availability === "available").map((source) => source.id),
  );
  const cited = new Set([
    ...sources.map((source) => source.id),
    ...[comparison.baseline, comparison.condition, ...checks].flatMap((row) => row?.source ?? []),
  ]);
  const unavailable = [...cited].filter((id) => !available.has(id));
  const missing = unavailable.length;
  const summary =
    cited.size === 0
      ? ko
        ? "출처: 기록된 출처 없음"
        : "Sources: none recorded"
      : missing > 0
        ? ko
          ? `출처: ${cited.size}개 중 ${missing}개를 열 수 없음`
          : `Sources: ${missing} of ${cited.size} unavailable`
        : ko
          ? `출처: ${cited.size}개 모두 확인 가능`
          : `Sources: all ${cited.size} available`;
  return checkItem(
    "source_digests",
    "integrity",
    cited.size > 0 && missing === 0 ? "PASS" : "NO_COVERAGE",
    summary,
    unavailable.flatMap((id) => cite(material, id)),
  );
}

function criteriaOf(criteria: NonNullable<StudyView["proposal"]["previous"]>) {
  return { ...criteria, direction: String(criteria.direction) };
}

/** Which criteria changed since the previous report version, or null without one. */
function criteriaChanges({ proposal }: StudyView) {
  return proposal?.previous
    ? changedCriteria(criteriaOf(proposal), criteriaOf(proposal.previous))
    : null;
}

function criteriaCheck(view: StudyView, ko: boolean): VerificationCheckItem[] {
  const changes = criteriaChanges(view);
  if (!changes) return [];
  const { proposal } = view;
  const item = verifyCriteriaDrift({
    checkId: "prior_criteria_drift",
    current: criteriaOf(proposal),
    previous: proposal.previous && criteriaOf(proposal.previous),
  });
  const names = changes.map((change) => criteriaLabel[change][ko ? 1 : 0]).join(", ");
  const summary = names
    ? ko
      ? `이전 버전 대비 바뀐 항목: ${names}`
      : `Changed since the previous version: ${names}`
    : ko
      ? "평가 기준: 이전 버전과 같음"
      : "Evaluation criteria: same as the previous version";
  return [{ ...item, summary }];
}

/** Completed runs with both values, counting a run listed twice once. */
function comparableRunsOf(runs: ReadonlyArray<ResearchStudyRun> | undefined) {
  const seen = new Set<string>();
  return (runs ?? []).filter((run) => {
    if (
      run.status !== "completed" ||
      !Number.isFinite(run.baselineValue) ||
      !Number.isFinite(run.conditionValue) ||
      seen.has(run.runId)
    )
      return false;
    seen.add(run.runId);
    return true;
  });
}

function runsCheck(
  view: StudyView,
  ko: boolean,
  { runs, lowerIsBetter }: StudyEvidence,
): VerificationCheckItem[] {
  const comparable = comparableRunsOf(runs);
  if (comparable.length < 2 || lowerIsBetter === undefined) return [];
  const item = verifyStudyRunsCoverage({
    checkId: "study_runs_coverage",
    runs: comparable,
    assessment: view.assessment,
    direction: lowerIsBetter ? "lower_is_better" : "higher_is_better",
  });
  // Without a verdict there is nothing for the runs to agree with.
  if (item.status === "NOT_APPLICABLE") return [];
  const total = comparable.length;
  const outcome: Copy =
    item.status === "WARN"
      ? [
          `${item.computed} of ${total} moved against the verdict`,
          `${total}개 중 ${item.computed}개가 결론과 반대 방향`,
        ]
      : item.status === "PASS"
        ? [`none of ${total} moved against the verdict`, `${total}개 중 결론과 반대인 실행 없음`]
        : [
            `none of ${total} changed, so they cannot back the verdict`,
            `${total}개 모두 변화가 없어 결론과 비교하지 못함`,
          ];
  const summary = (ko ? "같은 연구의 실행: " : "Runs in this study: ") + outcome[ko ? 1 : 0];
  return [{ ...item, summary }];
}

function buildStudyVerificationReport(view: StudyView, ko: boolean, options: StudyEvidence = {}) {
  const { material } = view;
  return summarizeVerificationReport(material.question.slice(0, 64), [
    ...material.checks.map((check, index) =>
      checkItem(
        `recorded_${index}`,
        "implementation",
        recordedStatus[check.status],
        check.name,
        cite(material, check.source),
      ),
    ),
    reaggregation("baseline", material, ko),
    reaggregation("condition", material, ko),
    sourceCheck(material, ko),
    ...criteriaCheck(view, ko),
    ...runsCheck(view, ko, options),
  ]);
}

type Report = ReturnType<typeof buildStudyVerificationReport>;

const warningOf = (report: Report, checkId: string) =>
  report.items.find((item) => item.checkId === checkId && item.status === "WARN");

const citedSources = (view: StudyView, items: readonly VerificationCheckItem[]) => {
  const ids = new Set(items.flatMap((item) => item.citations.map((citation) => citation.locator)));
  return view.material.sources.filter((source) => ids.has(source.id));
};

const citedRuns = (
  runs: ReadonlyArray<ResearchStudyRun> | undefined,
  item: VerificationCheckItem | undefined,
) => {
  const ids = new Set(item?.citations.map((citation) => citation.locator));
  return comparableRunsOf(runs).filter((run) => ids.has(run.runId));
};

function SourceButton({
  source,
  ko,
  variant,
  onInspect,
}: {
  readonly source: Source;
  readonly ko: boolean;
  readonly variant: "link" | "outline";
  readonly onInspect: (source: Source) => void;
}) {
  return (
    <Button
      type="button"
      variant={variant}
      size="compact"
      className="max-w-full"
      onClick={() => onInspect(source)}
    >
      <span className="min-w-0 truncate">
        {source.availability === "available"
          ? ko
            ? "근거 보기: "
            : "Inspect: "
          : ko
            ? "출처 정보: "
            : "Source details: "}
        {source.name}
      </span>
    </Button>
  );
}

function RunButton({
  run,
  variant,
  onInspect,
}: {
  readonly run: ResearchStudyRun;
  readonly variant: "link" | "outline";
  readonly onInspect: (run: ResearchStudyRun) => void;
}) {
  return (
    <Button
      type="button"
      variant={variant}
      size="sm-multiline"
      className="max-w-full text-start wrap-anywhere"
      onClick={() => onInspect(run)}
    >
      <RunText run={run} />
    </Button>
  );
}

/** Adds digits until two different values stop looking the same, as 100 and 100.001 would. */
function distinctValues(from: number, to: number): readonly [string, string] {
  let texts = [formatNum(from), formatNum(to)] as const;
  if (from === to) return texts;
  for (let digits = 6; texts[0] === texts[1] && digits <= 17; digits++)
    texts = [String(Number(from.toPrecision(digits))), String(Number(to.toPrecision(digits)))];
  return texts;
}

function RunText({ run }: { readonly run: ResearchStudyRun }) {
  const { baselineValue, conditionValue, conditionLabel, unit } = run;
  const values =
    baselineValue === null || conditionValue === null
      ? null
      : distinctValues(baselineValue, conditionValue);
  return (
    <span className="flex min-w-0 flex-wrap gap-x-1.5 text-detail">
      <span className="min-w-0">{conditionLabel}</span>
      {values && (
        <span className="tabular-nums">
          {values[0]} → {values[1]}
          {unit && (unit === "%" ? "%" : ` ${unit}`)}
        </span>
      )}
    </span>
  );
}

const onlyContextChanged = (drift: VerificationCheckItem) =>
  drift.reasonCode === "research_context_changed";

const driftText = (drift: VerificationCheckItem, ko: boolean) =>
  onlyContextChanged(drift)
    ? ko
      ? "이전 버전과 연구 맥락이 달라요"
      : "Research context differs from the previous version"
    : ko
      ? "이전 버전과 기준이 달라요"
      : "Criteria differ from the previous version";

const conflictText = (count: VerificationCheckItem["computed"], ko: boolean) =>
  ko
    ? `결론과 어긋난 실행 ${count}개`
    : `${count} ${count === 1 ? "run disagrees" : "runs disagree"} with the verdict`;

function AttentionCallout({
  report,
  view,
  runs,
  ko,
  onInspectSource,
  onInspectRun,
}: Inspectors & {
  readonly report: Report;
  readonly view: StudyView;
  readonly runs?: ReadonlyArray<ResearchStudyRun> | undefined;
  readonly ko: boolean;
}) {
  const { contradictedCount, needsReviewCount, items } = report;
  const attention = items.filter(
    (item) => item.displayBucket === "contradicted" || item.displayBucket === "needs_review",
  );
  if (attention.length === 0) return null;
  const headline = [
    contradictedCount > 0 &&
      (ko ? `모순 ${contradictedCount}건` : `${contradictedCount} contradicted`),
    needsReviewCount > 0 &&
      (ko
        ? `확인 필요 ${needsReviewCount}건`
        : `${needsReviewCount} ${needsReviewCount === 1 ? "needs" : "need"} review`),
  ]
    .filter(Boolean)
    .join(" · ");
  const failedChecks = view.material.checks.filter((check) => check.status === "failed");
  const mismatches = meanMismatches(view.material.comparison, ko);
  const drift = warningOf(report, "prior_criteria_drift");
  const textChanged = criteriaChanges(view)?.includes("evaluation");
  const conflict = warningOf(report, "study_runs_coverage");
  const conflictingRuns = citedRuns(runs, conflict);
  const hiddenRuns = Number(conflict?.computed ?? 0) - conflictingRuns.length;
  const sources = citedSources(view, attention).filter(
    (source) => source.availability === "available",
  );
  return (
    <div
      role="group"
      aria-label={ko ? "먼저 확인할 항목" : "Check these first"}
      data-study="verification-attention"
      className={`min-w-0 space-y-3 rounded-md p-3 ${contradictedCount > 0 ? "bg-destructive/8" : "bg-warning-surface"}`}
    >
      <p
        className={`text-reading font-semibold tabular-nums ${bucketTone[contradictedCount > 0 ? "contradicted" : "needs_review"]}`}
      >
        {headline}
      </p>
      {failedChecks.length > 0 && (
        <p className="text-detail font-medium">
          {ko ? "통과하지 못한 검사: " : "Checks that failed: "}
          {failedChecks.map((check) => check.name).join(", ")}
        </p>
      )}
      {mismatches.map((text) => (
        <p key={text} className="text-detail tabular-nums">
          {text}
        </p>
      ))}
      {drift && (
        <div className="space-y-1">
          <p className="text-detail font-medium">{driftText(drift, ko)}</p>
          {textChanged ? (
            <dl
              data-criteria-diff
              className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-detail"
            >
              <dt className="text-muted-foreground">{ko ? "기존 기준" : "Prior criteria"}</dt>
              <dd className="text-muted-foreground">{drift.expected}</dd>
              <dt className="text-muted-foreground">{ko ? "현재 기준" : "Current criteria"}</dt>
              <dd className="font-medium">{drift.computed}</dd>
            </dl>
          ) : (
            <p className="text-detail text-muted-foreground">
              {onlyContextChanged(drift)
                ? ko
                  ? "평가 문구, 연구 방향, 기준 버전은 그대로예요."
                  : "The criteria text, research direction and revision are unchanged."
                : ko
                  ? "평가 문구는 같지만 연구 방향이나 기준 버전이 바뀌었어요."
                  : "The text is the same, but the research direction or criteria revision changed."}
            </p>
          )}
        </div>
      )}
      {conflict && (
        <div className="space-y-1">
          <p className="text-detail font-medium">{conflictText(conflict.computed, ko)}</p>
          <ul className="flex min-w-0 flex-wrap items-center gap-2 text-detail">
            {conflictingRuns.map((run) => (
              <li key={run.runId} className="flex max-w-full min-w-0 gap-1.5">
                {onInspectRun ? (
                  <RunButton run={run} variant="outline" onInspect={onInspectRun} />
                ) : (
                  <RunText run={run} />
                )}
              </li>
            ))}
            {hiddenRuns > 0 && (
              <li className="text-meta text-muted-foreground">
                {ko ? `외 ${hiddenRuns}개` : `${hiddenRuns} more`}
              </li>
            )}
          </ul>
        </div>
      )}
      {onInspectSource && sources.length > 0 && (
        <div className="flex min-w-0 flex-wrap gap-2">
          {sources.map((source) => (
            <SourceButton
              key={source.id}
              source={source}
              ko={ko}
              variant="outline"
              onInspect={onInspectSource}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** One line for the board that opens the full panel: outcome, coverage, what to look at first. */
export function VerificationProtocolBadge(
  props: StudyEvidence & Inspectors & { readonly view: StudyView; readonly ko: boolean },
) {
  const { view, runs, lowerIsBetter, ko } = props;
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const report = buildStudyVerificationReport(view, ko, { runs, lowerIsBetter });
  const { overallBucket } = report;
  const count = {
    matched: "",
    contradicted: ` ${report.contradictedCount}`,
    needs_review: ` ${report.needsReviewCount}`,
    not_checked: ` ${report.noCoverageCount}`,
  }[overallBucket];
  const drift = warningOf(report, "prior_criteria_drift");
  const conflict = warningOf(report, "study_runs_coverage");
  return (
    <div
      role="group"
      aria-label={ko ? "검증 요약" : "Verification summary"}
      data-study="verification-badge"
      data-verification={overallBucket}
      className="min-w-0 space-y-3"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-detail tabular-nums">
        <span className="text-muted-foreground">{ko ? "기록 검증" : "Verification"}</span>
        <span className={`font-medium ${bucketTone[overallBucket]}`}>
          {bucketLabel[overallBucket][ko ? 1 : 0]}
          {count}
        </span>
        <span className="text-muted-foreground">
          {report.checkedCount}/{report.totalCount} {ko ? "확인됨" : "checked"}
        </span>
        {!open && drift && <span className="text-warning-foreground">{driftText(drift, ko)}</span>}
        {!open && conflict && (
          <span className="text-warning-foreground">{conflictText(conflict.computed, ko)}</span>
        )}
        <Button
          type="button"
          variant="ghost-muted"
          size="compact"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => setOpen(!open)}
        >
          {ko ? "검증 세부 정보" : "Verification details"}
          <ChevronDownIcon aria-hidden className={open ? "rotate-180" : undefined} />
        </Button>
      </div>
      {open && (
        <div id={panelId}>
          <VerificationProtocolPanel {...props} />
        </div>
      )}
    </div>
  );
}

export function VerificationProtocolPanel({
  view,
  ko,
  runs,
  lowerIsBetter,
  onInspectSource,
  onInspectRun,
}: StudyEvidence & Inspectors & { readonly view: StudyView; readonly ko: boolean }) {
  const titleId = useId();
  const lang = ko ? 1 : 0;
  const report = buildStudyVerificationReport(view, ko, { runs, lowerIsBetter });
  const counts = [
    ["matched", report.matchedCount],
    ["contradicted", report.contradictedCount],
    ["needs_review", report.needsReviewCount],
    ["not_checked", report.noCoverageCount],
  ] as const;
  // Matches turn green only when every check ran and agreed.
  const countTone = (bucket: VerificationDisplayBucket, count: number) => {
    if (count === 0) return "text-muted-foreground";
    if (bucket === "not_checked") return "text-foreground";
    return bucket === "matched" && report.overallBucket !== "matched"
      ? "text-foreground"
      : bucketTone[bucket];
  };

  return (
    <section
      data-study="verification-protocol"
      aria-labelledby={titleId}
      className="min-w-0 space-y-3 border-t pt-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 id={titleId} className="text-section font-semibold">
          {ko ? "검증 프로토콜" : "Verification protocol"}
        </h4>
        <p className="text-meta tabular-nums text-muted-foreground">
          {report.checkedCount}/{report.totalCount} {ko ? "확인됨" : "checked"}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 @md/reader:grid-cols-4">
        {counts.map(([bucket, count]) => (
          <div key={bucket} data-bucket={bucket} className="min-w-0">
            <dt className="text-meta text-muted-foreground">{bucketLabel[bucket][lang]}</dt>
            <dd className={`text-section font-semibold tabular-nums ${countTone(bucket, count)}`}>
              {count}
            </dd>
          </div>
        ))}
      </dl>
      {report.noCoverageCount > 0 && (
        <p className="text-detail text-muted-foreground">
          {ko
            ? "검사하지 못한 항목은 통과로 세지 않아요."
            : "Items that were not checked do not count as passed."}
        </p>
      )}
      <AttentionCallout
        report={report}
        view={view}
        runs={runs}
        ko={ko}
        onInspectSource={onInspectSource}
        onInspectRun={onInspectRun}
      />
      <details className="min-w-0 border-t border-border/60">
        <DisclosureSummary>{ko ? "검사 항목 보기" : "Show each check"}</DisclosureSummary>
        <ul className="divide-y divide-border/60">
          {report.items.map((item) => (
            <li key={item.checkId} data-check={item.checkId} className="space-y-0.5 py-2">
              <p className="text-detail">
                <span className={`me-2 font-medium ${bucketTone[item.displayBucket]}`}>
                  {bucketLabel[item.displayBucket][lang]}
                </span>
                <span>{item.summary}</span>
              </p>
              <div className="-ms-2 flex min-w-0 flex-wrap items-center text-meta tabular-nums text-muted-foreground">
                <span className="px-2">
                  {categoryLabel[item.category][lang]}
                  {item.category === "integrity" &&
                    item.computed != null &&
                    item.expected != null && (
                      <>
                        {ko ? " · 재계산 " : " · Recomputed "}
                        {shownValue(item.computed)}
                        {ko ? " · 보고값 " : " · Reported "}
                        {shownValue(item.expected)}
                      </>
                    )}
                </span>
                {onInspectSource &&
                  citedSources(view, [item]).map((source) => (
                    <SourceButton
                      key={source.id}
                      source={source}
                      ko={ko}
                      variant="link"
                      onInspect={onInspectSource}
                    />
                  ))}
                {onInspectRun &&
                  item.status === "WARN" &&
                  item.checkId === "study_runs_coverage" &&
                  citedRuns(runs, item).map((run) => (
                    <RunButton key={run.runId} run={run} variant="link" onInspect={onInspectRun} />
                  ))}
              </div>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
