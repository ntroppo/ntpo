import { assert, it } from "@effect/vitest";
import * as NodeVM from "node:vm";
import * as Schema from "effect/Schema";
import { StudyMaterial } from "@ntpo/contracts";
import { sha256Hex } from "@ntpo/shared/researchDirectionContext";
import { classifyStudy } from "../ResearchStudyReports.ts";
import { parseStatus } from "./chainScript.ts";
import { decideNextKit } from "./nextDecision.ts";
import { ladderNextSamples } from "./samplePower.ts";
import { buildMaterial, evaluateRun } from "./studyChecks.ts";
import { studyCopy } from "./studyCopy.ts";
import {
  judgeHere as judgeWithPower,
  judgeKit,
  judgeProgram,
  ledgerCharge,
  type JudgeInput,
} from "./studyJudge.ts";

// The shipped script still picks sample counts from the fixed ladder, so parity is checked with it.
const judgeHere = judgeKit({
  parse: parseStatus,
  evaluate: evaluateRun,
  material: buildMaterial,
  decide: decideNextKit(studyCopy, ({ currentSamples }) => ladderNextSamples(currentSamples)),
  charge: ledgerCharge,
});

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

const input = (locale: "ko" | "en", hasFollowUp: boolean): JudgeInput => ({
  epoch: 3,
  metricKey: "median_ms",
  facts: {
    locale,
    runId: "run_a",
    attemptId: "attempt_a",
    hypothesis: "A smaller loop runs faster",
    metric: "median_ms",
    metricUnit: "ms",
    metricDirection: "lower_is_better",
    conditionLabel: "smaller",
    purpose: "exploration",
    recipeDigest: "f".repeat(64),
    reserved: 900,
    budgetUnit: "cpu_ms",
    hasFollowUp,
    targetLabel: "SSH loopback",
    placementReason: "Many experiments → SSH loopback",
  },
  runTargetId: "ssh-loopback",
  conditionCommand: "echo median_ms=9",
  available: 4000,
  otherTarget: { id: "local-machine", label: "Local" },
});

const statuses = {
  completed: [
    "present",
    "alive 1",
    "judged",
    "exit 1 0 10 40",
    "out 1 " + b64("median_ms=12\n"),
    "exit 2 0 11 80",
    "out 2 " + b64("median_ms=9\n"),
    "exit 3 0 9 120",
    "out 3 " + b64("median_ms=7\n"),
    "end",
  ],
  failedCondition: [
    "present",
    "alive 1",
    "judged",
    "exit 1 0 10 40",
    "out 1 " + b64("median_ms=12\n"),
    "exit 2 3 11 80",
    "err 2 " + b64("boom\n"),
    "skipped condition-metric-missing",
    "end",
  ],
  overrun: [
    "present",
    "alive 1",
    "judged",
    "overrun 2",
    "exit 1 0 10 1500",
    "out 1 " + b64("median_ms=12\n"),
    "end",
  ],
  stoppedDuringRepetitions: [
    "present",
    "alive 0",
    "cancel",
    "judged",
    "partialcpu 2 85",
    "exit 1 0 10 40",
    "samples 2 " + b64("median_ms=9\n"),
    "end",
  ],
  multiSampleJson: [
    "present",
    "alive 1",
    "judged",
    "exit 1 0 10 40",
    "samples 1 " +
      b64(
        '{"metrics":{"median_ms":{"value":12,"unit":"ms"}}}\n{"metrics":{"median_ms":{"value":14,"unit":"ms"}}}\n',
      ),
    "exit 2 0 11 80",
    "samples 2 " +
      b64(
        '{"metrics":{"median_ms":{"value":8,"unit":"ms"}}}\n{"metrics":{"median_ms":{"value":10,"unit":"ms"}}}\n',
      ),
    "end",
  ],
  unitMismatch: [
    "present",
    "alive 1",
    "judged",
    "exit 1 0 10 40",
    "metrics 1 " + b64('{"metrics":{"median_ms":{"value":12,"unit":"ms"}}}'),
    "exit 2 0 11 80",
    "metrics 2 " + b64('{"metrics":{"median_ms":{"value":9,"unit":"s"}}}'),
    "end",
  ],
};

