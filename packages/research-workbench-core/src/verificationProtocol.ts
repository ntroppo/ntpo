import { convert } from "./metricMath.ts";

export type VerificationStatus =
  | "PASS"
  | "FAIL"
  | "WARN"
  | "NO_COVERAGE"
  | "NOT_APPLICABLE"
  | "ERROR";
export type VerificationDisplayBucket = "matched" | "contradicted" | "needs_review" | "not_checked";
export type VerificationCategory =
  | "design"
  | "implementation"
  | "fairness"
  | "integrity"
  | "conclusion";
export type VerificationAssumption = {
  readonly name: string;
  readonly source: "declared" | "observed";
};
export type VerificationCitation = {
  readonly label: string;
  readonly locator?: string;
  readonly resolved?: boolean;
};
export type VerificationCheckItem = {
  readonly checkId: string;
  readonly category: VerificationCategory;
  readonly status: VerificationStatus;
  readonly displayBucket: VerificationDisplayBucket;
  readonly summary: string;
  readonly checkVersion: string;
  readonly assumptions: readonly VerificationAssumption[];
  readonly citations: readonly VerificationCitation[];
  readonly computed?: number | string | null;
  readonly expected?: number | string | null;
  readonly reasonCode?: string;
};
export type VerificationReport = {
  readonly claimId: string;
  readonly totalCount: number;
  readonly checkedCount: number;
  readonly matchedCount: number;
  readonly contradictedCount: number;
  readonly needsReviewCount: number;
  readonly noCoverageCount: number;
  readonly notApplicableCount: number;
  readonly errorCount: number;
  readonly overallBucket: VerificationDisplayBucket;
  readonly items: readonly VerificationCheckItem[];
};

const buckets = {
  PASS: "matched",
  FAIL: "contradicted",
  WARN: "needs_review",
  ERROR: "needs_review",
  NO_COVERAGE: "not_checked",
  NOT_APPLICABLE: "not_checked",
} as const;

export function displayBucketOf(status: VerificationStatus): VerificationDisplayBucket {
  return buckets[status];
}

export function summarizeVerificationReport(
  claimId: string,
  items: readonly VerificationCheckItem[],
): VerificationReport {
  const counts = { PASS: 0, FAIL: 0, WARN: 0, ERROR: 0, NO_COVERAGE: 0, NOT_APPLICABLE: 0 };
  for (const item of items) counts[item.status]++;
  const checkedCount = counts.PASS + counts.FAIL + counts.WARN;
  const needsReviewCount = counts.WARN + counts.ERROR;
  const overallBucket = counts.FAIL
    ? "contradicted"
    : needsReviewCount
      ? "needs_review"
      : counts.NO_COVERAGE || checkedCount === 0
        ? "not_checked"
        : "matched";
  return {
    claimId,
    totalCount: items.length,
    checkedCount,
    matchedCount: counts.PASS,
    contradictedCount: counts.FAIL,
    needsReviewCount,
    noCoverageCount: counts.NO_COVERAGE,
    notApplicableCount: counts.NOT_APPLICABLE,
    errorCount: counts.ERROR,
    overallBucket,
    items,
  };
}

function checkResult(
  checkId: string,
  category: VerificationCategory,
  assumptions: readonly VerificationAssumption[],
) {
  return (
    status: VerificationStatus,
    reasonCode: string,
    summary: string,
    details: Pick<VerificationCheckItem, "computed" | "expected"> & {
      citations?: readonly VerificationCitation[];
    } = {},
  ): VerificationCheckItem => ({
    checkId,
    category,
    assumptions,
    status,
    displayBucket: displayBucketOf(status),
    checkVersion: "v1",
    reasonCode,
    summary,
    citations: [],
    ...details,
  });
}

type Statistic = "mean" | "median" | "p95" | "sum" | "rate";

function aggregate(samples: readonly number[], stat: Statistic) {
  if (stat === "median" || stat === "p95") {
    const sorted = samples.toSorted((a, b) => a - b);
    const index = (stat === "median" ? 0.5 : 0.95) * (sorted.length - 1);
    const lower = sorted[Math.floor(index)];
    const upper = sorted[Math.ceil(index)];
    if (lower === undefined || upper === undefined) return NaN;
    const weight = index - Math.floor(index);
    return lower * (1 - weight) + upper * weight;
  }
  const sum = samples.reduce((total, sample) => total + sample, 0);
  return stat === "sum" ? sum : sum / samples.length;
}

