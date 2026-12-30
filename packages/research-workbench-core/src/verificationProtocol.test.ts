import { expect, it } from "vite-plus/test";
import {
  calculate,
  changedCriteria,
  compare,
  controls,
  convert,
  displayBucketOf,
  normalizeUnit,
  summarizeVerificationReport,
  unitsComparable,
  verifyArithmeticReaggregation,
  verifyCriteriaDrift,
  verifyEvidenceCitations,
  verifyGrimProportion,
  verifyPairwiseSplits,
  verifyProtectedPaths,
  verifyStudyRunsCoverage,
  verifyThresholdClaim,
  type Metric,
  type VerificationStatus,
} from "./index.ts";

function latency(value: number, unit: string): Metric {
  return { value, unit, direction: "lower", conditions: {} };
}

it("converts every time scale in both directions and calculates speedup in the base unit", () => {
  const minute = { ns: 60e9, us: 60e6, µs: 60e6, ms: 60e3, s: 60, min: 1 };
  for (const [from, value] of Object.entries(minute)) {
    for (const [to, expected] of Object.entries(minute)) {
      expect(convert(value, from, to)).toBe(expected);
      expect(calculate(latency(value, from), latency(expected / 2, to)).speedup).toBe(2);
    }
  }
  for (const unit of ["ms/req", "ms/token"]) {
    expect(calculate(latency(6, unit), latency(2, unit)).speedup).toBe(3);
  }
  expect(convert(1, " Minutes ", "MSECS")).toBe(60_000);
  expect(convert(1, "μs", "nsecs")).toBe(1_000);
  expect(convert(1, "usecs", "secs")).toBe(1e-6);
  expect(convert(Number.MAX_VALUE, "s", "ms")).toBeNull();
  expect(convert(Infinity, "s", "s")).toBeNull();
});

it("converts percentages and ratios without treating them as durations", () => {
  expect(convert(100, "%", "ratio")).toBe(1);
  expect(convert(0.25, "fraction", "pct")).toBe(25);
  expect(calculate(latency(80, "percent"), latency(0.82, "ratio"))).toMatchObject({
    diff: 2,
    unit: "%p",
    speedup: null,
  });
  expect(normalizeUnit("  Widgets ")).toBe("widgets");
  expect(convert(12, "Widgets", "Widgets")).toBe(12);
  expect(convert(12, "MB", "Mb")).toBeNull();
  expect(unitsComparable("ratio", "percent")).toBe(true);
  expect(unitsComparable("ms", "ratio")).toBe(false);
});

it("allows batch variation and convertible units but never waives unit or direction mismatches", () => {
  const conditions = Object.fromEntries(controls("latency").map((key) => [key, "1"]));
  const base = { ...latency(2, "ms"), conditions };
  const next = { ...latency(1000, "us"), conditions: { ...conditions, batch: "4" } };
  const [valid, unit, direction] = compare(
    "latency",
    base,
    [next, { ...next, unit: "%" }, { ...next, direction: "higher" }],
    ["batch", "unit", "direction"],
  );
  expect(valid?.math?.speedup).toBe(2);
  expect(unit).toMatchObject({ status: "incompatible", math: null });
  expect(unit?.checks).toContainEqual(expect.objectContaining({ key: "unit", state: "mismatch" }));
  expect(direction).toMatchObject({ status: "incompatible", math: null });
  expect(direction?.checks).toContainEqual(
    expect.objectContaining({ key: "direction", state: "mismatch" }),
  );
});

it("compares a reported mean in sample units and gives a mismatch priority over a post-hoc warning", () => {
  const input = {
    checkId: "latency",
    reported: 0.002,
    samples: [1, 3],
    stat: "mean",
    reportedUnit: "s",
    sampleUnit: "ms",
  } as const;
  expect(verifyArithmeticReaggregation(input)).toMatchObject({
    computed: 2,
    expected: 2,
    status: "PASS",
    reasonCode: "arithmetic_matched",
    checkVersion: "v1",
    displayBucket: "matched",
  });
  const postHoc = { ...input, preRegistered: false };
  expect(verifyArithmeticReaggregation(postHoc)).toMatchObject({
    status: "WARN",
    reasonCode: "post_hoc_contract",
  });
  expect(verifyArithmeticReaggregation({ ...postHoc, reported: 0.003 })).toMatchObject({
    status: "FAIL",
    reasonCode: "arithmetic_mismatch",
  });
  expect(verifyArithmeticReaggregation({ ...input, reportedUnit: "%" })).toMatchObject({
    status: "FAIL",
    reasonCode: "unit_mismatch",
  });
  expect(verifyArithmeticReaggregation({ ...input, samples: [] }).status).toBe("NO_COVERAGE");
  expect(verifyArithmeticReaggregation({ ...input, samples: [NaN] }).status).toBe("ERROR");
});