const runShipped = (program: string, judgeInput: JudgeInput, statusText: string) => {
  const files: Record<string, string> = {
    "/w/judge-input.json": JSON.stringify(judgeInput),
    "/w/final-status": statusText,
  };
  let written = "";
  let exitCode: number | null = null;
  const context = NodeVM.createContext({
    Buffer,
    Date: { now: () => 1_700_000_000_000 },
    process: {
      argv: ["node", "/w/judge.cjs", "/w/judge-input.json", "/w/final-status"],
      exit: (code: number) => {
        exitCode = code;
      },
      stdout: { write: (text: string) => (written += text) },
    },
    require: (id: string) => {
      if (id === "node:fs") return { readFileSync: (file: string) => files[file] };
      if (id === "node:crypto")
        return {
          createHash: () => {
            let text = "";
            const hash = {
              update: (chunk: string) => {
                text += chunk;
                return hash;
              },
              digest: () => sha256Hex(text),
            };
            return hash;
          },
        };
      throw new Error("unexpected module " + id);
    },
  });
  NodeVM.runInContext(program, context);
  return { written, exitCode };
};

const judgeBoth = (request: JudgeInput, text: string) => {
  const here = judgeHere(request, text, 1_700_000_000_000)!;
  assert.deepStrictEqual(
    JSON.parse(runShipped(judgeProgram(), request, text).written),
    JSON.parse(JSON.stringify(here)),
  );
  return here;
};
const singleRun = (baseline: string, condition: string) =>
  [
    "present",
    "alive 1",
    "judged",
    "exit 1 0 10 40",
    "metrics 1 " + b64(baseline),
    "exit 2 0 11 80",
    "metrics 2 " + b64(condition),
    "end",
  ].join("\n") + "\n";

it("ships a self-contained judge whose verdict equals the in-process judgment", () => {
  const program = judgeProgram();
  for (const locale of ["ko", "en"] as const) {
    for (const [name, lines] of Object.entries(statuses)) {
      const judgeInput = input(locale, name !== "overrun");
      const text = lines.join("\n") + "\n";
      const shipped = runShipped(program, judgeInput, text);
      assert.isNull(shipped.exitCode, name);
      const here = judgeHere(judgeInput, text, 1_700_000_000_000);
      assert.deepStrictEqual(JSON.parse(shipped.written), JSON.parse(JSON.stringify(here)), name);
    }
  }
});

it("keeps results provisional and replication optional after repeated measurements", () => {
  const text = statuses.multiSampleJson.join("\n") + "\n";
  for (const locale of ["ko", "en"] as const) {
    const base = input(locale, false);
    const ko = locale === "ko";
    for (const purpose of ["exploration", "replication"] as const) {
      const request = { ...base, facts: { ...base.facts, samples: 2, purpose } };
      const verdict = judgeHere(request, text, 1_700_000_000_000)!;
      assert.equal(verdict.material.execution, "completed");
      assert.equal(
        verdict.material.replication,
        purpose === "replication" ? "requested" : "not_requested",
      );
      const repeat = verdict.decision.options.find((option) => option.purpose === "replication")!;
      const finish = verdict.decision.options.find(
        (option) => option.conditionLabel === "wrap-up",
      )!;
      assert.include(
        verdict.material.interpretation,
        ko ? "재현 확인 전까지 잠정적" : "provisional until replicated",
      );
      assert.include(
        finish.uncertainty,
        ko ? "추가로 확인하지 않고" : "without another replication check",
      );
      assert.include(
        repeat.rationale,
        ko ? "같은 조건에서 결과가 재현되는지" : "under the same conditions",
      );
      assert.include(repeat.rationale, ko ? "직접 선택할 때만" : "only if you choose it");
      assert.notMatch(
        [verdict.material.interpretation, finish.uncertainty, repeat.rationale].join(" "),
        /1회 측정|single measurement/i,
      );
      assert.deepStrictEqual(
        JSON.parse(runShipped(judgeProgram(), request, text).written),
        JSON.parse(JSON.stringify(verdict)),
      );
    }
  }
});