export function verifyArithmeticReaggregation(input: {
  checkId: string;
  reported: number;
  samples: readonly number[];
  stat: Statistic;
  tolerance?: number;
  reportedUnit?: string;
  sampleUnit?: string;
  preRegistered?: boolean;
}): VerificationCheckItem {
  const { checkId, reported, samples, stat, reportedUnit, sampleUnit, preRegistered } = input;
  const result = checkResult(checkId, "integrity", [
    { name: stat, source: preRegistered === false ? "observed" : "declared" },
  ]);
  if (!samples.length) return result("NO_COVERAGE", "no_samples", "재계산할 표본이 없습니다.");
  if (!Number.isFinite(reported) || !samples.every(Number.isFinite))
    return result("ERROR", "non_finite_input", "보고값 또는 표본에 유한하지 않은 수가 있습니다.");

  const expected =
    reportedUnit !== undefined && sampleUnit !== undefined
      ? convert(reported, reportedUnit, sampleUnit)
      : reported;
  if (expected === null)
    return result("FAIL", "unit_mismatch", "보고값과 표본의 단위를 맞출 수 없습니다.");

  const computed = aggregate(samples, stat);
  if (!Number.isFinite(computed))
    return result("ERROR", "non_finite_result", "재계산 결과가 수치 범위를 벗어났습니다.");
  const tolerance = input.tolerance ?? Math.max(1e-6, Math.abs(computed) * 1e-4);
  if (!Number.isFinite(tolerance) || tolerance < 0)
    return result("ERROR", "invalid_tolerance", "허용 오차는 0 이상의 유한한 수여야 합니다.");
  const values = { computed, expected };
  if (Math.abs(expected - computed) > tolerance)
    return result(
      "FAIL",
      "arithmetic_mismatch",
      "재계산 결과가 보고값의 허용 오차를 벗어납니다.",
      values,
    );
  if (preRegistered === false)
    return result(
      "WARN",
      "post_hoc_contract",
      "보고값과 일치하지만 집계 기준이 사후에 정해졌습니다.",
      values,
    );
  return result("PASS", "arithmetic_matched", "재계산 결과가 보고값과 일치합니다.", values);
}

export function verifyPairwiseSplits(input: {
  checkId: string;
  splits: Readonly<Record<string, readonly string[]>>;
}): VerificationCheckItem {
  const splits = Object.entries(input.splits)
    .filter(([, ids]) => ids.length)
    .map(([name, ids]) => ({ name, ids: new Set(ids) }));
  const result = checkResult(input.checkId, "fairness", [
    { name: "표본 ID로 동일 표본 식별", source: "declared" },
  ]);
  if (splits.length < 2)
    return result(
      "NO_COVERAGE",
      "insufficient_splits",
      "표본이 있는 분할이 두 개 이상 필요합니다.",
    );

  const pairs: string[] = [];
  const citations: VerificationCitation[] = [];
  for (const [i, left] of splits.entries()) {
    for (const right of splits.slice(i + 1)) {
      const pair = left.name + " ∩ " + right.name;
      let overlap = false;
      for (const id of left.ids) {
        if (!right.ids.has(id)) continue;
        overlap = true;
        if (citations.length === 10) break;
        citations.push({ label: id, locator: pair });
      }
      if (overlap) pairs.push(pair);
    }
  }
  if (pairs.length)
    return result(
      "FAIL",
      "split_overlap",
      "중복 표본이 있는 분할 쌍은 " + pairs.join(", ") + "입니다.",
      { citations },
    );
  return result("PASS", "pairwise_disjoint", "모든 분할 쌍에서 표본 ID가 겹치지 않습니다.");
}

function normalizePath(path: string) {
  const parts = path.replaceAll("\\", "/").split("/");
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (resolved.length > 0 && resolved[resolved.length - 1] !== "..") resolved.pop();
      else resolved.push("..");
      continue;
    }
    resolved.push(part);
  }
  return resolved.join("/");
}

