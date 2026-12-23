import { ResearchQuestionV2Kind, ResearchQuestionV2Option, StudyMaterial } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { parseStatus, type ChainStatus } from "./chainScript.ts";
import { decideNext, type NextDecision } from "./nextDecision.ts";
import { REMOTE_JUDGE_SCRIPT } from "./remoteJudgeScript.ts";
import { buildMaterial, evaluateRun, type RunEvaluation, type RunFacts } from "./studyChecks.ts";

export const VERDICT_FORMAT = "ntpo-study-verdict-v1";

export interface JudgeInput {
  readonly epoch: number;
  readonly metricKey: string;
  readonly facts: RunFacts;
  readonly runTargetId: string;
  readonly conditionCommand: string;
  readonly available: number;
  readonly otherTarget: { readonly id: string; readonly label: string } | null;
}

export interface Verdict {
  readonly format: typeof VERDICT_FORMAT;
  readonly epoch: number;
  readonly decidedAt: number;
  readonly status: ChainStatus;
  readonly evaluation: RunEvaluation;
  readonly decision: NextDecision;
  readonly material: StudyMaterial;
  readonly evidence: ReadonlyArray<{ readonly id: string; readonly text: string }>;
}

export const ledgerCharge = (unit: string, spent: number, reserved: number) =>
  unit === "cpu_ms" ? Math.min(spent, reserved) : reserved;

interface JudgeDeps {
  readonly parse: (output: string) => ChainStatus | null;
  readonly evaluate: typeof evaluateRun;
  readonly material: typeof buildMaterial;
  readonly decide: typeof decideNext;
  readonly charge: typeof ledgerCharge;
}

export const judgeKit =
  (deps: JudgeDeps) =>
  (input: JudgeInput, statusText: string, now: number): Verdict | null => {
    const parsed = deps.parse(statusText);
    if (!parsed || !parsed.present) return null;
    const status = { ...parsed, alive: false, done: true, verdict: null };
    const evaluation = deps.evaluate(input.facts, status, input.metricKey);
    const reserved = input.facts.reserved;
    const remaining =
      input.available + reserved - deps.charge(input.facts.budgetUnit, evaluation.spent, reserved);
    const decision = deps.decide({
      locale: input.facts.locale,
      runTargetId: input.runTargetId,
      conditionLabel: input.facts.conditionLabel,
      conditionCommand: input.conditionCommand,
      reserved,
      remaining,
      unit: input.facts.budgetUnit,
      currentSamples: input.facts.samples ?? 1,
      otherTarget: input.otherTarget,
      evaluation,
    });
    const built = deps.material(input.facts, status, evaluation, decision.reportNext);
    return {
      format: "ntpo-study-verdict-v1",
      epoch: input.epoch,
      decidedAt: now,
      status,
      evaluation,
      decision,
      material: built.material,
      evidence: built.evidence,
    };
  };

export const judgeHere = judgeKit({
  parse: parseStatus,
  evaluate: evaluateRun,
  material: buildMaterial,
  decide: decideNext,
  charge: ledgerCharge,
});

export const judgeProgram = () => REMOTE_JUDGE_SCRIPT;

const StepState = Schema.NullOr(
  Schema.Struct({
    code: Schema.NullOr(Schema.Number),
    wallMs: Schema.NullOr(Schema.Number),
    cpuMs: Schema.NullOr(Schema.Number),
    stdout: Schema.String,
    stderr: Schema.String,
    started: Schema.Boolean,
    metricsJson: Schema.optionalKey(Schema.String),
    metricLines: Schema.optionalKey(Schema.String),
    samplesJsonl: Schema.optionalKey(Schema.String),
  }),
);

const MetricSampleStatsSchema = Schema.Struct({
  value: Schema.NullOr(Schema.Number),
  unit: Schema.NullOr(Schema.String),
  samples: Schema.Array(Schema.Number),
  stdDev: Schema.NullOr(Schema.Number),
  collector: Schema.String,
});

const CheckCode = Schema.Literals([
  "execution_evidence",
  "baseline_present",
  "metric_present",
  "units_comparable",
  "within_budget",
  "follow_up_metric",
  "guardrail_passed",
]);

const VerdictSchema = Schema.Struct({
  format: Schema.Literal(VERDICT_FORMAT),
  epoch: Schema.Number,
  decidedAt: Schema.Number,
  status: Schema.Struct({
    present: Schema.Boolean,
    alive: Schema.Boolean,
    done: Schema.Boolean,
    cancelled: Schema.Boolean,
    overrunAt: Schema.NullOr(Schema.Number),
    followUpSkipped: Schema.NullOr(Schema.String),
    boot: Schema.NullOr(Schema.String),
    judged: Schema.Boolean,
    verdict: Schema.Null,
    steps: Schema.Struct({ 1: StepState, 2: StepState, 3: StepState }),
  }),
  evaluation: Schema.Struct({
    outcome: Schema.Literals(["running", "unknown", "completed", "failed", "stopped"]),
    baseline: Schema.NullOr(Schema.Number),
    condition: Schema.NullOr(Schema.Number),
    followUp: Schema.NullOr(Schema.Number),
    baselineUnit: Schema.optionalKey(Schema.NullOr(Schema.String)),
    conditionUnit: Schema.optionalKey(Schema.NullOr(Schema.String)),
    baselineStats: Schema.optionalKey(MetricSampleStatsSchema),
    conditionStats: Schema.optionalKey(MetricSampleStatsSchema),
    spent: Schema.Number,
    overrun: Schema.Boolean,
    checks: Schema.Array(
      Schema.Struct({
        name: CheckCode,
        status: Schema.Literals(["passed", "failed", "missing"]),
        source: Schema.String,
      }),
    ),
    assessment: StudyMaterial.fields.proposedAssessment,
    exitCode: Schema.NullOr(Schema.Number),
  }),
  decision: Schema.Struct({
    kind: ResearchQuestionV2Kind,
    question: Schema.String,
    summary: Schema.String,
    options: Schema.Array(ResearchQuestionV2Option),
    reportNext: Schema.String,
  }),
  material: StudyMaterial,
  evidence: Schema.Array(Schema.Struct({ id: Schema.String, text: Schema.String })),
});

export const decodeVerdict = Schema.decodeUnknownEffect(Schema.fromJsonString(VerdictSchema));