it("holds the assessment when the 95% confidence interval includes zero, in the local and shipped judge", () => {
  const repeated = (baseline: string, condition: string) =>
    [
      "present",
      "alive 1",
      "judged",
      "exit 1 0 10 40",
      "samples 1 " + b64(baseline),
      "exit 2 0 11 80",
      "samples 2 " + b64(condition),
      "end",
    ].join("\n") + "\n";
  const base = input("en", false);
  const request = { ...base, facts: { ...base.facts, samples: 3 } };
  const cases = [
    // Means 12 vs 11, SE ≈ 1.63: a one-unit gain is noise.
    [
      "median_ms=10\nmedian_ms=12\nmedian_ms=14\n",
      "median_ms=9\nmedian_ms=11\nmedian_ms=13\n",
      "inconclusive",
    ],
    // Means 10 vs 5 with tight spread: clearly supported.
    [
      "median_ms=9.9\nmedian_ms=10\nmedian_ms=10.1\n",
      "median_ms=4.9\nmedian_ms=5\nmedian_ms=5.1\n",
      "supported",
    ],
    // A tight regression stays contradicted.
    [
      "median_ms=4.9\nmedian_ms=5\nmedian_ms=5.1\n",
      "median_ms=9.9\nmedian_ms=10\nmedian_ms=10.1\n",
      "contradicted",
    ],
  ] as const;
  for (const [baseline, condition, expected] of cases) {
    const text = repeated(baseline, condition);
    const here = judgeHere(request, text, 1_700_000_000_000)!;
    assert.equal(here.evaluation.assessment, expected, baseline);
    if (expected === "inconclusive")
      assert.include(
        here.material.limitation,
        "within sample variance (95% confidence interval -5.53 to 3.53 includes 0)",
      );
    else assert.notInclude(here.material.limitation, "within sample variance");
    assert.deepStrictEqual(
      JSON.parse(runShipped(judgeProgram(), request, text).written),
      JSON.parse(JSON.stringify(here)),
    );
  }
  // One sample per command has no variance, so any difference keeps its direction.
  const single = judgeHere(input("en", false), statuses.completed.join("\n") + "\n", 1)!;
  assert.equal(single.evaluation.assessment, "supported");
});

it("judges a finished chain as final and keeps failed and missing checks distinct", () => {
  const text = statuses.failedCondition.join("\n") + "\n";
  const verdict = judgeHere(input("ko", true), text, 1);
  assert.equal(verdict?.status.alive, false);
  assert.equal(verdict?.evaluation.outcome, "failed");
  assert.equal(verdict?.evaluation.assessment, "unassessed");
  assert.deepStrictEqual(
    verdict?.evaluation.checks.map((c) => c.name + ":" + c.status),
    [
      "execution_evidence:failed",
      "baseline_present:passed",
      "metric_present:missing",
      "units_comparable:missing",
      "within_budget:passed",
      "follow_up_metric:missing",
    ],
  );
  assert.equal(verdict?.decision.kind, "next_step");
});

it("refuses to judge a missing run folder", () => {
  assert.isNull(judgeHere(input("en", false), "absent\n", 1));
  const shipped = runShipped(judgeProgram(), input("en", false), "absent\n");
  assert.equal(shipped.exitCode, 2);
});

it("refuses incomplete or mixed-unit repetitions in the local and shipped judge", () => {
  const base = input("en", false);
  const request = { ...base, facts: { ...base.facts, samples: 2 } };
  for (const batch of [
    "median_ms=20 s\nmedian_ms=10 ms\n",
    "median_ms=10 ms\n",
    "median_ms=12 ms\n{}\n",
    "median_ms=10 ms\n\n",
  ]) {
    const lines = statuses.multiSampleJson.map((line) =>
      line.startsWith("samples 1 ") ? "samples 1 " + b64(batch) : line,
    );
    lines.splice(4, 0, "out 1 " + b64("median_ms=10 ms\n"));
    const text = lines.join("\n") + "\n";
    const here = judgeHere(request, text, 1_700_000_000_000);
    assert.isNull(here?.evaluation.baseline, batch);
    assert.equal(here?.evaluation.assessment, "unassessed");
    assert.deepStrictEqual(
      JSON.parse(runShipped(judgeProgram(), request, text).written),
      JSON.parse(JSON.stringify(here)),
    );
  }
});

