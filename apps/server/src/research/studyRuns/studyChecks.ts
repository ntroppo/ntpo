import type { StudyMaterial } from "@ntpo/contracts";
import { sha256Hex } from "@ntpo/shared/researchDirectionContext";
import type { ChainStatus, ChainStepState } from "./chainScript.ts";
import {
  collectSecondaryMetrics,
  finiteOrNull,
  NUMBER,
  rounded,
  summarizeNumbers,
  type SecondaryMetric,
} from "./secondaryMetrics.ts";
import { studyCopy, type CheckCode, type StudyCopy, type StudyLocale } from "./studyCopy.ts";

export type RunOutcome = "running" | "unknown" | "completed" | "failed" | "stopped";

export interface RunFacts {
  readonly locale: StudyLocale;
  readonly runId: string;
  readonly attemptId: string;
  readonly hypothesis: string;
  readonly metric: string;
  readonly metricUnit: string;
  readonly metricDirection: "lower_is_better" | "higher_is_better";
  readonly conditionLabel: string;
  readonly purpose: "exploration" | "replication";
  readonly recipeDigest: string;
  readonly reserved: number;
  readonly budgetUnit: string;
  readonly hasFollowUp: boolean;
  readonly targetLabel: string;
  readonly placementReason: string;
  readonly samples?: number;
  readonly workspaceMode?: "worktree" | "project_cwd" | "sandbox" | "ssh_remote" | undefined;
}

export type CheckResult = {
  readonly name: CheckCode;
  readonly status: "passed" | "failed" | "missing";
  readonly source: string;
};

export interface MetricSampleStats {
  readonly value: number | null;
  readonly unit: string | null;
  readonly samples: ReadonlyArray<number>;
  readonly stdDev: number | null;
  readonly collector: string;
}

export interface RunEvaluation {
  readonly outcome: RunOutcome;
  readonly baseline: number | null;
  readonly condition: number | null;
  readonly followUp: number | null;
  readonly baselineUnit?: string | null;
  readonly conditionUnit?: string | null;
  readonly baselineStats?: MetricSampleStats;
  readonly conditionStats?: MetricSampleStats;
  readonly secondaryMetrics?: ReadonlyArray<SecondaryMetric>;
  readonly spent: number;
  readonly overrun: boolean;
  readonly checks: ReadonlyArray<CheckResult>;
  readonly assessment: StudyMaterial["proposedAssessment"];
  readonly exitCode: number | null;
}

export const STEP_LABEL = { 1: "baseline", 2: "condition", 3: "follow-up" } as const;

