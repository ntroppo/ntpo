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

/** An exact fraction. `den` is always positive; the pair is not reduced. */
type Rational = { readonly num: bigint; readonly den: bigint };

const abs = (n: bigint) => (n < 0n ? -n : n);

/** Reads a decimal such as "-12.5" or "1e-7" exactly. */
function parseDecimal(text: string): Rational {
  const [mantissa = "", exponent = "0"] = text.split("e");
  const [whole = "", fraction = ""] = mantissa.split(".");
  const digits = BigInt(whole + fraction);
  const scale = Number(exponent) - fraction.length;
  return scale >= 0
    ? { num: digits * 10n ** BigInt(scale), den: 1n }
    : { num: digits, den: 10n ** BigInt(-scale) };
}

/** Reads the shortest decimal that names a finite number, so 0.1 becomes exactly 1/10. */
const rational = (value: number) => parseDecimal(String(value));

const bitLength = (n: bigint) => n.toString(2).length;

/** The nearest double, with ties to even, as IEEE 754 rounds. Never returns negative zero. */
function ratToNumber({ num, den }: Rational): number {
  const size = abs(num);
  if (size === 0n) return 0;
  const scaled = (shift: number) =>
    shift < 0 ? { num: size << BigInt(-shift), den } : { num: size, den: den << BigInt(shift) };
  // The bit lengths place size / den in [2 ** (exponent - 1), 2 ** (exponent + 1)).
  let exponent = bitLength(size) - bitLength(den);
  const leading = scaled(exponent);
  if (leading.num < leading.den) exponent--;
  if (exponent > 1023) return num < 0n ? -Infinity : Infinity;
  // A significand has 53 bits, and no bit is worth less than the smallest subnormal.
  const unit = Math.max(exponent - 52, -1074);
  const { num: dividend, den: divisor } = scaled(unit);
  let significand = dividend / divisor;
  const remainder = 2n * (dividend % divisor);
  if (remainder > divisor || (remainder === divisor && significand % 2n === 1n)) significand++;
  if (significand === 0n) return 0;
  // Exact, because the significand is at most 2 ** 53; the largest one overflows to Infinity.
  const magnitude = Number(significand) * 2 ** unit;
  return num < 0n ? -magnitude : magnitude;
}

/** The gap between a finite double and the next one away from zero. */
function ulp(value: number): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const biasedExponent = (view.getUint16(0) >> 4) & 0x7ff;
  return 2 ** (Math.max(biasedExponent, 1) - 1075);
}

/** Negative, zero or positive as `a` is below, equal to or above `b`. */
function order(a: Rational, b: Rational): -1 | 0 | 1 {
  const left = a.num * b.den;
  const right = b.num * a.den;
  return left < right ? -1 : left > right ? 1 : 0;
}

function distance(a: Rational, b: Rational): Rational {
  return { num: abs(a.num * b.den - b.num * a.den), den: a.den * b.den };
}

/** Every supported unit pair differs by a whole factor in one of the two directions. */
function convertExact(value: Rational, from: string, to: string): Rational | null {
  const up = convert(1, from, to);
  const down = convert(1, to, from);
  if (up === null || down === null) return null;
  return up >= 1
    ? { num: value.num * BigInt(up), den: value.den }
    : { num: value.num, den: value.den * BigInt(down) };
}

type Statistic = "mean" | "median" | "p95" | "sum" | "rate";

