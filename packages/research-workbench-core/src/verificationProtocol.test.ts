import { expect, it } from "vite-plus/test";
import {
  calculate,
  compare,
  controls,
  convert,
  displayBucketOf,
  normalizeUnit,
  summarizeVerificationReport,
  unitsComparable,
  verifyArithmeticReaggregation,
  verifyEvidenceCitations,
  verifyGrimProportion,
  verifyPairwiseSplits,
  verifyProtectedPaths,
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
