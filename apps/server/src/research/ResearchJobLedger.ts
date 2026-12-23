import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import {
  AdmissionReceipt,
  Funding,
  JobIntent,
  JobLedgerConflict,
  LedgerScope,
  Observation,
  OperationKey,
  isTerminal,
  observedState,
  type AttemptSnapshot,
} from "./researchJobLedgerModel.ts";

const conflict = (reason: string) => Effect.fail(new JobLedgerConflict({ reason }));
const strict = { onExcessProperty: "error" } as const;

const decodeScope = Schema.decodeEffect(LedgerScope);
const decodeReceipt = Schema.decodeEffect(AdmissionReceipt);
const decodeFunding = Schema.decodeEffect(Funding);
const decodeKey = Schema.decodeEffect(OperationKey);
const decodeIntent = Schema.decodeEffect(JobIntent);
const readIntent = Schema.decodeEffect(Schema.fromJsonString(JobIntent));
const readReceipts = Schema.decodeUnknownEffect(Schema.Array(AdmissionReceipt));
const decodeObservation = Schema.decodeEffect(Observation);

interface Stored extends AttemptSnapshot, AdmissionReceipt {
  readonly content: string;
  readonly unit: typeof Funding.Type.unit;
}

export const openTrustedJobLedger = Effect.fn("ResearchJobLedger.openTrusted")(function* (
  input: typeof LedgerScope.Type,
) {
  const scope = yield* decodeScope(input, strict);
  const { projectId, authorityId } = scope;
  const sql = yield* SqlClient.SqlClient;
  const [settings] = yield* sql<{ foreign_keys: number }>`PRAGMA foreign_keys`;
  if (settings?.foreign_keys !== 1)
    return yield* conflict("Job ledger requires foreign key enforcement");

  const commit = Effect.fn("ResearchJobLedger.commit")(function* <A, E, R>(
    work: Effect.Effect<A, E, R>,
  ) {
    if (Option.isSome(yield* Effect.serviceOption(sql.transactionService)))
      return yield* conflict("Job ledger writes require an independent commit");
    return yield* sql.withTransaction(work);
  });

  const load = Effect.fn("ResearchJobLedger.load")(function* (
    operationKey: typeof OperationKey.Type,
  ) {
    const [row] =
      yield* sql<Stored>`SELECT r.version, i.project_id AS projectId, i.authority_id AS authorityId,
      r.operation_key AS operationKey, i.job_id AS jobId, i.target_id AS targetId, i.digest, i.content, i.unit,
      a.attempt_id AS attemptId, o.dispatch_id AS dispatchId, o.claimed, a.state, h.spent, h.amount,
      a.last_sequence AS sequence, a.witnessed_start AS witnessedStart
      FROM research_job_intents i JOIN research_job_receipts r USING(job_id) JOIN research_job_attempts a USING(job_id)
      JOIN research_job_outbox o USING(attempt_id) JOIN research_job_holds h USING(attempt_id)
      WHERE i.project_id=${projectId} AND i.authority_id=${authorityId} AND r.operation_key=${operationKey}`;
    return row;
  });
  const bound = Effect.fn("ResearchJobLedger.bound")(function* (inputReceipt: AdmissionReceipt) {
    const receipt = yield* decodeReceipt(inputReceipt, strict);
    const row = yield* load(receipt.operationKey);
    if (
      !row ||
      row.projectId !== receipt.projectId ||
      row.authorityId !== receipt.authorityId ||
      row.jobId !== receipt.jobId ||
      row.attemptId !== receipt.attemptId ||
      row.dispatchId !== receipt.dispatchId ||
      row.targetId !== receipt.targetId ||
      row.digest !== receipt.digest
    )
      return yield* conflict("Attempt identity mismatch");
    return row;
  });
  const fund = Effect.fn("ResearchJobLedger.fund")(function* (inputFunding: typeof Funding.Type) {
    const { unit, capacity } = yield* decodeFunding(inputFunding, strict);
    yield* sql`INSERT INTO research_job_accounts(project_id,authority_id,unit,capacity)
      VALUES (${projectId},${authorityId},${unit},${capacity}) ON CONFLICT(project_id,authority_id) DO NOTHING`;
    const [row] =
      yield* sql`SELECT 1 FROM research_job_accounts WHERE project_id=${projectId} AND authority_id=${authorityId}
      AND unit=${unit} AND capacity=${capacity}`;
    if (!row) return yield* conflict("Funding already established with different terms");
  }, commit);

  const balance = Effect.fn("ResearchJobLedger.balance")(function* () {
    const [row] = yield* sql<{
      capacity: number;
      unit: typeof Funding.Type.unit;
      spent: number;
      held: number;
      uncertain: number;
    }>`
      SELECT b.capacity, b.unit, COALESCE(SUM(h.spent),0) AS spent,
        SUM(CASE WHEN a.state IN ('queued','running') THEN h.amount-h.spent ELSE 0 END) AS held,
        SUM(CASE WHEN a.state IN ('unknown','cancel_requested') THEN h.amount-h.spent ELSE 0 END) AS uncertain
      FROM research_job_accounts b LEFT JOIN research_job_intents i USING(project_id,authority_id)
      LEFT JOIN research_job_attempts a USING(job_id) LEFT JOIN research_job_holds h USING(attempt_id)
      WHERE b.project_id=${projectId} AND b.authority_id=${authorityId} GROUP BY b.project_id,b.authority_id`;
    if (!row) return yield* conflict("No funding account");
    return { ...row, available: row.capacity - row.spent - row.held - row.uncertain };
  });

  const reserveRows = Effect.fn("ResearchJobLedger.reserveRows")(function* (
    key: typeof OperationKey.Type,
    inputIntent: typeof JobIntent.Type,
    expectedDigest?: string,
  ) {
    const operationKey = yield* decodeKey(key);
    const intent = yield* decodeIntent(inputIntent, strict);
    const content = canonicalJson(intent);
    const digest = sha256Hex(content);
    if (expectedDigest !== undefined && expectedDigest !== digest)
      return yield* conflict("Content digest mismatch");
    const existing = yield* load(operationKey);
    if (existing) {
      if (existing.content !== content || existing.digest !== digest)
        return yield* conflict("Operation key already bound");
      return yield* decodeReceipt(existing);
    }
    const funds = yield* balance();
    if (funds.unit !== intent.unit || funds.available < intent.amount)
      return yield* conflict("Insufficient or incompatible funding");
    const id = sha256Hex(canonicalJson({ ...scope, operationKey }));
    const receipt = yield* decodeReceipt({
      version: 1,
      ...scope,
      operationKey,
      jobId: "job:" + id,
      attemptId: "attempt:" + id,
      dispatchId: "dispatch:" + id,
      targetId: intent.targetId,
      digest,
    });
    yield* sql`INSERT INTO research_job_intents(project_id,authority_id,unit,job_id,target_id,content,digest)
      VALUES (${projectId},${authorityId},${intent.unit},${receipt.jobId},${intent.targetId},${content},${digest})`;
    yield* sql`INSERT INTO research_job_receipts(version,project_id,authority_id,operation_key,job_id)
      VALUES (1,${projectId},${authorityId},${operationKey},${receipt.jobId})`;
    yield* sql`INSERT INTO research_job_attempts(attempt_id,job_id,state) VALUES (${receipt.attemptId},${receipt.jobId},'queued')`;
    yield* sql`INSERT INTO research_job_holds(attempt_id,amount) VALUES (${receipt.attemptId},${intent.amount})`;
    yield* sql`INSERT INTO research_job_outbox(dispatch_id,attempt_id) VALUES (${receipt.dispatchId},${receipt.attemptId})`;
    return receipt;
  });
  const admit = Effect.fn("ResearchJobLedger.admit")(function* (
    ...args: Parameters<typeof reserveRows>
  ) {
    return yield* reserveRows(...args);
  }, commit);
  const admitAuthorized = Effect.fn("ResearchJobLedger.admitAuthorized")(function* <E, R, L, S>(
    key: typeof OperationKey.Type,
    intent: typeof JobIntent.Type,
    authorize: (prior: AdmissionReceipt | undefined) => Effect.Effect<number, E, R>,
    link: (receipt: AdmissionReceipt) => Effect.Effect<void, L, S>,
  ) {
    if ((yield* SqlClient.SqlClient) !== sql) return yield* conflict("Admission database mismatch");
    const row = yield* load(key);
    const prior = row ? yield* decodeReceipt(row) : undefined;
    const ceiling = yield* authorize(prior);
    if (!prior) {
      const funds = yield* balance();
      if (
        !Number.isSafeInteger(ceiling) ||
        ceiling < 0 ||
        intent.amount > Math.min(ceiling, funds.capacity) - (funds.capacity - funds.available)
      )
        return yield* conflict("Delegation ceiling exhausted");
    }
    const receipt = yield* reserveRows(key, intent);
    if (!prior) yield* link(receipt);
    return receipt;
  }, commit);

  const claim = Effect.fn("ResearchJobLedger.claim")(function* (receipt: AdmissionReceipt) {
    const row = yield* bound(receipt);
    if (isTerminal(row.state)) return { _tag: "closed" } as const;
    if (row.state !== "queued") return { _tag: "lookup" } as const;
    if (row.claimed !== 0) return yield* conflict("Queued attempt already claimed");
    const intent = yield* readIntent(row.content, strict);
    if (
      sha256Hex(canonicalJson(intent)) !== row.digest ||
      intent.targetId !== row.targetId ||
      intent.unit !== row.unit ||
      intent.amount !== row.amount
    )
      return yield* conflict("Stored intent and reservation mismatch");
    yield* sql`UPDATE research_job_outbox SET claimed=1 WHERE dispatch_id=${row.dispatchId}`;
    yield* sql`UPDATE research_job_attempts SET state='unknown' WHERE attempt_id=${row.attemptId}`;
    return { _tag: "submit", intent } as const;
  }, commit);

  const cancel = Effect.fn("ResearchJobLedger.cancel")(function* (receipt: AdmissionReceipt) {
    const row = yield* bound(receipt);
    if (!isTerminal(row.state))
      yield* sql`UPDATE research_job_attempts SET state='cancel_requested' WHERE attempt_id=${row.attemptId}`;
  }, commit);

  const pending = Effect.fn("ResearchJobLedger.pending")(function* (
    after?: typeof OperationKey.Type,
  ) {
    const rows =
      yield* sql`SELECT r.version, i.project_id AS projectId, i.authority_id AS authorityId,
      r.operation_key AS operationKey, i.job_id AS jobId, i.target_id AS targetId, i.digest,
      a.attempt_id AS attemptId, o.dispatch_id AS dispatchId
      FROM research_job_intents i JOIN research_job_receipts r USING(job_id) JOIN research_job_attempts a USING(job_id)
      JOIN research_job_outbox o USING(attempt_id)
      WHERE i.project_id=${projectId} AND i.authority_id=${authorityId}
      AND r.operation_key > ${after ?? ""} AND a.state IN ('queued','running','unknown','cancel_requested')
      ORDER BY r.operation_key LIMIT 100`;
    return yield* readReceipts(rows);
  });

  const observeTrusted = Effect.fn("ResearchJobLedger.observeTrusted")(function* (
    receipt: AdmissionReceipt,
    inputEvent: Observation,
  ) {
    const row = yield* bound(receipt);
    const event = yield* decodeObservation(inputEvent, strict);
    const storedReceipt = yield* decodeReceipt(row);
    if (canonicalJson(event.binding) !== canonicalJson(storedReceipt))
      return yield* conflict("Observation identity mismatch");
    if (event.unit !== row.unit) return yield* conflict("Meter unit mismatch");
    const content = canonicalJson(event);
    const [prior] = yield* sql<{ content: string }>`SELECT content FROM research_job_observations
      WHERE attempt_id=${row.attemptId} AND receipt_key=${event.receiptKey}`;
    if (prior) {
      if (prior.content !== content) return yield* conflict("Observation key already bound");
      return;
    }
    const state = observedState(row, event);
    if (state === null) return yield* conflict("Invalid attempt transition or meter counter");
    yield* sql`INSERT INTO research_job_observations(attempt_id,receipt_key,sequence,content)
      VALUES (${row.attemptId},${event.receiptKey},${event.sequence},${content})`;
    yield* sql`UPDATE research_job_attempts SET state=${state}, last_sequence=${event.sequence},
      witnessed_start=${event.kind === "never_started" ? 0 : 1} WHERE attempt_id=${row.attemptId}`;
    yield* sql`UPDATE research_job_holds SET spent=${event.cumulative} WHERE attempt_id=${row.attemptId}`;
  }, commit);

  return {
    fund,
    balance,
    admit,
    admitAuthorized,
    claim,
    cancel,
    observeTrusted,
    pending,
    status: bound,
  };
});
