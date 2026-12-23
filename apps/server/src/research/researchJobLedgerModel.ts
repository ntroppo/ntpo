import { ProjectId, Sha256Hex } from "@ntpo/contracts";
import * as Schema from "effect/Schema";

const Key = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_.:-]{1,128}$/u));
export const LedgerScope = Schema.Struct({
  projectId: ProjectId,
  authorityId: Key.pipe(Schema.brand("ResearchAuthorityId")),
});
export const Unit = Schema.Literals(["cpu_ms", "usd_micros", "eur_micros"]);
export const Quantity = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const Funding = Schema.Struct({ unit: Unit, capacity: Quantity });
export const JobIntent = Schema.Struct({
  version: Schema.Literal(1),
  targetId: Key.pipe(Schema.brand("ResearchTargetId")),
  recipeDigest: Sha256Hex,
  parameters: Schema.Array(Schema.String.check(Schema.isMaxLength(1024))).check(
    Schema.isMaxLength(64),
  ),
  unit: Unit,
  amount: Quantity,
});
export const OperationKey = Key.pipe(Schema.brand("ResearchJobOperationKey"));
export const AdmissionReceipt = Schema.Struct({
  version: Schema.Literal(1),
  ...LedgerScope.fields,
  operationKey: OperationKey,
  jobId: Key.pipe(Schema.brand("ResearchJobId")),
  attemptId: Key.pipe(Schema.brand("ResearchJobAttemptId")),
  dispatchId: Key.pipe(Schema.brand("ResearchJobDispatchId")),
  targetId: JobIntent.fields.targetId,
  digest: Sha256Hex,
});
export type AdmissionReceipt = typeof AdmissionReceipt.Type;
export const Observation = Schema.Struct({
  binding: AdmissionReceipt,
  receiptKey: Key,
  sequence: Quantity.check(Schema.isGreaterThan(0)),
  kind: Schema.Literals(["running", "meter", "never_started", "stopped", "completed"]),
  unit: Unit,
  cumulative: Quantity,
  proofDigest: Sha256Hex,
});
export type Observation = typeof Observation.Type;
export type AttemptState =
  | "queued"
  | "running"
  | "unknown"
  | "cancel_requested"
  | "never_started"
  | "stopped"
  | "completed";

export interface AttemptSnapshot {
  readonly state: AttemptState;
  readonly spent: number;
  readonly amount: number;
  readonly sequence: number;
  readonly witnessedStart: number;
  readonly claimed: number;
}

export const isTerminal = (state: AttemptState) =>
  state === "never_started" || state === "completed" || state === "stopped";

export function observedState(current: AttemptSnapshot, event: Observation): AttemptState | null {
  if (
    isTerminal(current.state) ||
    current.state === "queued" ||
    event.sequence <= current.sequence ||
    event.cumulative < current.spent ||
    event.cumulative > current.amount
  )
    return null;
  if (event.kind === "never_started")
    return current.witnessedStart === 0 && event.cumulative === 0 ? "never_started" : null;
  if (current.claimed === 0) return null;
  if (event.kind === "completed" || event.kind === "stopped") return event.kind;
  return current.state === "cancel_requested" ? "cancel_requested" : "running";
}

export class JobLedgerConflict extends Schema.TaggedError<JobLedgerConflict>()(
  "JobLedgerConflict",
  {
    reason: Schema.String,
  },
) {}