it("interpolates quantiles without sorting the input and respects an explicit zero tolerance", () => {
  const samples = Object.freeze([100, 0, 20, 10]);
  const input = { checkId: "scores", samples };
  expect(verifyArithmeticReaggregation({ ...input, stat: "median", reported: 15 }).status).toBe(
    "PASS",
  );
  expect(
    verifyArithmeticReaggregation({ ...input, stat: "p95", reported: 88 }).computed,
  ).toBeCloseTo(88);
  const rounded = { ...input, stat: "sum", reported: 130.01 } as const;
  expect(verifyArithmeticReaggregation(rounded).status).toBe("PASS");
  expect(verifyArithmeticReaggregation({ ...rounded, tolerance: 0 }).status).toBe("FAIL");
  expect(
    verifyArithmeticReaggregation({
      checkId: "accuracy",
      stat: "rate",
      samples: [1, 1, 0, 1],
      reported: 75,
      reportedUnit: "%",
      sampleUnit: "ratio",
    }),
  ).toMatchObject({ status: "PASS", computed: 0.75 });
});

it("detects train/test leakage even with disjoint validation and limits the example IDs", () => {
  const train = Array.from({ length: 12 }, (_, i) => "row-" + i);
  const splits = { train, val: ["other"], test: [...train] };
  const checkId = "split";
  const overlap = verifyPairwiseSplits({ checkId, splits });
  expect(overlap).toMatchObject({ status: "FAIL", reasonCode: "split_overlap" });
  expect(overlap.summary).toContain("train ∩ test");
  expect(overlap.citations).toHaveLength(10);
  expect(overlap.citations[0]?.label).toBe("row-0");
  expect(verifyPairwiseSplits({ checkId, splits: { ...splits, test: ["new"] } }).status).toBe(
    "PASS",
  );
  expect(verifyPairwiseSplits({ checkId, splits: { train, test: [] } }).status).toBe("NO_COVERAGE");
});

it("cites only protected files after normalizing paths and flags explicit overrides", () => {
  const checkId = "diff";
  const changedFiles = ["./tests/a", ".\\eval\\b", "data/c", "database/d"];
  const modified = verifyProtectedPaths({ checkId, changedFiles });
  expect(modified).toMatchObject({ status: "FAIL", reasonCode: "protected_path_modified" });
  expect(modified.citations.map((c) => c.label)).toEqual(["tests/a", "eval/b", "data/c"]);
  expect(verifyProtectedPaths({ checkId, changedFiles, allowOverride: true })).toMatchObject({
    status: "WARN",
    reasonCode: "protected_path_override",
  });
  expect(verifyProtectedPaths({ checkId, changedFiles: ["database/d"] }).status).toBe("PASS");
  expect(verifyProtectedPaths({ checkId, changedFiles: [] })).toMatchObject({
    status: "NO_COVERAGE",
    reasonCode: "no_diff",
  });
});

it("tests integer feasibility only while the stated precision can rule out a proportion", () => {
  const input = { checkId: "grim", sampleSize: 25, reportedPercent: 83, decimals: 0 };
  expect(verifyGrimProportion(input)).toMatchObject({
    status: "FAIL",
    reasonCode: "grim_impossible_proportion",
  });
  expect(verifyGrimProportion({ ...input, reportedPercent: 84 }).status).toBe("PASS");
  expect(verifyGrimProportion({ ...input, sampleSize: 8, reportedPercent: 13 }).status).toBe(
    "PASS",
  );
  for (const decimals of [1, 2]) {
    expect(
      verifyGrimProportion({ ...input, sampleSize: 10 ** (decimals + 2), decimals }),
    ).toMatchObject({
      status: "NO_COVERAGE",
      reasonCode: "grim_zero_power",
    });
  }
});