it("records sample stats, secondary metrics and guardrails in both the local and shipped judge", () => {
  const withGuardrail = (baseJson: string, condJson: string) =>
    [
      "present",
      "alive 1",
      "judged",
      "exit 1 0 10 40",
      "samples 1 " + b64(baseJson),
      "exit 2 0 11 80",
      "samples 2 " + b64(condJson),
      "end",
    ].join("\n") + "\n";
  const base = input("en", false);
  const request = { ...base, facts: { ...base.facts, samples: 2 } };
  const failingText = withGuardrail(
    '{"metrics":{"median_ms":{"value":12,"unit":"ms"},"accuracy":{"value":80.0,"unit":"%"}},"guardrails":{"accuracy":{"op":">=","threshold":77.7}}}\n' +
      '{"metrics":{"median_ms":{"value":12.2,"unit":"ms"},"accuracy":{"value":80.2,"unit":"%"}}}\n',
    '{"metrics":{"median_ms":{"value":8.0,"unit":"ms"},"accuracy":{"value":74.0,"unit":"%"}},"guardrails":{"accuracy":{"op":">=","threshold":77.7}}}\n' +
      '{"metrics":{"median_ms":{"value":8.2,"unit":"ms"},"accuracy":{"value":74.2,"unit":"%"}}}\n',
  );
  const failed = judgeHere(request, failingText, 1_700_000_000_000)!;
  assert.equal(failed.material.comparison.baseline?.sampleCount, 2);
  assert.deepStrictEqual(failed.material.comparison.baseline?.samples, [12, 12.2]);
  assert.isNotNull(failed.material.comparison.baseline?.stdDev);
  assert.equal(failed.evaluation.assessment, "inconclusive");
  const acc = failed.material.secondaryMetrics?.find((m) => m.metric === "accuracy");
  assert.isDefined(acc);
  assert.equal(acc?.guardrail?.passed, false);
  assert.isTrue(
    failed.evaluation.checks.some((c) => c.name === "guardrail_passed" && c.status === "failed"),
  );
  assert.include(failed.material.limitation, "Guardrail not met");
  assert.deepStrictEqual(
    JSON.parse(runShipped(judgeProgram(), request, failingText).written),
    JSON.parse(JSON.stringify(failed)),
  );
  const passingText = withGuardrail(
    '{"metrics":{"median_ms":{"value":12,"unit":"ms"},"accuracy":{"value":80,"unit":"%"}},"guardrails":{"accuracy":{"op":">=","threshold":77.7}}}\n' +
      '{"metrics":{"median_ms":{"value":12.2,"unit":"ms"},"accuracy":{"value":80.2,"unit":"%"}}}\n',
    '{"metrics":{"median_ms":{"value":8,"unit":"ms"},"accuracy":{"value":79,"unit":"%"}},"guardrails":{"accuracy":{"op":">=","threshold":77.7}}}\n' +
      '{"metrics":{"median_ms":{"value":8.2,"unit":"ms"},"accuracy":{"value":79.2,"unit":"%"}}}\n',
  );
  const passed = judgeHere(request, passingText, 1_700_000_000_000)!;
  assert.equal(passed.evaluation.assessment, "supported");
  assert.equal(
    passed.material.secondaryMetrics?.find((m) => m.metric === "accuracy")?.guardrail?.passed,
    true,
  );
  assert.isFalse(passed.evaluation.checks.some((c) => c.name === "guardrail_passed"));
  assert.deepStrictEqual(
    JSON.parse(runShipped(judgeProgram(), request, passingText).written),
    JSON.parse(JSON.stringify(passed)),
  );
});

