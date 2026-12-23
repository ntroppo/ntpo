import {
  ResearchDecisionCard,
  ResearchDecisionOptions,
  ResearchError,
  ResearchEvidenceSource,
  ResearchGateCheck,
  ResearchGateFinding,
  ResearchGateSubject,
  ResearchLockRules,
  ResearchLockedDecision,
  ResearchObservedEvidence,
  type ProjectId,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { randomUuidV4 } from "@ntpo/shared/randomUuid";

export const isResearchError = Schema.is(ResearchError);

export const storageError = (cause: unknown) =>
  new ResearchError({
    reason: "storage",
    message: cause instanceof Error ? cause.message : "Research storage failed.",
  });

export const notFound = (message: string) => new ResearchError({ reason: "not_found", message });
export const invalid = (message: string) => new ResearchError({ reason: "invalid", message });
export const stateConflict = (message: string) =>
  new ResearchError({ reason: "state_conflict", message });

export const nowIso = Effect.map(DateTime.now, DateTime.formatIso);
export const newResearchId = (prefix: string) =>
  Effect.map(randomUuidV4, (uuid) => `${prefix}_${uuid}`);

const NullableString = Schema.NullOr(Schema.String);

export const CompassRow = Schema.Struct({
  revision: Schema.Number,
  goal: Schema.String,
  constraintsJson: Schema.fromJsonString(Schema.Array(Schema.String)),
  directionContextEnabled: Schema.Number,
  updatedAt: Schema.String,
});

export const DecisionChoice = Schema.Struct({
  optionId: Schema.NullOr(Schema.String),
  label: Schema.String,
  rationale: Schema.String,
  proposedBy: Schema.Literals(["agent", "user"]),
});

export const DecisionRow = Schema.Struct({
  decisionId: Schema.String,
  projectId: Schema.String,
  cardId: NullableString,
  threadId: NullableString,
  question: Schema.String,
  choiceJson: Schema.fromJsonString(DecisionChoice),
  rulesJson: Schema.fromJsonString(ResearchLockRules),
  status: Schema.String,
  lockedAt: Schema.String,
  withdrawnAt: NullableString,
});

export const decisionColumns = `decision_id AS "decisionId", project_id AS "projectId",
  card_id AS "cardId", thread_id AS "threadId", question, choice_json AS "choiceJson",
  rules_json AS "rulesJson", status, locked_at AS "lockedAt", withdrawn_at AS "withdrawnAt"`;

const decodeLockedDecision = Schema.decodeUnknownEffect(ResearchLockedDecision);
export const toLockedDecision = (row: typeof DecisionRow.Type) =>
  decodeLockedDecision({
    kind: "user_decision",
    id: row.decisionId,
    projectId: row.projectId,
    cardId: row.cardId,
    threadId: row.threadId,
    question: row.question,
    choice: row.choiceJson,
    rules: row.rulesJson,
    status: row.status,
    lockedAt: row.lockedAt,
    withdrawnAt: row.withdrawnAt,
  }).pipe(Effect.mapError(storageError));

export const CardRow = Schema.Struct({
  cardId: Schema.String,
  projectId: Schema.String,
  threadId: NullableString,
  author: Schema.String,
  sourceMessageId: NullableString,
  blockSha256: NullableString,
  kind: Schema.String,
  question: Schema.String,
  optionsJson: Schema.fromJsonString(ResearchDecisionOptions),
  status: Schema.String,
  inboxState: Schema.String,
  lockedDecisionId: NullableString,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

export const cardColumns = `card_id AS "cardId", project_id AS "projectId", thread_id AS "threadId",
  author, source_message_id AS "sourceMessageId", block_sha256 AS "blockSha256", kind, question,
  options_json AS "optionsJson", status, inbox_state AS "inboxState",
  locked_decision_id AS "lockedDecisionId", created_at AS "createdAt", updated_at AS "updatedAt"`;

const decodeCard = Schema.decodeUnknownEffect(ResearchDecisionCard);
export const toCard = (row: typeof CardRow.Type) =>
  decodeCard({
    id: row.cardId,
    projectId: row.projectId,
    threadId: row.threadId,
    kind: row.kind,
    question: row.question,
    options: row.optionsJson,
    status: row.status,
    inbox: row.inboxState,
    lockedDecisionId: row.lockedDecisionId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    author: row.author,
    ...(row.author === "agent"
      ? {
          source: {
            threadId: row.threadId,
            messageId: row.sourceMessageId,
            blockSha256: row.blockSha256,
          },
        }
      : {}),
  }).pipe(Effect.mapError(storageError));

export const EvidenceRow = Schema.Struct({
  evidenceId: Schema.String,
  projectId: Schema.String,
  threadId: NullableString,
  sourceJson: Schema.fromJsonString(ResearchEvidenceSource),
  note: Schema.String,
  recordedAt: Schema.String,
});

export const evidenceColumns = `evidence_id AS "evidenceId", project_id AS "projectId",
  thread_id AS "threadId", source_json AS "sourceJson", note, recorded_at AS "recordedAt"`;

const decodeEvidence = Schema.decodeUnknownEffect(ResearchObservedEvidence);
export const toEvidence = (row: typeof EvidenceRow.Type) =>
  decodeEvidence({
    kind: "observed",
    id: row.evidenceId,
    projectId: row.projectId,
    threadId: row.threadId,
    source: row.sourceJson,
    note: row.note,
    recordedAt: row.recordedAt,
  }).pipe(Effect.mapError(storageError));

export const GateRow = Schema.Struct({
  checkId: Schema.String,
  projectId: Schema.String,
  threadId: NullableString,
  subjectJson: Schema.fromJsonString(ResearchGateSubject),
  subjectSha256: Schema.String,
  compassRevision: Schema.Number,
  verdict: Schema.String,
  findingsJson: Schema.fromJsonString(Schema.Array(ResearchGateFinding)),
  state: Schema.String,
  confirmationId: NullableString,
  overrideRequestedAt: NullableString,
  overrideReason: NullableString,
  overriddenAt: NullableString,
  checkedAt: Schema.String,
});

export const gateColumns = `check_id AS "checkId", project_id AS "projectId", thread_id AS "threadId",
  subject_json AS "subjectJson", subject_sha256 AS "subjectSha256",
  compass_revision AS "compassRevision", verdict, findings_json AS "findingsJson", state,
  confirmation_id AS "confirmationId", override_requested_at AS "overrideRequestedAt",
  override_reason AS "overrideReason", overridden_at AS "overriddenAt", checked_at AS "checkedAt"`;

const decodeGate = Schema.decodeUnknownEffect(ResearchGateCheck);
export const toGateCheck = (row: typeof GateRow.Type) =>
  decodeGate({
    id: row.checkId,
    projectId: row.projectId,
    threadId: row.threadId,
    subject: row.subjectJson,
    subjectSha256: row.subjectSha256,
    compassRevision: row.compassRevision,
    verdict: row.verdict,
    findings: row.findingsJson,
    state: row.state,
    confirmationId: row.state === "awaiting_second_confirmation" ? row.confirmationId : null,
    overrideRequestedAt: row.overrideRequestedAt,
    override:
      row.overrideReason !== null && row.overriddenAt !== null
        ? { confirmedAt: row.overriddenAt, reason: row.overrideReason }
        : null,
    checkedAt: row.checkedAt,
  }).pipe(Effect.mapError(storageError));

export const decodeRows = <S extends Schema.Top>(schema: S) => {
  const decode = Schema.decodeUnknownEffect(Schema.Array(schema));
  return (rows: unknown) => decode(rows).pipe(Effect.mapError(storageError));
};

export const encodeJson = <S extends Schema.Top>(schema: S, value: S["Type"]) =>
  Schema.encodeEffect(Schema.fromJsonString(schema))(value).pipe(Effect.mapError(storageError));

export type ResearchProjectRef = { readonly projectId: ProjectId };

export const decodeCompassRows = decodeRows(CompassRow);
export const decodeDecisionRows = decodeRows(DecisionRow);
export const decodeCardRows = decodeRows(CardRow);
export const decodeEvidenceRows = decodeRows(EvidenceRow);
export const decodeGateRows = decodeRows(GateRow);
