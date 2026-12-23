import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  NonNegativeInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ResearchCardId, ResearchDecisionId, ResearchOptionId, Sha256Hex } from "./research.ts";

export const ResearchGateCheckId = TrimmedNonEmptyString.check(Schema.isMaxLength(128)).pipe(
  Schema.brand("ResearchGateCheckId"),
);
export type ResearchGateCheckId = typeof ResearchGateCheckId.Type;

export {
  ResearchApprovalOperation,
  ResearchApprovalOperations,
} from "./researchApprovalOperations.ts";
import {
  ResearchApprovalOperation,
  ResearchApprovalOperations,
} from "./researchApprovalOperations.ts";
export const ResearchGateSubject = Schema.Union([
  ResearchApprovalOperation,
  Schema.Struct({ type: Schema.Literal("approval"), operations: ResearchApprovalOperations }),
  Schema.Struct({
    type: Schema.Literal("proposal"),
    cardId: ResearchCardId,
    optionId: ResearchOptionId,
  }),
]);
export type ResearchGateSubject = typeof ResearchGateSubject.Type;

export const ResearchGateResult = Schema.Literals(["aligned", "conflict", "unverified"]);
export type ResearchGateResult = typeof ResearchGateResult.Type;

export const ResearchGateBasis = Schema.Literals([
  "path_glob",
  "command_text",
  "command_flag",
  "statement",
  "free_text",
  "not_applicable",
  "unsupported_path",
]);
export type ResearchGateBasis = typeof ResearchGateBasis.Type;

export const ResearchGateFinding = Schema.Struct({
  decisionId: ResearchDecisionId,
  ruleIndex: Schema.NullOr(NonNegativeInt),
  result: ResearchGateResult,
  basis: ResearchGateBasis,
  detail: Schema.String,
});
export type ResearchGateFinding = typeof ResearchGateFinding.Type;

export const ResearchGateOverride = Schema.Struct({
  confirmedAt: IsoDateTime,
  reason: TrimmedNonEmptyString.check(Schema.isMaxLength(2000)),
});

export const ResearchGateCheck = Schema.Struct({
  id: ResearchGateCheckId,
  projectId: ProjectId,
  threadId: Schema.NullOr(ThreadId),
  subject: ResearchGateSubject,
  subjectSha256: Sha256Hex,
  compassRevision: NonNegativeInt,
  verdict: ResearchGateResult,
  findings: Schema.Array(ResearchGateFinding),
  state: Schema.Literals(["checked", "awaiting_second_confirmation", "overridden"]),
  confirmationId: Schema.NullOr(TrimmedNonEmptyString),
  overrideRequestedAt: Schema.NullOr(IsoDateTime),
  override: Schema.NullOr(ResearchGateOverride),
  checkedAt: IsoDateTime,
});
export type ResearchGateCheck = typeof ResearchGateCheck.Type;
