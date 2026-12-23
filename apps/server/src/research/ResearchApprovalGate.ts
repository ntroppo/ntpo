import {
  OrchestrationV2RuntimeRequestJson,
  ProviderApprovalResponseDecision,
  ResearchError,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2StoredEvent,
  type ResearchGateOverrideRequestInput,
  type ProjectId,
  type RuntimeRequestId,
  type ThreadId,
} from "@ntpo/contracts";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import { makeResearchRuntimeStore } from "./ResearchRuntimeStore.ts";
import { invalid, stateConflict, isResearchError, notFound, storageError } from "./researchRows.ts";

const decodeRequest = Schema.decodeEffect(Schema.fromJsonString(OrchestrationV2RuntimeRequestJson));
const singleOperation = Schema.is(ProviderApprovalResponseDecision);

export const makeResearchApprovalGate = (sql: SqlClient.SqlClient) => {
  const store = makeResearchRuntimeStore(sql);
  const check = Effect.fn("ResearchApprovalGate.check")(function* (
    threadId: ThreadId,
    projectId: ProjectId,
    request: Pick<
      OrchestrationV2RuntimeRequest,
      "id" | "kind" | "researchOperations" | "nodeId" | "providerTurnId"
    >,
  ) {
    if (request.kind !== "command" && request.kind !== "file-change") return null;
    const compass = yield* store.compassGet({ projectId });
    if (!compass.lockedDecisions.length) return null;
    const subject = {
      type: "approval",
      operations: request.researchOperations ?? [{ type: "unchecked" }],
    } as const;
    const contextHash = sha256Hex(
      canonicalJson({
        projectId,
        nodeId: request.nodeId,
        providerTurnId: request.providerTurnId,
        revision: compass.revision,
        locks: compass.lockedDecisions.map((decision) => decision.id),
        subject,
      }),
    );
    const [link] = yield* sql<{
      check_id: string;
    }>`SELECT check_id FROM research_approval_checks WHERE thread_id=${threadId} AND request_id=${request.id} AND context_hash=${contextHash}`;
    if (link) return yield* store.readGate(link.check_id);
    const gate = yield* store.recordGate({ projectId, threadId, subject }, compass);
    yield* sql`INSERT INTO research_approval_checks (thread_id,request_id,context_hash,check_id) VALUES (${threadId}, ${request.id}, ${contextHash}, ${gate.id})`;
    return gate;
  });
  const events = Effect.fn("ResearchApprovalGate.events")(function* (
    stored: ReadonlyArray<OrchestrationV2StoredEvent>,
  ) {
    for (const { event } of stored) {
      if (event.type !== "runtime-request.updated") continue;
      const request = event.payload;
      if (
        request.status === "resolved" &&
        request.decision !== undefined &&
        !singleOperation(request.decision)
      )
        return yield* invalid(
          "Approvals allow one operation at a time; session-wide grants are not accepted.",
        );
      if (
        (request.kind !== "command" && request.kind !== "file-change") ||
        (request.status !== "pending" &&
          (request.status !== "resolved" ||
            request.decision === "decline" ||
            request.decision === "cancel"))
      )
        continue;
      const [row] = yield* sql<{
        project_id: ProjectId;
      }>`SELECT project_id FROM orchestration_v2_projection_threads WHERE thread_id=${event.threadId}`;
      if (!row) return yield* notFound("Approval thread was not found.");
      const gate = yield* check(event.threadId, row.project_id, request);
      if (
        request.status === "resolved" &&
        gate?.verdict === "conflict" &&
        gate.state !== "overridden"
      )
        return yield* new ResearchError({
          reason: "confirmation_required",
          message:
            "Confirm a reasoned override for this approval's current gate check before allowing it.",
        });
      if (request.status === "resolved" && gate)
        yield* sql`UPDATE research_approval_checks SET resolved_at=${DateTime.formatIso(event.occurredAt)} WHERE check_id=${gate.id}`;
    }
  });
  const load = Effect.fn("ResearchApprovalGate.get")(
    function* (input: { projectId: ProjectId; threadId: ThreadId; requestId: RuntimeRequestId }) {
      const [row] = yield* sql<{
        payload_json: string;
      }>`SELECT r.payload_json FROM orchestration_v2_projection_runtime_requests r JOIN orchestration_v2_projection_threads t ON t.thread_id=r.thread_id WHERE t.project_id=${input.projectId} AND r.thread_id=${input.threadId} AND r.runtime_request_id=${input.requestId}`;
      if (!row) return yield* notFound("Approval was not found in this project and thread.");
      return yield* decodeRequest(row.payload_json);
    },
    (effect) =>
      sql
        .withTransaction(effect)
        .pipe(Effect.mapError((cause) => (isResearchError(cause) ? cause : storageError(cause)))),
  );
  const approvalGateGet = Effect.fn("ResearchApprovalGate.read")(
    function* (input: Parameters<typeof load>[0]) {
      const request = yield* load(input);
      if (request.status === "pending")
        return yield* check(input.threadId, input.projectId, request);
      const accepted =
        request.status === "resolved" &&
        request.decision !== "decline" &&
        request.decision !== "cancel";
      const [link] = yield* sql<{
        check_id: string;
      }>`SELECT c.check_id FROM research_approval_checks a JOIN research_gate_checks c USING(check_id) WHERE a.thread_id=${input.threadId} AND a.request_id=${input.requestId} AND c.project_id=${input.projectId} AND (${accepted ? 1 : 0}=0 OR a.resolved_at IS NOT NULL) ORDER BY c.checked_at DESC,c.rowid DESC LIMIT 1`;
      return link ? yield* store.readGate(link.check_id) : null;
    },
    (effect) =>
      sql
        .withTransaction(effect)
        .pipe(Effect.mapError((cause) => (isResearchError(cause) ? cause : storageError(cause)))),
  );
  const requireBinding = Effect.fn("ResearchApprovalGate.requireBinding")(function* (
    input: ResearchGateOverrideRequestInput,
  ) {
    const [link] = yield* sql<{
      request_id: string;
      thread_id: string;
    }>`SELECT request_id,thread_id FROM research_approval_checks WHERE check_id=${input.checkId}`.pipe(
      Effect.mapError(storageError),
    );
    if (!link && !input.approval) return;
    const binding = input.approval;
    if (
      !binding ||
      !link ||
      link.thread_id !== binding.threadId ||
      link.request_id !== binding.requestId
    )
      return yield* invalid("Override must name the approval bound to this check.");
    const request = yield* load(binding);
    if (
      request.status !== "pending" ||
      (yield* check(binding.threadId, binding.projectId, request))?.id !== input.checkId
    )
      return yield* stateConflict("This approval or check is no longer current.");
  });
  return { events, approvalGateGet, requireBinding };
};