function matchesProtectedPrefix(file: string, prefix: string) {
  if (!prefix) return false;
  return file === prefix || file.startsWith(prefix + "/");
}

export function verifyProtectedPaths(input: {
  checkId: string;
  changedFiles: readonly string[];
  protectedPrefixes?: readonly string[];
  allowOverride?: boolean;
}): VerificationCheckItem {
  const prefixes = (input.protectedPrefixes ?? ["tests/", "eval/", "data/"]).map(normalizePath);
  const result = checkResult(
    input.checkId,
    "implementation",
    prefixes.map((name) => ({ name, source: "declared" })),
  );
  if (!input.changedFiles.length)
    return result("NO_COVERAGE", "no_diff", "검토할 변경 파일이 없습니다.");
  const citations = input.changedFiles
    .map(normalizePath)
    .filter((file) => prefixes.some((prefix) => matchesProtectedPrefix(file, prefix)))
    .map((file) => ({ label: file, locator: file }));
  if (!citations.length)
    return result("PASS", "protected_paths_untouched", "보호 경로에 변경이 없습니다.");
  if (input.allowOverride)
    return result("WARN", "protected_path_override", "예외가 허용된 보호 경로 변경입니다.", {
      citations,
    });
  return result("FAIL", "protected_path_modified", "보호 경로의 파일이 변경되었습니다.", {
    citations,
  });
}

export function verifyGrimProportion(input: {
  checkId: string;
  reportedPercent: number;
  sampleSize: number;
  decimals: number;
}): VerificationCheckItem {
  const { checkId, reportedPercent, sampleSize, decimals } = input;
  const result = checkResult(checkId, "integrity", [
    { name: "표본 수 " + sampleSize, source: "declared" },
    { name: "소수점 이하 " + decimals + "자리", source: "declared" },
  ]);
  if (
    !Number.isSafeInteger(sampleSize) ||
    sampleSize <= 0 ||
    !Number.isSafeInteger(decimals) ||
    decimals < 0
  )
    return result(
      "NO_COVERAGE",
      "invalid_grim_parameters",
      "표본 수 또는 소수 자릿수가 유효하지 않습니다.",
    );
  if (sampleSize >= 10 ** (decimals + 2))
    return result(
      "NO_COVERAGE",
      "grim_zero_power",
      "표본 수에 비해 보고 자릿수가 부족해 비율을 검증할 수 없습니다.",
    );
  if (!Number.isFinite(reportedPercent))
    return result("ERROR", "non_finite_input", "보고 비율이 유한한 수가 아닙니다.");

  // The nearest feasible count minimizes the distance to the reported percentage.
  const k = Math.min(sampleSize, Math.max(0, Math.round((reportedPercent / 100) * sampleSize)));
  const computed = (k / sampleSize) * 100;
  const eps = 0.5 * 10 ** -decimals + 1e-12;
  const values = { computed, expected: reportedPercent };
  if (Math.abs(computed - reportedPercent) > eps)
    return result(
      "FAIL",
      "grim_impossible_proportion",
      "보고 비율을 만들 수 있는 정수 표본 수가 없습니다.",
      values,
    );
  return result(
    "PASS",
    "grim_feasible_proportion",
    "보고 비율은 " + k + "/" + sampleSize + "로 가능합니다.",
    values,
  );
}

export function verifyEvidenceCitations(input: {
  checkId: string;
  citations: readonly VerificationCitation[];
  resolveCitation: (citation: VerificationCitation) => boolean;
}): VerificationCheckItem {
  const result = checkResult(input.checkId, "conclusion", []);
  if (!input.citations.length)
    return result("NO_COVERAGE", "no_citations", "확인할 인용이 없습니다.");
  const citations = input.citations.map((citation) => ({
    ...citation,
    resolved: input.resolveCitation(citation),
  }));
  if (citations.some((citation) => !citation.resolved))
    return result("FAIL", "unresolved_citation", "찾을 수 없는 인용이 있습니다.", { citations });
  return result("PASS", "citations_resolved", "모든 인용 위치를 확인했습니다.", { citations });
}