function aggregate(samples: readonly number[], stat: Statistic): Rational {
  if (stat === "median" || stat === "p95") {
    const sorted = samples.toSorted((a, b) => a - b);
    const [part, whole] = stat === "median" ? [1, 2] : [19, 20];
    const position = part * (sorted.length - 1);
    const index = Math.floor(position / whole);
    const weight = BigInt(position % whole);
    const lower = rational(sorted[index] ?? 0);
    const upper = rational(sorted[index + 1] ?? 0);
    const parts = BigInt(whole);
    return {
      num: lower.num * upper.den * (parts - weight) + upper.num * lower.den * weight,
      den: lower.den * upper.den * parts,
    };
  }
  const values = samples.map(rational);
  // Denominators are powers of ten, so the largest one divides evenly by the rest.
  const den = values.reduce((max, value) => (value.den > max ? value.den : max), 1n);
  const num = values.reduce(
    (total, value) => total + (value.den === den ? value.num : value.num * (den / value.den)),
    0n,
  );
  return stat === "sum" ? { num, den } : { num, den: den * BigInt(samples.length) };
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

  const computed = aggregate(samples, stat);
  const converts = reportedUnit !== undefined && sampleUnit !== undefined;
  const expected = converts
    ? convertExact(rational(reported), reportedUnit, sampleUnit)
    : rational(reported);
  const computedAsReported = converts ? convertExact(computed, sampleUnit, reportedUnit) : computed;
  if (expected === null || computedAsReported === null)
    return result("FAIL", "unit_mismatch", "보고값과 표본의 단위를 맞출 수 없습니다.");

  const values = { computed: ratToNumber(computed), expected: ratToNumber(expected) };
  if (!Number.isFinite(values.computed) || !Number.isFinite(values.expected))
    return result("ERROR", "non_finite_result", "재계산 결과가 수치 범위를 벗어났습니다.");
  if (input.tolerance !== undefined && !(Number.isFinite(input.tolerance) && input.tolerance >= 0))
    return result("ERROR", "invalid_tolerance", "허용 오차는 0 이상의 유한한 수여야 합니다.");
  const difference = distance(expected, computed);
  const tolerances =
    input.tolerance === undefined
      ? [
          { num: 1n, den: 1_000_000n },
          { num: abs(computed.num), den: computed.den * 10_000n },
        ]
      : input.tolerance === 0
        ? []
        : [rational(input.tolerance)];
  // A report equal to the nearest double in its own unit cannot be stated any more precisely,
  // so 1/3 passes at zero tolerance. Any other double differs from the aggregate.
  const matches =
    Object.is(reported === 0 ? 0 : reported, ratToNumber(computedAsReported)) ||
    tolerances.some((tolerance) => order(difference, tolerance) <= 0);
  if (!matches)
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

// The most digits Number.prototype.toFixed can print; it also bounds the power of ten below.
const MAX_DECIMALS = 100;

export function verifyGrimProportion(input: {
  checkId: string;
  reportedPercent: number;
  /** The percentage as printed, such as "33.33". Needed when a double cannot hold every digit. */
  reportedText?: string;
  sampleSize: number;
  decimals: number;
}): VerificationCheckItem {
  const { checkId, reportedPercent, reportedText, sampleSize, decimals } = input;
  const result = checkResult(checkId, "integrity", [
    { name: "표본 수 " + sampleSize, source: "declared" },
    { name: "소수점 이하 " + decimals + "자리", source: "declared" },
  ]);
  if (
    !Number.isSafeInteger(sampleSize) ||
    sampleSize <= 0 ||
    !Number.isSafeInteger(decimals) ||
    decimals < 0 ||
    decimals > MAX_DECIMALS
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
  if (reportedText !== undefined) {
    if (!/^[+-]?\d+(\.\d+)?$/u.test(reportedText) || Number(reportedText) !== reportedPercent)
      return result(
        "ERROR",
        "invalid_reported_text",
        "보고 비율의 원문이 십진수가 아니거나 보고값과 다릅니다.",
      );
  } else if (ulp(reportedPercent) >= 10 ** -decimals)
    // Neighboring printed values share a double here, so the printed one is unknown.
    return result(
      "NO_COVERAGE",
      "insufficient_numeric_precision",
      "보고 비율을 담은 수의 정밀도가 보고 자릿수보다 낮아 검증할 수 없습니다.",
    );

  // The nearest feasible count minimizes the distance to the reported percentage.
  const reported = parseDecimal(reportedText ?? String(reportedPercent));
  const size = BigInt(sampleSize);
  const nearest = (2n * reported.num * size + 100n * reported.den) / (200n * reported.den);
  const k = nearest < 0n ? 0n : nearest > size ? size : nearest;
  const computed = { num: 100n * k, den: size };
  const halfStep = { num: 1n, den: 2n * 10n ** BigInt(decimals) };
  const values = { computed: ratToNumber(computed), expected: reportedText ?? reportedPercent };
  if (order(distance(computed, reported), halfStep) > 0)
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

export function verifyThresholdClaim(input: {
  checkId: string;
  baseline: number;
  condition: number;
  /** Required relative improvement in basis points: 1000 is 10%. */
  thresholdBps: number;
  direction: "lower_is_better" | "higher_is_better";
  operator: ">=" | ">";
  baselineUnit?: string;
  conditionUnit?: string;
}): VerificationCheckItem {
  const { baseline, condition, thresholdBps, baselineUnit, conditionUnit } = input;
  const result = checkResult(input.checkId, "conclusion", [
    { name: "개선율 " + input.operator + " " + thresholdBps / 100 + "%", source: "declared" },
  ]);
  if (![baseline, condition, thresholdBps].every(Number.isFinite))
    return result("ERROR", "non_finite_input", "측정값 또는 기준에 유한하지 않은 수가 있습니다.");
  if (!Number.isSafeInteger(thresholdBps))
    return result("ERROR", "invalid_threshold", "개선 기준은 정수 bp여야 합니다.");
  if (baseline <= 0)
    return result(
      "NO_COVERAGE",
      "non_positive_baseline",
      "기준값이 0 이하라 상대 개선율을 계산할 수 없습니다.",
    );
  const from = rational(baseline);
  const to =
    baselineUnit !== undefined && conditionUnit !== undefined
      ? convertExact(rational(condition), conditionUnit, baselineUnit)
      : rational(condition);
  if (to === null)
    return result("FAIL", "unit_mismatch", "기준값과 실험값의 단위를 맞출 수 없습니다.");

  const drop = from.num * to.den - to.num * from.den;
  // Both sides of the ratio share from.den * to.den, which cancels out.
  const gain = {
    num: input.direction === "lower_is_better" ? drop : -drop,
    den: from.num * to.den,
  };
  const values = {
    computed: ratToNumber({ num: gain.num * 100n, den: gain.den }),
    expected: thresholdBps / 100,
  };
  if (!Number.isFinite(values.computed))
    return result("ERROR", "non_finite_result", "개선율이 수치 범위를 벗어났습니다.");
  const compared = order(gain, { num: BigInt(thresholdBps), den: 10_000n });
  return compared > 0 || (compared === 0 && input.operator === ">=")
    ? result("PASS", "threshold_met", "개선율이 선언한 기준을 충족합니다.", values)
    : result("FAIL", "threshold_not_met", "개선율이 선언한 기준에 미치지 못합니다.", values);
}

export type VerificationCriteria = {
  readonly evaluation?: string | null;
  readonly direction?: string | null;
  readonly directionDigest?: string | null;
  readonly evaluationRevision?: number | string | null;
};
/** `context` is what the study already knew, which every locked decision extends. */
export type VerificationCriteriaChange = "evaluation" | "direction" | "revision" | "context";

/** Names what differs between two criteria; a field missing on both sides is unchanged. */
export function changedCriteria(
  current: VerificationCriteria,
  previous: VerificationCriteria,
): readonly VerificationCriteriaChange[] {
  const differs = (field: keyof VerificationCriteria) =>
    String(current[field] ?? "") !== String(previous[field] ?? "");
  const changes: VerificationCriteriaChange[] = [];
  if (differs("evaluation")) changes.push("evaluation");
  if (differs("direction")) changes.push("direction");
  if (differs("evaluationRevision")) changes.push("revision");
  if (differs("directionDigest")) changes.push("context");
  return changes;
}

const criteriaLabel: Record<VerificationCriteriaChange, string> = {
  evaluation: "평가 기준",
  direction: "연구 방향",
  revision: "기준 버전",
  context: "연구 맥락",
};

export function verifyCriteriaDrift(input: {
  checkId: string;
  current: VerificationCriteria;
  previous?: VerificationCriteria | null;
}): VerificationCheckItem {
  const { current, previous } = input;
  const result = checkResult(input.checkId, "design", []);
  if (!previous)
    return result("NOT_APPLICABLE", "no_prior_criteria", "비교할 이전 평가 기준이 없습니다.");
  const values = {
    computed: current.evaluation ?? null,
    expected: previous.evaluation ?? null,
  };
  const changes = changedCriteria(current, previous);
  if (!changes.length)
    return result("PASS", "criteria_unchanged", "이전 버전과 평가 기준이 같습니다.", values);
  if (changes.every((change) => change === "context"))
    return result(
      "WARN",
      "research_context_changed",
      "평가 기준은 같지만 이전 버전과 연구 맥락이 다릅니다.",
      values,
    );
  return result(
    "WARN",
    "criteria_changed",
    "이전 버전과 달라진 항목은 " +
      changes.map((change) => criteriaLabel[change]).join(", ") +
      "입니다.",
    values,
  );
}

export function verifyStudyRunsCoverage(input: {
  checkId: string;
  runs: ReadonlyArray<{
    readonly runId: string;
    readonly conditionLabel: string;
    readonly baselineValue: number | null;
    readonly conditionValue: number | null;
  }>;
  assessment: "supported" | "contradicted" | "inconclusive" | "unassessed";
  direction: "lower_is_better" | "higher_is_better" | null;
}): VerificationCheckItem {
  const { runs, assessment, direction } = input;
  const result = checkResult(input.checkId, "fairness", [
    { name: "같은 연구의 완료된 실행", source: "observed" },
  ]);
  const notApplicable = () =>
    result(
      "NOT_APPLICABLE",
      "single_or_unassessed_study",
      "서로 비교할 실행이 부족하거나 결론이 정해지지 않았습니다.",
    );
  if (direction === null || (assessment !== "supported" && assessment !== "contradicted"))
    return notApplicable();

  const measured = new Set<string>();
  const citations: VerificationCitation[] = [];
  let moved = 0;
  let conflicts = 0;
  for (const { runId, conditionLabel, baselineValue, conditionValue } of runs) {
    if (baselineValue === null || conditionValue === null) continue;
    if (!Number.isFinite(baselineValue) || !Number.isFinite(conditionValue)) continue;
    if (measured.has(runId)) continue;
    measured.add(runId);
    if (conditionValue === baselineValue) continue;
    moved++;
    const improved = conditionValue < baselineValue === (direction === "lower_is_better");
    if (improved === (assessment === "supported")) continue;
    conflicts++;
    if (citations.length < 10) citations.push({ label: conditionLabel, locator: runId });
  }
  // One measured run has nothing to be compared with, whichever way it moved.
  if (measured.size < 2) return notApplicable();
  if (moved === 0)
    return result(
      "NO_COVERAGE",
      "no_directional_runs",
      "완료된 실행 " + measured.size + "개에서 모두 변화가 없어 결론과 비교할 수 없습니다.",
    );
  if (conflicts > 0)
    return result(
      "WARN",
      "conflicting_study_runs",
      "완료된 실행 " + measured.size + "개 중 " + conflicts + "개가 결론과 반대 방향입니다.",
      { computed: conflicts, expected: 0, citations },
    );
  return result(
    "PASS",
    "study_runs_consistent",
    "완료된 실행 " + measured.size + "개 중 결론과 반대인 실행이 없습니다.",
  );
}
