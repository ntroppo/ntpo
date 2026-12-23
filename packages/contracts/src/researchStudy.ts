import * as Schema from "effect/Schema";
import { ProjectId, PositiveInt } from "./baseSchemas.ts";
import { Sha256Hex } from "./research.ts";

export const StudyText = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(1024),
  Schema.isPattern(/^[^<>\p{Cc}\p{Cf}]+$/u),
);
export const StudyKey = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,127}$/u),
);
const evidenceId = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/u));
const evidenceKey = Schema.Struct({ id: evidenceId, attempt: StudyKey, digest: Sha256Hex });
export const StudyRead = Schema.Struct({
  schema: Schema.Literal(1),
  projectId: ProjectId,
  shellDigest: Sha256Hex,
  evidence: Schema.optionalKey(Schema.Struct({ ...evidenceKey.fields, reportDigest: Sha256Hex })),
});
const source = Schema.Struct({
  ...evidenceKey.fields,
  name: StudyText,
  availability: Schema.Literals(["available", "missing", "redacted"]),
});
const measure = Schema.Struct({
  condition: StudyText,
  metric: StudyText,
  unit: StudyText,
  value: Schema.NullOr(Schema.Finite),
  evaluator: StudyText,
  inputVersion: StudyText,
  codeVersion: StudyText,
  source: StudyKey,
});
export const StudyMaterial = Schema.Struct({
  schema: Schema.Literal(1),
  synthetic: Schema.Boolean,
  question: StudyText,
  execution: Schema.Literals(["not_started", "unknown", "completed", "failed"]),
  interpretation: StudyText,
  changes: StudyText,
  limitation: StudyText,
  next: StudyText,
  proposedAssessment: Schema.Literals(["unassessed", "inconclusive", "supported", "contradicted"]),
  replication: Schema.Literals(["not_requested", "requested"]),
  comparison: Schema.Struct({
    compatible: Schema.Boolean,
    explanation: StudyText,
    baseline: Schema.NullOr(measure),
    condition: Schema.NullOr(measure),
  }),
  checks: Schema.Array(
    Schema.Struct({
      name: StudyText,
      evaluator: StudyText,
      status: Schema.Literals(["passed", "failed", "missing"]),
      source: Schema.NullOr(StudyKey),
    }),
  ).check(Schema.isMaxLength(24)),
  sources: Schema.Array(source).check(Schema.isMaxLength(24)),
});
export type StudyMaterial = typeof StudyMaterial.Type;

export const StudyView = Schema.Struct({
  material: StudyMaterial,
  digest: Sha256Hex,
  comparable: Schema.Boolean,
  assessment: StudyMaterial.fields.proposedAssessment,
  history: Schema.Array(Schema.Struct({ version: PositiveInt, shellDigest: Sha256Hex })).check(
    Schema.isMaxLength(64),
  ),
  evidenceText: Schema.NullOr(StudyText),
  proposal: Schema.Struct({
    previous: Schema.NullOr(
      Schema.Struct({
        direction: Schema.Int,
        directionDigest: Sha256Hex,
        evaluation: StudyText,
        evaluationRevision: PositiveInt,
      }),
    ),
    revision: PositiveInt,
    target: StudyKey,
    generation: PositiveInt,
    enrollment: Sha256Hex,
    project: ProjectId,
    account: StudyKey,
    recipe: Sha256Hex,
    digest: Sha256Hex,
    purpose: Schema.Literals(["exploration", "replication"]),
    unit: Schema.Literals(["cpu_ms", "usd_micros", "eur_micros"]),
    ceiling: Schema.Int,
    expires: Schema.Int,
    direction: Schema.Int,
    evaluation: StudyText,
    evaluationRevision: PositiveInt,
    directionDigest: Sha256Hex,
    decision: StudyKey,
    validFrom: Schema.Int,
    accounting: Schema.NullOr(StudyKey),
    policy: Schema.NullOr(StudyKey),
  }),
});
export type StudyView = typeof StudyView.Type;