it("recommends more samples on noisy inconclusive runs and wrap-up on contradicted runs", () => {
  const repeated = (baseline: string, condition: string) =>
    [
      "present",
      "alive 1",
      "judged",
      "exit 1 0 10 40",
      "samples 1 " + b64(baseline),
      "exit 2 0 11 80",
      "samples 2 " + b64(condition),
      "end",
    ].join("\n") + "\n";
  const base = { ...input("en", false), facts: { ...input("en", false).facts, samples: 3 } };
  const noisy = judgeHere(
    base,
    repeated(
      "median_ms=10\nmedian_ms=12\nmedian_ms=14\n",
      "median_ms=9\nmedian_ms=11\nmedian_ms=13\n",
    ),
    1_700_000_000_000,
  )!;
  assert.equal(noisy.evaluation.assessment, "inconclusive");
  const recommendedInconclusive = noisy.decision.options.find((o) => o.recommended)!;
  assert.equal(recommendedInconclusive.samplesOverride, 6);
  assert.include(recommendedInconclusive.label, "6 samples");
  assert.deepStrictEqual(
    JSON.parse(
      runShipped(
        judgeProgram(),
        base,
        repeated(
          "median_ms=10\nmedian_ms=12\nmedian_ms=14\n",
          "median_ms=9\nmedian_ms=11\nmedian_ms=13\n",
        ),
      ).written,
    ),
    JSON.parse(JSON.stringify(noisy)),
  );

  const worseText = repeated(
    "median_ms=4.9\nmedian_ms=5\nmedian_ms=5.1\n",
    "median_ms=9.9\nmedian_ms=10\nmedian_ms=10.1\n",
  );
  const worse = judgeHere(base, worseText, 1_700_000_000_000)!;
  assert.equal(worse.evaluation.assessment, "contradicted");
  assert.equal(worse.decision.options.find((o) => o.recommended)?.conditionLabel, "wrap-up");
  assert.deepStrictEqual(
    JSON.parse(runShipped(judgeProgram(), base, worseText).written),
    JSON.parse(JSON.stringify(worse)),
  );
});

it("falls back from a null metric to the shared key in the local and shipped judge", () => {
  const here = judgeBoth(
    input("en", false),
    singleRun('{"metrics":{"median_ms":null,"metric":12}}', '{"metrics":{"median_ms":9}}'),
  );
  assert.equal(here.evaluation.baseline, 12);
  assert.equal(here.evaluation.assessment, "supported");
});

it("publishes valid material when a program prints an unsafe unit or an overflowing batch", () => {
  const decode = Schema.decodeUnknownSync(StudyMaterial);
  for (const metric of [
    '{"value":12,"unit":"<b>ms\\u0007"}',
    JSON.stringify({ value: 12, unit: "u".repeat(3000) }),
    '{"samples":[1e308,1e308]}',
  ]) {
    const here = judgeBoth(
      input("ko", false),
      singleRun(`{"metrics":{"median_ms":${metric}}}`, '{"metrics":{"median_ms":9}}'),
    );
    assert.doesNotThrow(() => decode(here.material, { onExcessProperty: "error" }));
    assert.notEqual(here.evaluation.assessment, "supported");
  }
});

it("does not call a one-bit averaging error a result, and prints tiny differences", () => {
  const tie = judgeBoth(
    input("en", false),
    singleRun(
      '{"metrics":{"median_ms":{"samples":[0.1,0.1,0.1]}}}',
      '{"metrics":{"median_ms":{"samples":[0.1]}}}',
    ),
  );
  assert.equal(tie.evaluation.assessment, "inconclusive");
  assert.include(tie.material.interpretation, "(difference 0)");
  const tiny = judgeBoth(
    input("en", false),
    singleRun('{"metrics":{"median_ms":3e-7}}', '{"metrics":{"median_ms":1e-7}}'),
  );
  assert.equal(tiny.evaluation.assessment, "supported");
  assert.include(tiny.material.interpretation, "(difference -2e-7)");
});

it("evaluates a limit on the primary metric against the command's own reading", () => {
  const limit = 'NTPO_METRICS_JSON:{"guardrails":{"median_ms":{"operator":"<=","threshold":8}}}\n';
  const text = statuses.completed
    .map((line) =>
      line.startsWith("out 1 ")
        ? "out 1 " + b64(limit + "median_ms=12\n")
        : line.startsWith("out 2 ")
          ? "out 2 " + b64(limit + "median_ms=9\n")
          : line,
    )
    .join("\n");
  const here = judgeBoth(input("en", false), text);
  assert.equal(here.evaluation.condition, 9);
  assert.isFalse(here.evaluation.secondaryMetrics?.[0]?.guardrail?.passed);
  assert.equal(here.evaluation.assessment, "inconclusive");
});

