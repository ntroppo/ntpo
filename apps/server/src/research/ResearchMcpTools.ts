import {
  OrchestratorMcpFailure,
  MessageId,
  ResearchCompass,
  isCloudAgentProvider,
  type ResearchMemorySearchInput,
  ResearchEvidenceListResult,
  ResearchReview,
  ResearchReviewGetInput,
  ResearchAgentProposal,
  ResearchQuestionV2,
  ResearchReportVersion,
  ResearchStudyEntry,
  type ResearchError,
} from "@ntpo/contracts";
import { Tool, Toolkit } from "effect/ai";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { McpInvocationContext } from "../mcp/McpInvocationContext.ts";
import * as Access from "../mcp/McpToolAccess.ts";
import { assertLiveCaller, readCaller, reauthorizationFailure } from "../mcp/threadAccess.ts";
import { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import {
  AgentReportDocument,
  AgentReportPublishInput,
  AgentReportReadInput,
} from "./ResearchReview.ts";
import { ResearchService } from "./ResearchService.ts";
import {
  AgentStudyDraftSetupInput,
  AgentStudyDraftSetupResult,
  AgentStudyGetInput,
  AgentStudyGetResult,
  AgentStudyJournalAddInput,
  AgentStudyProposePlanInput,
  AgentStudyRecordMetricsInput,
  AgentStudyRecordMetricsResult,
  AgentStudyUnchangedResult,
  agentStudyDraftSetup,
  agentStudyGet,
  agentStudyJournalAdd,
  agentStudyProposePlan,
  agentStudyRecordMetrics,
} from "./ResearchStudyAgentApi.ts";

const shared = {
  dependencies: [
    McpInvocationContext,
    ThreadManagementService,
    ResearchService,
    SqlClient.SqlClient,
  ],
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
};
const empty = Tool.EmptyParams;
export const ResearchToolkit = Toolkit.make(
  Tool.make("ntpo_research_compass_get", {
    ...shared,
    description: "Read the calling project's research compass.",
    parameters: empty,
    success: ResearchCompass,
  }),
  Tool.make("ntpo_research_evidence_list", {
    ...shared,
    description: "List observed evidence for the calling thread.",
    parameters: empty,
    success: ResearchEvidenceListResult,
  }),
  Tool.make("ntpo_research_report_read", {
    ...shared,
    description:
      "Read an owned report, optionally by inclusive 1-based lines. Omit version for the latest.",
    parameters: AgentReportReadInput,
    success: AgentReportDocument,
  }),
  Tool.make("ntpo_research_review_get", {
    ...shared,
    description: "Read review rounds and human feedback on an owned report.",
    parameters: ResearchReviewGetInput,
    success: ResearchReview,
  }),
  Tool.make("ntpo_research_report_publish", {
    ...shared,
    description:
      "Publish title and markdown, or patch reportId using the latest baseSha256 and non-overlapping edits (1-based inclusive lines). A patch keeps the title unless supplied.",
    parameters: AgentReportPublishInput,
    success: ResearchReportVersion,
  }),
  Tool.make("ntpo_research_card_propose", {
    ...shared,
    description:
      "Propose options from a completed assistant message in this thread containing one ntpo-decision proposal block. Supply rationale, cost and recommended for each option and use only evidence from this thread.",
    parameters: Schema.Struct({ messageId: MessageId }),
    success: ResearchAgentProposal,
  }),
  Tool.make("ntpo_research_study_get", {
    ...shared,
    description:
      "Read a study brief. Use include to expand sections or full for all details. Filter history since an inclusive ISO timestamp. To poll, repeat the same query with the last revision as ifRevision; an unchanged study returns only { unchanged, revision, studyId }.",
    parameters: AgentStudyGetInput,
    success: Schema.Union([AgentStudyGetResult, AgentStudyUnchangedResult]),
  }),
  Tool.make("ntpo_research_study_propose_plan", {
    ...shared,
    description:
      "First search ntpo_research_memory_search when available and cite relevant facts in the rationale. Propose 2 to 4 concrete experiment options for human approval on the active study, with distinct commands or targets within allowed scope and remaining budget.",
    parameters: AgentStudyProposePlanInput,
    success: ResearchQuestionV2,
  }),
  Tool.make("ntpo_research_study_record_metrics", {
    ...shared,
    description:
      "Record structured baseline vs condition measurements (including optional sample arrays and units) from an agent-run experiment into the active study journal and evidence log.",
    parameters: AgentStudyRecordMetricsInput,
    success: AgentStudyRecordMetricsResult,
  }),
  Tool.make("ntpo_research_study_journal_add", {
    ...shared,
    description:
      "Append an AI observation, note or checkpoint to this conversation’s study. Only the user records decisions.",
    parameters: AgentStudyJournalAddInput,
    success: ResearchStudyEntry,
  }),
  Tool.make("ntpo_research_study_draft_setup", {
    ...shared,
    description:
      "When available, search ntpo_research_memory_search and cite relevant prior decisions and results before designing. Save a proposed study design for this conversation and link it as the project default after clarifying ambiguous conditions. Use measurement commands that print metricName=number. Do not include credentials. The user can review and apply the suggestion in Report · Evidence. This tool never approves or starts a run.",
    parameters: AgentStudyDraftSetupInput,
    success: AgentStudyDraftSetupResult,
  }),
);

const denied = () =>
  new OrchestratorMcpFailure({
    code: "capability_denied",
    message: "Research access requires an authorized active thread.",
  });
const researchCaller = Effect.fn("ResearchMcpTools.caller")(function* (write: boolean) {
  const context = yield* readCaller();
  const { scope, caller } = context;
  if (
    !scope.thread ||
    scope.client ||
    !caller ||
    scope.thread.threadId !== caller.id ||
    !scope.grantedScopes?.includes("orchestration:read") ||
    !scope.reauthorize ||
    (write && scope.readOnly !== false)
  )
    return yield* denied();
  yield* assertLiveCaller(context);
  const runId = caller.activeRunId;
  if (runId === null || (scope.thread.runId !== undefined && scope.thread.runId !== runId))
    return yield* denied();
  yield* scope.reauthorize(["orchestration:read"]).pipe(Effect.mapError(reauthorizationFailure));
  return {
    projectId: caller.projectId,
    threadId: caller.id,
    runId,
    environmentId: scope.environmentId,
  };
});

const failure = (error: ResearchError) =>
  new OrchestratorMcpFailure({
    code: error.reason === "storage" ? "orchestration_error" : "invalid_request",
    message: error.reason === "storage" ? "Research storage unavailable." : error.message,
  });

export const researchHandlers = Access.toLayer(ResearchToolkit, {
  ntpo_research_compass_get: Access.readsAsCaller(() =>
    Effect.gen(function* () {
      const { projectId } = yield* researchCaller(false);
      return yield* (yield* ResearchService)
        .compassGet({ projectId })
        .pipe(Effect.mapError(failure));
    }),
  ),
  ntpo_research_evidence_list: Access.readsAsCaller(() =>
    Effect.gen(function* () {
      const { projectId, threadId } = yield* researchCaller(false);
      return yield* (yield* ResearchService)
        .evidenceList({ projectId, threadId })
        .pipe(Effect.mapError(failure));
    }),
  ),
  ntpo_research_report_read: Access.readsAsCaller((input) =>
    Effect.gen(function* () {
      const owner = yield* researchCaller(false);
      const service = yield* ResearchService;
      return yield* service
        .withOwnedReport(owner, input.reportId, service.reportRead(input), "read")
        .pipe(Effect.mapError(failure));
    }),
  ),
  ntpo_research_review_get: Access.readsAsCaller((input) =>
    Effect.gen(function* () {
      const owner = yield* researchCaller(false);
      const service = yield* ResearchService;
      return yield* service
        .withOwnedReport(owner, input.reportId, service.reviewGet(input), "read")
        .pipe(Effect.mapError(failure));
    }),
  ),
  ntpo_research_report_publish: Access.actsAsCaller((input) =>
    Effect.gen(function* () {
      const owner = yield* researchCaller(true);
      const service = yield* ResearchService;
      const { reportId } = input;
      const publish = service.reportPublish({
        ...input,
        projectId: owner.projectId,
        threadId: owner.threadId,
        runId: owner.runId,
      });
      return yield* (
        reportId === undefined ? publish : service.withOwnedReport(owner, reportId, publish)
      ).pipe(Effect.mapError(failure));
    }),
  ),
  ntpo_research_card_propose: Access.actsAsCaller(({ messageId }) =>
    Effect.gen(function* () {
      const { threadId } = yield* researchCaller(true);
      return yield* (yield* ResearchService)
        .cardPropose({ threadId, messageId })
        .pipe(Effect.mapError(failure));
    }),
  ),
  ntpo_research_study_get: Access.readsAsCaller((input) =>
    Effect.gen(function* () {
      const owner = yield* researchCaller(false);
      return yield* agentStudyGet(owner, input).pipe(Effect.mapError(failure));
    }),
  ),
  ntpo_research_study_propose_plan: Access.actsAsCaller((input) =>
    Effect.gen(function* () {
      const owner = yield* researchCaller(true);
      return yield* agentStudyProposePlan(owner, input).pipe(Effect.mapError(failure));
    }),
  ),
  ntpo_research_study_record_metrics: Access.actsAsCaller((input) =>
    Effect.gen(function* () {
      const owner = yield* researchCaller(true);
      return yield* agentStudyRecordMetrics(owner, input).pipe(Effect.mapError(failure));
    }),
  ),
  ntpo_research_study_journal_add: Access.actsAsCaller((input) =>
    Effect.gen(function* () {
      const owner = yield* researchCaller(true);
      return yield* agentStudyJournalAdd(owner, input).pipe(Effect.mapError(failure));
    }),
  ),
  ntpo_research_study_draft_setup: Access.actsAsCaller((input) =>
    Effect.gen(function* () {
      const owner = yield* researchCaller(true);
      return yield* agentStudyDraftSetup(owner, input).pipe(Effect.mapError(failure));
    }),
  ),
});

export const searchPersonalResearch = Effect.fn("ResearchMcpTools.searchPersonalResearch")(
  function* (input: ResearchMemorySearchInput) {
    yield* researchCaller(false);
    const scope = yield* McpInvocationContext;
    if (
      !scope.thread ||
      scope.thread.subagent ||
      (scope.thread.providerDriver && isCloudAgentProvider(scope.thread.providerDriver)) ||
      !scope.capabilities.has("memory") ||
      !scope.grantedScopes?.includes("memory:read") ||
      !scope.reauthorize ||
      !scope.memoryPolicy ||
      scope.memoryPolicy.grant === "none"
    )
      return yield* denied();
    const authorize = scope.reauthorize;
    const check = () =>
      authorize(["memory:read", "orchestration:read"]).pipe(
        Effect.mapError(reauthorizationFailure),
      );
    yield* check();
    const result = yield* (yield* ResearchService)
      .memorySearch(input)
      .pipe(Effect.mapError(failure));
    yield* check();
    return result;
  },
);