export const studyChecksKit = (
  copyOf: (locale: StudyLocale) => StudyCopy,
  digest: (text: string) => string,
) => {
  const extractJsonEntry = (
    raw: unknown,
    metricKey: string,
  ): { value: number | null; unit: string | null; samples: number[] } | null => {
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as Record<string, unknown>;
    const metricsMap =
      obj["metrics"] && typeof obj["metrics"] === "object"
        ? (obj["metrics"] as Record<string, unknown>)
        : obj;
    const candidate =
      metricsMap[metricKey] ??
      metricsMap["metric"] ??
      (typeof obj["value"] === "number" || Array.isArray(obj["samples"]) ? obj : undefined);
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      const unit =
        typeof obj["unit"] === "string" && obj["unit"].trim() ? obj["unit"].trim() : null;
      return { value: candidate, unit, samples: [candidate] };
    }
    if (candidate && typeof candidate === "object") {
      const rec = candidate as Record<string, unknown>;
      const unit =
        typeof rec["unit"] === "string" && rec["unit"].trim()
          ? rec["unit"].trim()
          : typeof obj["unit"] === "string" && obj["unit"].trim()
            ? obj["unit"].trim()
            : null;
      const samples = Array.isArray(rec["samples"])
        ? rec["samples"].filter((v): v is number => typeof v === "number" && Number.isFinite(v))
        : [];
      if (samples.length > 0) {
        const mean = finiteOrNull(summarizeNumbers(samples).mean);
        return mean === null ? null : { value: mean, unit, samples };
      }
      if (typeof rec["value"] === "number" && Number.isFinite(rec["value"])) {
        return { value: rec["value"], unit, samples: [rec["value"]] };
      }
    }
    return null;
  };

  const parseTextMetric = (
    text: string,
    metricKey: string,
  ): { value: number | null; unit: string | null; samples: number[]; collector: string } => {
    const jsonPrefix = /^\s*NTPO_METRICS_JSON:\s*(\{.*\})\s*$/gmu;
    let jsonHit: { value: number | null; unit: string | null; samples: number[] } | null = null;
    for (const match of text.matchAll(jsonPrefix)) {
      if (!match[1]) continue;
      try {
        const parsed = extractJsonEntry(JSON.parse(match[1]), metricKey);
        if (parsed && parsed.value !== null) jsonHit = parsed;
      } catch {
        // Ignore malformed inline JSON line and continue scanning.
      }
    }
    if (jsonHit) return { ...jsonHit, collector: "ntpo json metric collector v2" };
    const names =
      metricKey === "metric" ? "metric" : "metric|" + metricKey.replace(/[.-]/gu, "\\$&");
    const pattern = new RegExp(
      "^\\s*(?:" + names + ")\\s*[=:]\\s*" + NUMBER + "(?:\\s+([A-Za-z%/_-]+))?\\s*$",
      "gmu",
    );
    let value: number | null = null;
    let unit: string | null = null;
    for (const match of text.matchAll(pattern)) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed)) {
        value = parsed;
        unit = match[2] ? match[2].trim() : null;
      }
    }
    return {
      value,
      unit,
      samples: value === null ? [] : [value],
      collector: "ntpo stdout metric parser v1",
    };
  };

  const parseMetric = (stdout: string, metricKey: string): number | null =>
    parseTextMetric(stdout, metricKey).value;

  const extractStepMetric = (
    step: ChainStepState | null,
    metricKey: string,
    facts: Pick<RunFacts, "metricUnit" | "samples">,
  ): MetricSampleStats => {
    if (!step) {
      return {
        value: null,
        unit: null,
        samples: [],
        stdDev: null,
        collector: "ntpo stdout metric parser v1",
      };
    }
    if (step.samplesJsonl != null || (facts.samples ?? 1) > 1) {
      const invalid = {
        value: null,
        unit: null,
        samples: [],
        stdDev: null,
        collector: "ntpo incomplete or incompatible repetitions",
      };
      const lines = (step.samplesJsonl ?? "").split("\n");
      if (lines.at(-1) === "") lines.pop();
      if (!lines.length || (facts.samples !== undefined && lines.length !== facts.samples))
        return invalid;
      const collected: number[] = [];
      let usedJson = false;
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) return invalid;
        try {
          const json = line.startsWith("{");
          const hit = json
            ? extractJsonEntry(JSON.parse(line), metricKey)
            : parseTextMetric(line, metricKey);
          if (
            !hit ||
            hit.value === null ||
            (hit.unit && hit.unit.trim().toLowerCase() !== facts.metricUnit.trim().toLowerCase())
          )
            return invalid;
          usedJson = usedJson || json;
          collected.push(...(hit.samples.length ? hit.samples : [hit.value]));
        } catch {
          return invalid;
        }
      }
      const { mean, stdDev } = summarizeNumbers(collected);
      if (mean === null || !Number.isFinite(mean)) return invalid;
      return {
        value: mean,
        unit: facts.metricUnit,
        samples: collected,
        stdDev,
        collector: usedJson
          ? "ntpo multi-sample json collector v2"
          : "ntpo multi-sample stdout collector v2",
      };
    }
    if (step.metricsJson) {
      try {
        const parsed = extractJsonEntry(JSON.parse(step.metricsJson), metricKey);
        if (parsed && parsed.value !== null) {
          const { mean, stdDev } = summarizeNumbers(parsed.samples);
          return {
            value: mean ?? parsed.value,
            unit: parsed.unit,
            samples: parsed.samples,
            stdDev,
            collector: "ntpo json file collector v2",
          };
        }
      } catch {
        // Fall through to stdout / metricLines.
      }
    }
    const textSource = step.metricLines ? step.metricLines + "\n" + step.stdout : step.stdout;
    const hit = parseTextMetric(textSource, metricKey);
    const { mean, stdDev } = summarizeNumbers(hit.samples);
    return {
      value: mean ?? hit.value,
      unit: hit.unit,
      samples: hit.samples,
      stdDev,
      collector: hit.collector,
    };
  };

  const extractSecondaryMetrics = (
    baseStep: ChainStepState | null,
    condStep: ChainStepState | null,
    primaryKey: string,
    facts: Pick<RunFacts, "metricUnit" | "samples">,
  ) => collectSecondaryMetrics(baseStep, condStep, primaryKey, facts, extractStepMetric);

  const outcomeOf = (status: ChainStatus): RunOutcome => {
    if (!status.present) return "unknown";
    if (status.alive) return "running";
    if (status.cancelled && !status.done) return "stopped";
    if (!status.done) return "unknown";
    const base = status.steps[1];
    const cond = status.steps[2];
    if (status.cancelled && (!cond || cond.code === null)) return "stopped";
    return base?.code === 0 && cond?.code === 0 ? "completed" : "failed";
  };

  const lastCpu = (status: ChainStatus) =>
    [status.steps[3], status.steps[2], status.steps[1]].find(
      (step): step is ChainStepState => step !== null && step.cpuMs !== null,
    )?.cpuMs ?? 0;

  // Welch standard error of the mean difference. Only repeated measurements carry variance.
  const standardError = (
    samples: number,
    baseline: MetricSampleStats | undefined,
    condition: MetricSampleStats | undefined,
  ): number | null => {
    if (samples < 2 || !baseline || !condition) return null;
    const n1 = baseline.samples.length;
    const n2 = condition.samples.length;
    const s1 = baseline.stdDev;
    const s2 = condition.stdDev;
    if (s1 === null || s2 === null || n1 < 2 || n2 < 2) return null;
    const se = Math.sqrt((s1 * s1) / n1 + (s2 * s2) / n2);
    return Number.isFinite(se) && se > 0 ? se : null;
  };

  const withinNoise = (baseline: number, condition: number, se: number | null) =>
    se !== null && Math.abs(condition - baseline) < 1.96 * se;

  const judge = (
    direction: RunFacts["metricDirection"],
    baseline: number | null,
    condition: number | null,
    se: number | null,
  ): StudyMaterial["proposedAssessment"] => {
    if (baseline === null || condition === null) return "unassessed";
    if (rounded(baseline) === rounded(condition) || withinNoise(baseline, condition, se))
      return "inconclusive";
    const better = direction === "lower_is_better" ? condition < baseline : condition > baseline;
    return better ? "supported" : "contradicted";
  };

  const evaluateRun = (facts: RunFacts, status: ChainStatus, metricKey: string): RunEvaluation => {
    const outcome = outcomeOf(status);
    const baselineStats = extractStepMetric(status.steps[1], metricKey, facts);
    const conditionStats = extractStepMetric(status.steps[2], metricKey, facts);
    const followUpStats = extractStepMetric(status.steps[3], metricKey, facts);
    const baseline = baselineStats.value;
    const condition = conditionStats.value;
    const followUp = followUpStats.value;
    const baselineUnit = baselineStats.unit ?? facts.metricUnit;
    const conditionUnit = conditionStats.unit ?? facts.metricUnit;
    const unitsMatch =
      baseline !== null &&
      condition !== null &&
      baselineUnit.toLowerCase() === conditionUnit.toLowerCase();
    const spent = lastCpu(status);
    const overrun =
      status.overrunAt !== null || (facts.budgetUnit === "cpu_ms" && spent > facts.reserved);
    const executionStatus: CheckResult["status"] =
      outcome === "completed" ? "passed" : outcome === "failed" ? "failed" : "missing";
    const checks: CheckResult[] = [
      { name: "execution_evidence", status: executionStatus, source: "ev-execution" },
      {
        name: "baseline_present",
        status: baseline === null ? "missing" : "passed",
        source: "ev-baseline",
      },
      {
        name: "metric_present",
        status: condition === null ? "missing" : "passed",
        source: "ev-condition",
      },
      {
        name: "units_comparable",
        status:
          baseline === null || condition === null ? "missing" : unitsMatch ? "passed" : "failed",
        source: "ev-condition",
      },
      {
        name: "within_budget",
        status: overrun ? "failed" : "passed",
        source: "ev-budget",
      },
    ];
    if (facts.hasFollowUp) {
      const step = status.steps[3];
      checks.push({
        name: "follow_up_metric",
        status:
          followUp !== null
            ? "passed"
            : step && step.code !== null && step.code !== 0
              ? "failed"
              : "missing",
        source: "ev-followup",
      });
    }
    const secondaryMetrics = extractSecondaryMetrics(
      status.steps[1],
      status.steps[2],
      metricKey,
      facts,
    );
    const violated = secondaryMetrics.filter((m) => m.guardrail?.passed === false);
    if (violated.length > 0)
      checks.push({
        name: "guardrail_passed",
        status: violated.some((m) => m.condition !== null) ? "failed" : "missing",
        source: "ev-condition",
      });
    const exitCode = status.steps[2]?.code ?? status.steps[1]?.code ?? null;
    const assessment =
      outcome === "completed" && unitsMatch
        ? judge(
            facts.metricDirection,
            baseline,
            condition,
            standardError(facts.samples ?? 1, baselineStats, conditionStats),
          )
        : outcome === "completed" && baseline !== null && condition !== null && !unitsMatch
          ? "inconclusive"
          : "unassessed";
    return {
      outcome,
      baseline,
      condition,
      followUp,
      baselineUnit,
      conditionUnit,
      baselineStats,
      conditionStats,
      ...(secondaryMetrics.length > 0 ? { secondaryMetrics } : {}),
      spent,
      overrun,
      checks,
      assessment: violated.length > 0 && assessment === "supported" ? "inconclusive" : assessment,
      exitCode,
    };
  };

  const clean = (value: string, fallback: string) => {
    const text = value
      .replace(/[\p{Cc}\p{Cf}<>]+/gu, " ")
      .replace(/\s+/gu, " ")
      .trim()
      .slice(0, 1000);
    return text === "" ? fallback : text;
  };

  const stepText = (label: string, step: ChainStepState | null) =>
    step
      ? clean(
          label +
            " · exit " +
            (step.code ?? "running") +
            " · " +
            (step.wallMs ?? "?") +
            " ms · stdout: " +
            step.stdout.slice(-600) +
            (step.stderr ? " · stderr: " + step.stderr.slice(-200) : ""),
          label,
        )
      : null;

  // Six decimals would print a real difference in a tiny metric as zero.
  const shownDelta = (delta: number) =>
    Number(Math.abs(delta) < 0.001 ? delta.toPrecision(4) : delta.toFixed(6));

  const buildMaterial = (
    facts: RunFacts,
    status: ChainStatus,
    evaluation: RunEvaluation,
    next: string,
  ): { material: StudyMaterial; evidence: Array<{ id: string; text: string }> } => {
    const evidence: Array<{ id: string; text: string }> = [];
    const sources: StudyMaterial["sources"][number][] = [];
    const add = (id: string, name: string, text: string | null) => {
      if (text === null) {
        sources.push({
          id,
          attempt: facts.attemptId,
          digest: digest(id),
          name,
          availability: "missing",
        });
        return;
      }
      evidence.push({ id, text });
      sources.push({
        id,
        attempt: facts.attemptId,
        digest: digest(text),
        name,
        availability: "available",
      });
    };
    const copy = copyOf(facts.locale);
    const outcomeText = copy.outcome[evaluation.outcome];
    add(
      "ev-execution",
      copy.evidenceExecution,
      clean(
        facts.targetLabel +
          " · " +
          outcomeText +
          " · exit " +
          [1, 2, 3].map((n) => status.steps[n as 1 | 2 | 3]?.code ?? "-").join("/") +
          " · " +
          facts.placementReason,
        "execution",
      ),
    );
    add("ev-baseline", copy.evidenceBaseline, stepText("baseline", status.steps[1]));
    add("ev-condition", copy.evidenceCondition, stepText(facts.conditionLabel, status.steps[2]));
    add(
      "ev-budget",
      copy.evidenceBudget,
      clean(
        copy.budgetText(evaluation.spent, facts.reserved, facts.budgetUnit, evaluation.overrun),
        "budget",
      ),
    );
    if (facts.hasFollowUp)
      add(
        "ev-followup",
        copy.evidenceFollowUp,
        stepText("follow-up", status.steps[3]) ??
          (status.followUpSkipped ? clean(copy.skipped(status.followUpSkipped), "skipped") : null),
      );
    const inputVersion =
      facts.workspaceMode === "worktree"
        ? "isolated git worktree"
        : facts.workspaceMode === "project_cwd"
          ? "project working directory"
          : facts.workspaceMode === "ssh_remote"
            ? "ssh remote workspace"
            : "isolated empty workspace";
    const unitsComparable =
      evaluation.checks.find((c) => c.name === "units_comparable")?.status === "passed";
    const sharedEvaluator =
      evaluation.conditionStats?.collector ??
      evaluation.baselineStats?.collector ??
      "ntpo stdout metric parser v1";
    const measure = (
      condition: string,
      value: number | null,
      unit: string,
      source: string,
      stats: MetricSampleStats | undefined,
    ) => ({
      condition,
      metric: facts.metric,
      // A program prints its own unit, and report text rejects control characters and brackets.
      unit: clean(unit, "unit"),
      value,
      evaluator: sharedEvaluator,
      inputVersion,
      codeVersion: "recipe " + facts.recipeDigest.slice(0, 16),
      source,
      ...(stats && stats.samples.length > 0
        ? {
            stdDev: finiteOrNull(stats.stdDev),
            sampleCount: stats.samples.length,
            samples: stats.samples.slice(0, 20),
          }
        : {}),
    });
    const secondaryMetrics = evaluation.secondaryMetrics ?? [];
    // Report text cannot contain angle brackets, so limits use the single-character signs.
    const violated = secondaryMetrics.flatMap((m) =>
      m.guardrail?.passed === false
        ? [
            copy.guardrailItem(
              m.metric,
              m.condition,
              (m.guardrail.operator === ">=" ? "≥ " : "≤ ") +
                m.guardrail.threshold +
                (m.unit ? " " + m.unit : ""),
            ),
          ]
        : [],
    );
    const failedChecks = evaluation.checks
      .filter((c) => c.status !== "passed")
      .map((c) => copy.check[c.name]);
    const execution: StudyMaterial["execution"] =
      evaluation.outcome === "completed"
        ? "completed"
        : evaluation.outcome === "failed" || evaluation.outcome === "stopped"
          ? "failed"
          : "unknown";
    const delta =
      evaluation.baseline !== null && evaluation.condition !== null
        ? rounded(evaluation.condition) === rounded(evaluation.baseline)
          ? 0
          : evaluation.condition - evaluation.baseline
        : null;
    const interpretation =
      evaluation.outcome !== "completed"
        ? copy.noConclusion(outcomeText)
        : delta === null || evaluation.baseline === null || evaluation.condition === null
          ? copy.metricMissing
          : copy.interpretation(
              evaluation.baseline,
              facts.conditionLabel,
              evaluation.condition,
              facts.metricUnit,
              shownDelta(delta),
            );
    const se = standardError(
      facts.samples ?? 1,
      evaluation.baselineStats,
      evaluation.conditionStats,
    );
    const noisy =
      evaluation.assessment === "inconclusive" &&
      evaluation.baseline !== null &&
      evaluation.condition !== null &&
      se !== null &&
      withinNoise(evaluation.baseline, evaluation.condition, se);
    const limitation = [
      copy.enforcement,
      violated.length > 0 ? copy.guardrailFailed(violated.join(", ")) : null,
      noisy && delta !== null
        ? copy.withinNoise(shownDelta(delta), Number(se.toPrecision(3)))
        : null,
      facts.workspaceMode === "worktree" && status.sourceDirty
        ? copy.worktreeDirty(status.sourceDirty)
        : null,
      facts.purpose === "replication" ? copy.replicationRequested : copy.replicationNotRun,
      failedChecks.length > 0 ? copy.checksNotPassed(failedChecks.join(", ")) : null,
      status.followUpSkipped ? copy.skipped(status.followUpSkipped) : null,
      copy.separateStates,
    ]
      .filter((x): x is string => x !== null)
      .join(" · ");
    const material: StudyMaterial = {
      schema: 1,
      synthetic: false,
      question: clean(facts.hypothesis, "hypothesis"),
      execution,
      interpretation: clean(interpretation, "interpretation"),
      changes: clean(
        copy.changes(facts.conditionLabel, evaluation.followUp, facts.metricUnit),
        "changes",
      ),
      limitation: clean(limitation, "limitation"),
      next: clean(next, "next"),
      proposedAssessment: evaluation.assessment,
      replication: facts.purpose === "replication" ? "requested" : "not_requested",
      comparison: {
        compatible:
          evaluation.baseline !== null && evaluation.condition !== null && unitsComparable,
        explanation: clean(copy.comparison(facts.metricUnit), "comparison"),
        baseline: measure(
          "baseline",
          evaluation.baseline,
          evaluation.baselineUnit ?? facts.metricUnit,
          "ev-baseline",
          evaluation.baselineStats,
        ),
        condition: measure(
          facts.conditionLabel,
          evaluation.condition,
          evaluation.conditionUnit ?? facts.metricUnit,
          "ev-condition",
          evaluation.conditionStats,
        ),
      },
      checks: evaluation.checks.map((c) => ({
        name: copy.check[c.name],
        evaluator: "ntpo automatic study check v1",
        status: c.status,
        source: c.source,
      })),
      sources,
      ...(secondaryMetrics.length > 0 ? { secondaryMetrics } : {}),
    };
    return { material, evidence };
  };
  return {
    parseMetric,
    outcomeOf,
    evaluateRun,
    buildMaterial,
    extractStepMetric,
    extractSecondaryMetrics,
  };
};

export const {
  parseMetric,
  outcomeOf,
  evaluateRun,
  buildMaterial,
  extractStepMetric,
  extractSecondaryMetrics,
} = studyChecksKit(studyCopy, sha256Hex);
