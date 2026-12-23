import { assert, it } from "@effect/vitest";
import { parseStatus } from "./chainScript.ts";
import { liveProgress } from "./liveProgress.ts";
import type { RunFacts } from "./studyChecks.ts";

it("accepts legacy status, ignores malformed progress and strips final counters", () => {
  for (const line of [
    "",
    "progress 0 1 1 10",
    "progress 1 2 1 10",
    "progress 3 1 21 10",
    "progress 1 nan 2 10",
    "progress 1 0 1 10\ndone",
  ]) {
    const status = parseStatus("present\nalive 1\n" + line + "\nend\n");
    assert.isTrue(status?.present);
    assert.isUndefined(status?.progress);
  }
});
it("retains zero but never uses a missing, incompatible or in-flight sample", () => {
  const facts: Pick<RunFacts, "metricUnit" | "samples" | "hasFollowUp"> = {
    metricUnit: "ms",
    samples: 3,
    hasFollowUp: false,
  };
  for (const [lines, mean] of [
    ["m=0\nm=0\nm=500", 0],
    ["m=5\n", null],
    ['{"value":3,"unit":"s"}\nm=3\n', null],
  ] as const) {
    const status = parseStatus(
      "present\nalive 1\nprogress 1 2 3 10\nsamples 1 " +
        Buffer.from(lines).toString("base64") +
        "\nend\n",
    )!;
    const result = liveProgress(status, facts, "m");
    assert.strictEqual(result?.partialBaseline, mean);
    assert.isNull(result?.partialCondition);
  }
});

it("computes elapsed time from two timestamps on the same target", () => {
  const parse = (end: string) =>
    parseStatus("present\nalive 1\nprogress 2 1 3 910000 " + end + "\nend\n")?.progress;
  assert.equal(parse("922345")?.stepElapsedMs, 12345);
  assert.equal(parse("909999")?.stepElapsedMs, 0);
});

it("exposes completed multi-sample arrays for live convergence charts", () => {
  const facts: Pick<RunFacts, "metricUnit" | "samples" | "hasFollowUp"> = {
    metricUnit: "ms",
    samples: 3,
    hasFollowUp: false,
  };
  const status = parseStatus(
    "present\nalive 1\nprogress 1 2 3 10\nsamples 1 " +
      Buffer.from("m=12\nm=10\nm=99\n").toString("base64") +
      "\nend\n",
  )!;
  const result = liveProgress(status, facts, "m");
  assert.deepStrictEqual(result?.baselineSamples, [12, 10]);
  assert.strictEqual(result?.partialBaseline, 11);
  assert.isUndefined(result?.conditionSamples);
});
