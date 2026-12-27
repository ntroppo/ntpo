import type { StudyView } from "@ntpo/contracts";
import { useId } from "react";
import {
  displayBucketOf,
  summarizeVerificationReport,
  verifyArithmeticReaggregation,
  type VerificationCategory,
  type VerificationCheckItem,
  type VerificationDisplayBucket,
  type VerificationStatus,
} from "../../../../../packages/research-workbench-core/src/verificationProtocol.ts";
import { DisclosureSummary } from "../ui";

type Material = StudyView["material"];
type Side = "baseline" | "condition";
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
const sideLabel: Record<Side, Copy> = {
  baseline: ["Baseline mean", "기준 평균"],
  condition: ["Experiment mean", "실험 평균"],
};

function checkItem(
  checkId: string,
  category: VerificationCategory,
  status: VerificationStatus,
  summary: string,
): VerificationCheckItem {
  return {
    checkId,
    category,
    status,
    displayBucket: displayBucketOf(status),
    summary,
    checkVersion: "v1",
    assumptions: [],
    citations: [],
  };
}

function reaggregation(side: Side, material: Material, ko: boolean): VerificationCheckItem {
  const lang = ko ? 1 : 0;
  const row = material.comparison[side];
  const checkId = `${side}_reaggregation`;
  const name = sideLabel[side][lang];
  const notChecked = (reason: Copy) =>
    checkItem(checkId, "integrity", "NO_COVERAGE", `${name}: ${reason[lang]}`);
  if (!row || row.value === null)
    return notChecked(["no measurement recorded", "기록된 측정값 없음"]);
  const samples = row.samples ?? [];
  if (samples.length === 0)
    return notChecked(["no raw samples to recompute from", "재계산할 원본 표본 없음"]);
  // Reports keep at most 20 samples, so a mean over more cannot be recomputed from them.
  if (row.sampleCount !== undefined && row.sampleCount > samples.length)
    return notChecked([
      `only ${samples.length} of ${row.sampleCount} samples recorded`,
      `표본 ${row.sampleCount}개 중 ${samples.length}개만 기록됨`,
    ]);
  const item = verifyArithmeticReaggregation({
    checkId,
    reported: row.value,
    samples,
    stat: "mean",
    reportedUnit: row.unit,
    sampleUnit: row.unit,
  });
  const outcome: Copy =
    item.status === "PASS"
      ? ["recomputed value matches the report", "재계산 결과가 보고값과 일치"]
      : item.status === "FAIL"
        ? ["recomputed value differs from the report", "재계산 결과가 보고값과 다름"]
        : ["could not be recomputed", "재계산하지 못함"];
  return { ...item, summary: `${name}: ${outcome[lang]}` };
}

function sourceCheck({ comparison, checks, sources }: Material, ko: boolean) {
  const available = new Set(
    sources.filter((source) => source.availability === "available").map((source) => source.id),
  );
  const cited = new Set([
    ...sources.map((source) => source.id),
    ...[comparison.baseline, comparison.condition, ...checks].flatMap((row) => row?.source ?? []),
  ]);
  const missing = [...cited].filter((id) => !available.has(id)).length;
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
  );
}

function verificationReportOf({ material }: StudyView, ko: boolean) {
  return summarizeVerificationReport(material.question.slice(0, 64), [
    ...material.checks.map((check, index) =>
      checkItem(`recorded_${index}`, "implementation", recordedStatus[check.status], check.name),
    ),
    reaggregation("baseline", material, ko),
    reaggregation("condition", material, ko),
    sourceCheck(material, ko),
  ]);
}

const shown = (value: number | string) =>
  typeof value === "number" ? String(Number(value.toPrecision(8))) : value;

export function VerificationProtocolPanel({
  view,
  ko,
}: {
  readonly view: StudyView;
  readonly ko: boolean;
}) {
  const titleId = useId();
  const lang = ko ? 1 : 0;
  const report = verificationReportOf(view, ko);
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
              <p className="text-meta tabular-nums text-muted-foreground">
                {categoryLabel[item.category][lang]}
                {item.computed != null && item.expected != null && (
                  <>
                    {ko ? " · 재계산 " : " · Recomputed "}
                    {shown(item.computed)}
                    {ko ? " · 보고값 " : " · Reported "}
                    {shown(item.expected)}
                  </>
                )}
              </p>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