it("rechecks each citation and fails even if only one locator is missing", () => {
  const citations = [
    { label: "a", locator: "/missing", resolved: true },
    { label: "b", locator: "/score" },
  ];
  const input = {
    checkId: "sources",
    citations,
    resolveCitation: ({ locator }: { locator?: string }) => locator === "/score",
  };
  const item = verifyEvidenceCitations(input);
  expect(item).toMatchObject({ status: "FAIL", reasonCode: "unresolved_citation" });
  expect(item.citations.map((citation) => citation.resolved)).toEqual([false, true]);
  expect(verifyEvidenceCitations({ ...input, resolveCitation: () => true }).status).toBe("PASS");
  expect(verifyEvidenceCitations({ ...input, citations: [] })).toMatchObject({
    status: "NO_COVERAGE",
    reasonCode: "no_citations",
  });
});

it("keeps coverage gaps visible and counts only completed checks across all six statuses", () => {
  const report = (...statuses: VerificationStatus[]) =>
    summarizeVerificationReport(
      "claim",
      statuses.map((status) => ({
        checkId: status,
        status,
        displayBucket: displayBucketOf(status),
        category: "design",
        checkVersion: "v1",
        assumptions: [],
        citations: [],
        summary: status,
      })),
    );
  expect(report().overallBucket).toBe("not_checked");
  expect(report("NOT_APPLICABLE").overallBucket).toBe("not_checked");
  expect(report("PASS", "NOT_APPLICABLE").overallBucket).toBe("matched");
  expect(report("PASS", "NO_COVERAGE")).toMatchObject({
    overallBucket: "not_checked",
    totalCount: 2,
    checkedCount: 1,
    matchedCount: 1,
    noCoverageCount: 1,
  });
  expect(report("ERROR", "NO_COVERAGE")).toMatchObject({
    overallBucket: "needs_review",
    checkedCount: 0,
    needsReviewCount: 1,
    errorCount: 1,
  });
  const mixed = report("PASS", "FAIL", "WARN", "NO_COVERAGE", "NOT_APPLICABLE", "ERROR");
  expect(mixed).toMatchObject({
    overallBucket: "contradicted",
    totalCount: 6,
    checkedCount: 3,
    matchedCount: 1,
    contradictedCount: 1,
    needsReviewCount: 2,
    noCoverageCount: 1,
    notApplicableCount: 1,
    errorCount: 1,
  });
  expect(mixed.items.map((item) => item.displayBucket)).toEqual([
    "matched",
    "contradicted",
    "needs_review",
    "not_checked",
    "not_checked",
    "needs_review",
  ]);
});

it("normalizes traversal segments and matches protected path boundaries", () => {
  expect(
    verifyProtectedPaths({
      checkId: "protected-traversal",
      changedFiles: ["src/../tests/eval.py"],
    }).status,
  ).toBe("FAIL");
  expect(
    verifyProtectedPaths({
      checkId: "protected-boundary",
      changedFiles: ["tests_helper.ts"],
      protectedPrefixes: ["tests"],
    }).status,
  ).toBe("PASS");
});

it("never refutes a zero-tolerance report because of binary rounding, and still catches the last digit", () => {
  const exact = { checkId: "exact", tolerance: 0 };
  const cases = [
    { stat: "sum", samples: [0.1, 0.2], reported: 0.3 },
    { stat: "mean", samples: [0.1, 0.2, 0.3], reported: 0.2 },
    { stat: "mean", samples: [1, 0, 0], reported: 1 / 3 },
    { stat: "median", samples: [0.2, 0.1], reported: 0.15 },
    { stat: "p95", samples: [0.3, 0.1], reported: 0.29 },
    { stat: "sum", samples: [1e-7, 2e-7, -1e21, 1e21], reported: 3e-7 },
    { stat: "mean", samples: [Number.MAX_VALUE, Number.MAX_VALUE], reported: Number.MAX_VALUE },
  ] as const;
  for (const input of cases) {
    expect(verifyArithmeticReaggregation({ ...exact, ...input })).toMatchObject({
      status: "PASS",
      computed: input.reported,
    });
  }
  expect(
    verifyArithmeticReaggregation({
      ...exact,
      stat: "sum",
      samples: [0.1, 0.2],
      reported: 0.3000000000000001,
    }).status,
  ).toBe("FAIL");
  expect(
    verifyArithmeticReaggregation({
      ...exact,
      stat: "sum",
      samples: [Number.MAX_VALUE, Number.MAX_VALUE],
      reported: 1,
    }),
  ).toMatchObject({ status: "ERROR", reasonCode: "non_finite_result" });
});