it("reserves enough CPU for the larger batch and stops recommending one that cannot fit", () => {
  const noisy =
    [
      "present",
      "alive 1",
      "judged",
      "exit 1 0 10 400",
      "samples 1 " + b64("median_ms=10\nmedian_ms=12\nmedian_ms=14\n"),
      "exit 2 0 11 800",
      "samples 2 " + b64("median_ms=9\nmedian_ms=11\nmedian_ms=13\n"),
      "end",
    ].join("\n") + "\n";
  const base = input("en", false);
  const request = { ...base, facts: { ...base.facts, samples: 3 } };
  const roomy = judgeBoth(request, noisy).decision.options[0];
  assert.equal(roomy?.samplesOverride, 6);
  assert.equal(roomy?.amount, 1920);
  assert.include(roomy?.resourceImpact, "1920");
  assert.isTrue(roomy?.recommended);
  const tight = judgeBoth({ ...request, available: 1000 }, noisy).decision.options[0];
  assert.equal(tight?.amount, 1100);
  assert.isFalse(tight?.recommended);
});

const repeatedRun = (baseline: string, condition: string) =>
  [
    "present",
    "alive 1",
    "judged",
    "exit 1 0 10 40",
    "samples 1 " + b64(baseline),
    "exit 2 0 11 80",
    "samples 2 " + b64(condition),
    "end",
  ].join("\n") + "\n";

it("holds a small-sample difference that only a normal threshold would call significant", () => {
  const base = input("en", false);
  const request = { ...base, facts: { ...base.facts, samples: 3 } };
  const baseline = "median_ms=10\nmedian_ms=12\nmedian_ms=14\n";
  // |diff| / SE = 3.6 / 1.633 = 2.2 with df = 4, where the critical value is 2.776.
  const held = judgeBoth(
    request,
    repeatedRun(baseline, "median_ms=6.4\nmedian_ms=8.4\nmedian_ms=10.4\n"),
  );
  assert.equal(held.evaluation.assessment, "inconclusive");
  assert.include(held.material.limitation, "within sample variance");
  // |diff| / SE = 3.06 clears the same critical value.
  const cleared = judgeBoth(
    request,
    repeatedRun(baseline, "median_ms=5\nmedian_ms=7\nmedian_ms=9\n"),
  );
  assert.equal(cleared.evaluation.assessment, "supported");
});

it("differs from the shipped judge only in the variance-based sample option", () => {
  const base = input("en", false);
  const request = { ...base, facts: { ...base.facts, samples: 3 } };
  const text = repeatedRun(
    "median_ms=10\nmedian_ms=12\nmedian_ms=14\n",
    "median_ms=9\nmedian_ms=11\nmedian_ms=13\n",
  );
  const here = JSON.parse(JSON.stringify(judgeWithPower(request, text, 1_700_000_000_000)));
  const shipped = JSON.parse(runShipped(judgeProgram(), request, text).written);
  assert.equal(here.decision.options[0].samplesOverride, 20);
  assert.equal(shipped.decision.options[0].samplesOverride, 6);
  here.decision.options.shift();
  shipped.decision.options.shift();
  assert.deepStrictEqual(here, shipped);
});

it("applies the same threshold to samples listed in one metrics file", () => {
  const listed = (samples: number[]) => JSON.stringify({ metrics: { median_ms: { samples } } });
  const held = judgeBoth(
    input("en", false),
    singleRun(listed([10, 12, 14]), listed([6.4, 8.4, 10.4])),
  );
  assert.equal(held.evaluation.assessment, "inconclusive");
});

it("compares a baseline and a condition reported in different units of one quantity", () => {
  const metric = (value: number | number[], unit: string) =>
    JSON.stringify({
      metrics: { median_ms: Array.isArray(value) ? { samples: value, unit } : { value, unit } },
    });
  for (const locale of ["ko", "en"] as const) {
    const here = judgeBoth(input(locale, false), singleRun(metric(1.2, "s"), metric(900, "ms")));
    assert.equal(
      here.evaluation.checks.find((check) => check.name === "units_comparable")?.status,
      "passed",
    );
    assert.equal(here.evaluation.assessment, "supported");
    assert.equal(here.material.comparison.baseline?.value, 1.2);
    assert.equal(here.material.comparison.condition?.value, 0.9);
    assert.equal(here.material.comparison.condition?.unit, "s");
    assert.deepStrictEqual(here.material.comparison.condition?.samples, [0.9]);
    assert.include(here.material.interpretation, "0.9 s");
    assert.include(here.material.comparison.explanation, "ms → s");
    assert.deepStrictEqual(classifyStudy(here.material), {
      comparable: true,
      assessment: "supported",
    });
  }
  const spread = judgeBoth(
    input("en", false),
    singleRun(metric([1.1, 1.2, 1.3], "sec"), metric([800, 900, 1000], "ms")),
  );
  assert.deepStrictEqual(spread.material.comparison.condition?.samples, [0.8, 0.9, 1]);
  assert.closeTo(spread.material.comparison.condition?.stdDev ?? 0, 0.1, 1e-9);
  assert.equal(spread.evaluation.assessment, "supported");
  for (const [baseline, condition, expected] of [
    [metric(2, "min"), metric(120, "s"), "inconclusive"],
    [metric(5, "µs"), metric(4000, "ns"), "supported"],
    [metric(5, "μs"), metric(6, "us"), "contradicted"],
    [metric(80, "%"), metric(0.7, "ratio"), "supported"],
    [metric(80, "%"), metric(70, "ms"), "inconclusive"],
  ] as const)
    assert.equal(
      judgeBoth(input("en", false), singleRun(baseline, condition)).evaluation.assessment,
      expected,
      baseline + condition,
    );
});

it("rejects a unit conversion that leaves the finite number range", () => {
  const here = judgeBoth(
    input("en", false),
    singleRun(
      '{"metrics":{"median_ms":{"value":1,"unit":"ns"}}}',
      '{"metrics":{"median_ms":{"value":1e307,"unit":"min"}}}',
    ),
  );
  assert.equal(
    here.evaluation.checks.find((check) => check.name === "units_comparable")?.status,
    "failed",
  );
  assert.equal(here.evaluation.assessment, "inconclusive");
});

it("enforces case-sensitive unknown units, parses µs/μs stdout, converts uniform multi-sample units, and fails incompatible followUp units", () => {
  const withStdout = (baseOut: string, condOut: string, followOut?: string) =>
    [
      "present",
      "alive 1",
      "judged",
      "exit 1 0 10 40",
      "out 1 " + b64(baseOut),
      "exit 2 0 10 40",
      "out 2 " + b64(condOut),
      ...(followOut === undefined ? [] : ["exit 3 0 10 40", "out 3 " + b64(followOut)]),
      "end",
    ].join("\n") + "\n";

  const caseMismatch = judgeBoth(
    { ...input("en", false), facts: { ...input("en", false).facts, metricUnit: "MB" } },
    withStdout("median_ms=100 MB\n", "median_ms=800 Mb\n"),
  );
  assert.equal(
    caseMismatch.evaluation.checks.find((check) => check.name === "units_comparable")?.status,
    "failed",
  );
  assert.equal(caseMismatch.evaluation.assessment, "inconclusive");

  const microSign = judgeBoth(
    input("en", false),
    withStdout("median_ms=500 µs\n", "median_ms=400 μs\n"),
  );
  assert.equal(microSign.evaluation.baseline, 500);
  assert.equal(microSign.evaluation.baselineUnit, "µs");
  assert.equal(microSign.evaluation.condition, 400);
  assert.equal(microSign.evaluation.assessment, "supported");

  const badFollowUp = judgeBoth(
    input("en", true),
    withStdout("median_ms=12 ms\n", "median_ms=9 ms\n", "median_ms=85 %\n"),
  );
  assert.isNull(badFollowUp.evaluation.followUp);
  assert.equal(
    badFollowUp.evaluation.checks.find((check) => check.name === "follow_up_metric")?.status,
    "failed",
  );

  const uniformRequest = {
    ...input("en", false),
    facts: { ...input("en", false).facts, metricUnit: "ms", samples: 2 },
  };
  const uniformLines = statuses.multiSampleJson.map((line) =>
    line.startsWith("samples 1 ") ? "samples 1 " + b64("median_ms=1.2 s\nmedian_ms=1.4 s\n") : line,
  );
  const uniform = judgeBoth(uniformRequest, uniformLines.join("\n") + "\n");
  assert.closeTo(uniform.evaluation.baseline ?? 0, 1300, 1e-9);
  assert.equal(uniform.evaluation.baselineUnit, "ms");
});