it("converts reported units exactly in both directions before a zero-tolerance comparison", () => {
  const cases = [
    [0.0011, "s", 1100, "µs"],
    [4.35, "seconds", 4350, "msec"],
    [6e9, "ns", 0.1, "minutes"],
    [0.07, "ratio", 7, "pct"],
    [7, "%", 0.07, "fraction"],
  ] as const;
  for (const [reported, reportedUnit, sample, sampleUnit] of cases) {
    expect(
      verifyArithmeticReaggregation({
        checkId: "units",
        stat: "mean",
        tolerance: 0,
        samples: [sample],
        reported,
        reportedUnit,
        sampleUnit,
      }),
    ).toMatchObject({ status: "PASS", expected: sample });
  }
});

it("accepts a proportion exactly half a printed step away and rejects one just beyond it", () => {
  const input = { checkId: "grim", sampleSize: 8, decimals: 0 };
  for (const reportedPercent of [12, 13])
    expect(verifyGrimProportion({ ...input, reportedPercent }).status).toBe("PASS");
  expect(verifyGrimProportion({ ...input, reportedPercent: 13.001 }).status).toBe("FAIL");
  expect(
    verifyGrimProportion({ ...input, sampleSize: 3, reportedPercent: 33.3, decimals: 1 }),
  ).toMatchObject({ status: "PASS", computed: 100 / 3 });
  expect(verifyGrimProportion({ ...input, reportedPercent: 12, decimals: 1e9 }).status).toBe(
    "NO_COVERAGE",
  );
});

it("decides an improvement claim exactly at its threshold in either direction and across units", () => {
  const claim = {
    checkId: "claim",
    baseline: 29,
    condition: 26.1,
    thresholdBps: 1000,
    direction: "lower_is_better",
    operator: ">=",
  } as const;
  expect(verifyThresholdClaim(claim)).toMatchObject({
    status: "PASS",
    reasonCode: "threshold_met",
    computed: 10,
    expected: 10,
  });
  expect(verifyThresholdClaim({ ...claim, operator: ">" }).status).toBe("FAIL");
  expect(verifyThresholdClaim({ ...claim, baseline: 100, condition: 90.001 })).toMatchObject({
    status: "FAIL",
    reasonCode: "threshold_not_met",
    computed: 9.999,
  });
  const higher = { ...claim, direction: "higher_is_better" } as const;
  expect(verifyThresholdClaim({ ...higher, baseline: 0.7, condition: 0.77 }).status).toBe("PASS");
  expect(verifyThresholdClaim(higher)).toMatchObject({ status: "FAIL", computed: -10 });
  const units = { ...claim, condition: 26_100, baselineUnit: "ms", conditionUnit: "us" };
  expect(verifyThresholdClaim(units).status).toBe("PASS");
  expect(verifyThresholdClaim({ ...units, conditionUnit: "%" })).toMatchObject({
    status: "FAIL",
    reasonCode: "unit_mismatch",
  });
});

it("leaves an improvement claim undecided when its inputs cannot support a ratio", () => {
  const claim = {
    checkId: "claim",
    baseline: 10,
    condition: 5,
    thresholdBps: 1000,
    direction: "lower_is_better",
    operator: ">=",
  } as const;
  for (const broken of [{ baseline: NaN }, { condition: Infinity }, { thresholdBps: 0.5 }])
    expect(verifyThresholdClaim({ ...claim, ...broken }).status).toBe("ERROR");
  for (const baseline of [0, -1])
    expect(verifyThresholdClaim({ ...claim, baseline })).toMatchObject({
      status: "NO_COVERAGE",
      reasonCode: "non_positive_baseline",
    });
});

it("warns about any changed criterion and names it even when the evaluation text is the same", () => {
  const previous = {
    evaluation: "p95 10% 감소",
    direction: "1",
    directionDigest: "a",
    evaluationRevision: 1,
  };
  const drift = (change: object) =>
    verifyCriteriaDrift({ checkId: "drift", current: { ...previous, ...change }, previous });
  expect(
    verifyCriteriaDrift({ checkId: "drift", current: previous, previous: null }),
  ).toMatchObject({ status: "NOT_APPLICABLE", reasonCode: "no_prior_criteria" });
  expect(drift({ evaluationRevision: "1" })).toMatchObject({
    status: "PASS",
    reasonCode: "criteria_unchanged",
  });
  const relaxed = drift({ evaluation: "p95 5% 감소", evaluationRevision: 2 });
  expect(relaxed).toMatchObject({
    status: "WARN",
    reasonCode: "criteria_changed",
    category: "design",
    expected: "p95 10% 감소",
    computed: "p95 5% 감소",
  });
  expect(relaxed.summary).toContain("평가 기준, 기준 버전");
  expect(drift({ direction: "2" }).summary).toContain("연구 방향");
});

it("reports an ordinary replication as a context change, not as changed criteria", () => {
  const previous = {
    evaluation: "p95 10% 감소",
    direction: "1",
    directionDigest: "a",
    evaluationRevision: 1,
  };
  const replicated = { ...previous, directionDigest: "b" };
  expect(changedCriteria(replicated, previous)).toEqual(["context"]);
  const item = verifyCriteriaDrift({ checkId: "drift", current: replicated, previous });
  expect(item).toMatchObject({ status: "WARN", reasonCode: "research_context_changed" });
  expect(item.summary).toContain("연구 맥락");
  const rewritten = { ...replicated, evaluation: "p95 5% 감소" };
  expect(verifyCriteriaDrift({ checkId: "drift", current: rewritten, previous })).toMatchObject({
    status: "WARN",
    reasonCode: "criteria_changed",
  });
});

it("cites completed runs that move against the headline conclusion", () => {
  const run = (runId: string, baselineValue: number | null, conditionValue: number | null) => ({
    runId,
    conditionLabel: "run " + runId,
    baselineValue,
    conditionValue,
  });
  const study = {
    checkId: "runs",
    assessment: "supported",
    direction: "lower_is_better",
    runs: [run("a", 6, 3), run("b", 6, 7), run("tie", 6, 6), run("empty", 6, null)],
  } as const;
  const conflict = {
    status: "WARN",
    reasonCode: "conflicting_study_runs",
    category: "fairness",
  };
  expect(verifyStudyRunsCoverage(study)).toMatchObject({
    ...conflict,
    citations: [{ label: "run b", locator: "b" }],
  });
  expect(verifyStudyRunsCoverage({ ...study, assessment: "contradicted" })).toMatchObject({
    ...conflict,
    citations: [{ label: "run a", locator: "a" }],
  });
  expect(
    verifyStudyRunsCoverage({ ...study, direction: "higher_is_better" }).citations[0]?.locator,
  ).toBe("a");
  const many = Array.from({ length: 12 }, (_, index) => run("bad" + index, 1, 2));
  const crowded = verifyStudyRunsCoverage({ ...study, runs: many });
  expect(crowded.computed).toBe(12);
  expect(crowded.citations.map((citation) => citation.locator)).toEqual(
    many.slice(0, 10).map(({ runId }) => runId),
  );
  expect(
    verifyStudyRunsCoverage({ ...study, runs: [run("a", 6, 3), run("tie", 6, 6)] }),
  ).toMatchObject({ status: "PASS", reasonCode: "study_runs_consistent" });
  for (const gap of [
    { runs: [run("b", 6, 7)] },
    { runs: [run("a", 6, 3), run("empty", 6, null)] },
    { runs: [run("b", 6, 7), run("empty", 6, null)] },
    { runs: [run("b", 6, 7), run("broken", 6, NaN)] },
    { runs: [run("b", 6, 7), run("b", 6, 7)] },
    { direction: null },
    { assessment: "inconclusive" },
    { assessment: "unassessed" },
  ] as const)
    expect(verifyStudyRunsCoverage({ ...study, ...gap })).toMatchObject({
      status: "NOT_APPLICABLE",
      reasonCode: "single_or_unassessed_study",
    });
  expect(
    verifyStudyRunsCoverage({ ...study, runs: [run("tie", 6, 6), run("flat", 5, 5)] }),
  ).toMatchObject({ status: "NO_COVERAGE", reasonCode: "no_directional_runs" });
  const repeated = [run("b", 6, null), run("b", 6, 7), run("b", 6, 3), run("a", 6, 3)];
  expect(verifyStudyRunsCoverage({ ...study, runs: repeated })).toMatchObject({
    ...conflict,
    computed: 1,
    citations: [{ locator: "b" }],
  });
});

it("rounds an exact aggregate to the nearest double, with ties to even", () => {
  const status = (samples: readonly number[], reported: number) =>
    verifyArithmeticReaggregation({
      checkId: "rounding",
      stat: "sum",
      tolerance: 0,
      samples,
      reported,
    }).status;
  const aboveTie = [1, 1.11022302463e-16];
  expect(status(aboveTie, 1)).toBe("FAIL");
  expect(status(aboveTie, 1 + Number.EPSILON)).toBe("PASS");
  expect(status([1, 1.110223024625e-16], 1)).toBe("PASS");
  const even = 2 ** 53;
  expect(status([even, 1], even)).toBe("PASS");
  expect(status([even, 1], even + 2)).toBe("FAIL");
  expect(status([even + 2, 1], even + 4)).toBe("PASS");
  expect(status([-even - 2, -1], -even - 4)).toBe("PASS");
  expect(status([1, -1], -0)).toBe("PASS");
});

it("rounds subnormal, underflowing and overflowing aggregates in the reported unit", () => {
  const nanosecondsAsSeconds = (sample: number, reported: number) =>
    verifyArithmeticReaggregation({
      checkId: "range",
      stat: "mean",
      tolerance: 0,
      samples: [sample],
      sampleUnit: "ns",
      reported,
      reportedUnit: "s",
    }).status;
  // Number() parses a decimal to the nearest double, which makes it an independent reference.
  for (const sample of [2.5e-315, 1.7e-300, 2.225073858507201e-299, 4e-315, 1.5, 9.87e307])
    for (const signed of [sample, -sample]) {
      const [digits, exponent = "0"] = String(signed).split("e");
      const nearest = Number(digits + "e" + (Number(exponent) - 9));
      expect(nanosecondsAsSeconds(signed, nearest)).toBe("PASS");
      expect(nanosecondsAsSeconds(signed, nearest + Number.MIN_VALUE)).toBe(
        nearest + Number.MIN_VALUE === nearest ? "PASS" : "FAIL",
      );
    }
  expect(nanosecondsAsSeconds(1e-320, 0)).toBe("PASS");
  expect(nanosecondsAsSeconds(-1e-320, -0)).toBe("PASS");
  expect(
    verifyArithmeticReaggregation({
      checkId: "range",
      stat: "mean",
      tolerance: 0,
      samples: [Number.MAX_VALUE],
      sampleUnit: "s",
      reported: Number.MAX_VALUE,
      reportedUnit: "ns",
    }).status,
  ).toBe("FAIL");
});

it("decides a zero-tolerance comparison in the unit the report was written in", () => {
  const cases = [
    [2, "s", 2 / 60, "min", "PASS"],
    [43, "ms", 0.043, "s", "PASS"],
    [43, "ms", 0.043000000000000003, "s", "FAIL"],
    [0, "min", Number.MIN_VALUE, "ns", "FAIL"],
    [0, "min", -0, "ns", "PASS"],
  ] as const;
  for (const [sample, sampleUnit, reported, reportedUnit, status] of cases)
    expect(
      verifyArithmeticReaggregation({
        checkId: "units",
        stat: "mean",
        tolerance: 0,
        samples: [sample],
        sampleUnit,
        reported,
        reportedUnit,
      }).status,
    ).toBe(status);
});

it("leaves a proportion unchecked when a double cannot hold its printed digits", () => {
  const printed = "33.3333333333333333";
  const input = {
    checkId: "grim",
    sampleSize: 3,
    decimals: 16,
    reportedPercent: Number(printed),
  };
  expect(verifyGrimProportion(input)).toMatchObject({
    status: "NO_COVERAGE",
    reasonCode: "insufficient_numeric_precision",
  });
  expect(verifyGrimProportion({ ...input, reportedText: printed }).status).toBe("PASS");
  expect(verifyGrimProportion({ ...input, reportedText: "33.3333333333333335" })).toMatchObject({
    status: "FAIL",
    reasonCode: "grim_impossible_proportion",
  });
  for (const reportedText of ["33.3", "33.3333333333333333%", ""])
    expect(verifyGrimProportion({ ...input, reportedText })).toMatchObject({
      status: "ERROR",
      reasonCode: "invalid_reported_text",
    });
  // 14 decimals still separate neighboring doubles near 33.
  const resolvable = { ...input, decimals: 14 };
  expect(verifyGrimProportion({ ...resolvable, reportedPercent: 33.33333333333333 }).status).toBe(
    "PASS",
  );
  expect(verifyGrimProportion({ ...resolvable, reportedPercent: 33.33333333333335 }).status).toBe(
    "FAIL",
  );
});
