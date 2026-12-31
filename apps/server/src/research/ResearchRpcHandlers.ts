import { runIndependentStudyReview } from "./ResearchIndependentReview.ts";
import { makeMaster } from "./ResearchMaster.ts";
import { makeStudyInterview } from "./ResearchInterview.ts";
import { appendEntryForSession } from "./ResearchStudyEntries.ts";
import { setAutoReviewForSession, startRunReview } from "./ResearchRunReview.ts";
import {
  ResearchError,
  AuthOrchestrationReadScope,
  ThreadId,
  type ProjectId,
  type ResearchIndependentReviewInput,
  type ResearchQuestionV2AnswerResult,
  type ResearchMemorySearchInput,
  type ResearchReportSearchInput,
  type ResearchReportSearchResult,
  type ResearchStudyRun,
  type ResearchStudyAutoReviewSetInput,
  type ResearchStudyReviewStartInput,
  type ResearchStudyState,
  type ResearchStudyTargetPreflightInput,
  type ResearchStudyTargetPreflightResult,
  type ResearchWorkspaceStateGetInput,
  type ResearchWorkspaceStateResult,
  type ResearchWorkspaceStateSetInput,
  RESEARCH_WS_METHODS,
  WS_METHODS,
  WsExperimentLogRpcGroup,
  ResearchRpcs,
  RpcScopeAuthorization,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as SqlClient from "effect/sql/SqlClient";
import * as NodeOS from "node:os";
import { isDirectResearchSession } from "../auth/RpcAuthorization.ts";
import * as ExperimentLog from "./ResearchExperimentLog.ts";
import { SocketSession } from "../auth/SessionSocketLifetime.ts";
import { ServerConfig } from "../config.ts";
import { ServerEnvironment, ServerEnvironmentIdentity } from "../environment/ServerEnvironment.ts";
import { owned, localPerson } from "./ResearchAllocationOwner.ts";
import { requireStudyThread } from "./ResearchStudyThread.ts";
import { decodeLedgerScope } from "./researchStudyFlowModel.ts";
import * as Schema from "effect/Schema";
import { readStudyRevision } from "./ResearchStudyReports.ts";
import { searchReportVersions } from "./ResearchReportSearch.ts";

import { RpcInstrumentation } from "../observability/RpcInstrumentation.ts";
import { ResearchService } from "./ResearchService.ts";
import {
  answerQuestionV2ForSession,
  cancelStudyRunForSession,
  configureStudyForSession,
  getStudyStateForSession,
  setStudyCoordinatorForSession,
  setStudyPolicyForSession,
  tickStudyForSession,
} from "./ResearchStudyFlow.ts";
import { projectRunsRoot } from "./ResearchStudyRuns.ts";
import { directPersonSession } from "./ResearchPersonAdmission.ts";
import { preflightTarget } from "./studyRuns/studyTransport.ts";
import {
  getStageSettings,
  getWorkspaceState,
  setWorkspaceState,
} from "./ResearchWorkspaceState.ts";

const decodeThreadId = Schema.decodeEffect(ThreadId);
const decodeDraftSource = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ threadId: ThreadId })),
);
export const ServerWsResearchRpcGroup =
  ResearchRpcs.middleware(RpcScopeAuthorization).middleware(RpcInstrumentation);

const makeHandlers = (
  session: typeof SocketSession.Service,
  master: Effect.Success<typeof makeMaster>,
  interview: Effect.Success<ReturnType<typeof makeStudyInterview>>,
  research: ResearchService["Service"],
  reportRead: ResearchService["Service"]["reportRead"],
  reportSearch: (
    input: ResearchReportSearchInput,
  ) => Effect.Effect<ResearchReportSearchResult, ResearchError>,
  study: {
    readonly configure: (
      input: Parameters<typeof configureStudyForSession>[1],
    ) => Effect.Effect<ResearchStudyState, ResearchError>;
    readonly entryAdd: (
      input: Parameters<typeof appendEntryForSession>[1],
    ) => Effect.Effect<ResearchStudyState, ResearchError>;
    readonly reviewStart: (
      input: ResearchStudyReviewStartInput,
    ) => Effect.Effect<ResearchStudyState, ResearchError>;
    readonly autoReviewSet: (
      input: ResearchStudyAutoReviewSetInput,
    ) => Effect.Effect<ResearchStudyState, ResearchError>;
    readonly stateGet: (input: {
      studyId?: string;
      projectId: Parameters<typeof getStudyStateForSession>[1];
    }) => Effect.Effect<ResearchStudyState, ResearchError>;
    readonly questionAnswer: (
      input: Parameters<typeof answerQuestionV2ForSession>[1],
    ) => Effect.Effect<ResearchQuestionV2AnswerResult, ResearchError>;
    readonly policySet: (
      input: Parameters<typeof setStudyPolicyForSession>[1],
    ) => Effect.Effect<ResearchStudyState, ResearchError>;
    readonly coordinatorSet: (
      input: Parameters<typeof setStudyCoordinatorForSession>[1],
    ) => Effect.Effect<ResearchStudyState, ResearchError>;
    readonly runCancel: (
      input: Parameters<typeof cancelStudyRunForSession>[1],
    ) => Effect.Effect<ResearchStudyRun, ResearchError>;
    readonly tick: (
      input: Parameters<typeof tickStudyForSession>[1],
    ) => Effect.Effect<ResearchStudyState, ResearchError>;
    readonly targetPreflight: (
      input: ResearchStudyTargetPreflightInput,
    ) => Effect.Effect<ResearchStudyTargetPreflightResult, ResearchError>;
    readonly workspaceStateGet: (
      input: ResearchWorkspaceStateGetInput,
    ) => Effect.Effect<ResearchWorkspaceStateResult, ResearchError>;
    readonly workspaceStateSet: (
      input: ResearchWorkspaceStateSetInput,
    ) => Effect.Effect<ResearchWorkspaceStateResult, ResearchError>;
  },
) =>
  ServerWsResearchRpcGroup.of({
    [RESEARCH_WS_METHODS.masterModels]: () => master.models(),
    [RESEARCH_WS_METHODS.masterReview]: master.request,
    [RESEARCH_WS_METHODS.independentReviewRun]: Effect.fn("Research.independentReviewRun")(
      function* (input: ResearchIndependentReviewInput) {
        yield* directPersonSession(session).pipe(
          Effect.mapError(
            () =>
              new ResearchError({
                reason: "invalid",
                message: "Independent review requires a direct person session.",
              }),
          ),
        );
        return yield* runIndependentStudyReview({ master, reportRead, review: research }, input);
      },
    ),
    [RESEARCH_WS_METHODS.masterFollowup]: master.request,
    [RESEARCH_WS_METHODS.studyInterviewStep]: interview.step,
    [RESEARCH_WS_METHODS.compassGet]: research.compassGet,
    [RESEARCH_WS_METHODS.compassUpdate]: research.compassUpdate,
    [RESEARCH_WS_METHODS.directionContextSet]: research.directionContextSet,
    [RESEARCH_WS_METHODS.directionContextPreview]: research.directionContextPreview,
    [RESEARCH_WS_METHODS.decisionLock]: research.decisionLock,
    [RESEARCH_WS_METHODS.decisionWithdraw]: research.decisionWithdraw,
    [RESEARCH_WS_METHODS.cardCreate]: research.cardCreate,
    [RESEARCH_WS_METHODS.cardFromAgentMessage]: research.cardFromAgentMessage,
    [RESEARCH_WS_METHODS.cardSelect]: research.cardSelect,
    [RESEARCH_WS_METHODS.inboxList]: research.inboxList,
    [RESEARCH_WS_METHODS.inboxSetState]: research.inboxSetState,
    [RESEARCH_WS_METHODS.evidenceLinkRun]: research.evidenceLinkRun,
    [RESEARCH_WS_METHODS.evidenceList]: research.evidenceList,
    [RESEARCH_WS_METHODS.threadContext]: research.threadContext,
    [RESEARCH_WS_METHODS.reportPublish]: research.reportPublish,
    [RESEARCH_WS_METHODS.reportList]: research.reportList,
    [RESEARCH_WS_METHODS.reportRead]: reportRead,
    [RESEARCH_WS_METHODS.memorySearch]: research.memorySearch,
    [RESEARCH_WS_METHODS.reportSearch]: reportSearch,
    [RESEARCH_WS_METHODS.reviewFeedbackPreview]: research.reviewFeedbackPreview,
    [RESEARCH_WS_METHODS.reviewFeedbackDispatch]: research.reviewFeedbackDispatch,
    [RESEARCH_WS_METHODS.reviewFeedbackHistory]: research.reviewFeedbackHistory,
    [RESEARCH_WS_METHODS.directionInjectionHistory]: research.directionInjectionHistory,
    [RESEARCH_WS_METHODS.approvalGateGet]: research.approvalGateGet,
    [RESEARCH_WS_METHODS.reviewGet]: research.reviewGet,
    [RESEARCH_WS_METHODS.reviewCommentAdd]: research.reviewCommentAdd,
    [RESEARCH_WS_METHODS.reviewCommentSetState]: research.reviewCommentSetState,
    [RESEARCH_WS_METHODS.reviewRoundStart]: research.reviewRoundStart,
    [RESEARCH_WS_METHODS.gateCheck]: research.gateCheck,
    [RESEARCH_WS_METHODS.gateOverrideRequest]: research.gateOverrideRequest,
    [RESEARCH_WS_METHODS.gateOverrideConfirm]: research.gateOverrideConfirm,
    [RESEARCH_WS_METHODS.studyConfigure]: study.configure,
    [RESEARCH_WS_METHODS.studyStateGet]: study.stateGet,
    [RESEARCH_WS_METHODS.studyEntryAdd]: study.entryAdd,
    [RESEARCH_WS_METHODS.studyReviewStart]: study.reviewStart,
    [RESEARCH_WS_METHODS.studyAutoReviewSet]: study.autoReviewSet,
    [RESEARCH_WS_METHODS.questionV2Answer]: study.questionAnswer,
    [RESEARCH_WS_METHODS.studyPolicySet]: study.policySet,
    [RESEARCH_WS_METHODS.studyCoordinatorSet]: study.coordinatorSet,
    [RESEARCH_WS_METHODS.studyRunCancel]: study.runCancel,
    [RESEARCH_WS_METHODS.studyTick]: study.tick,
    [RESEARCH_WS_METHODS.studyTargetPreflight]: study.targetPreflight,
    [RESEARCH_WS_METHODS.workspaceStateGet]: study.workspaceStateGet,
    [RESEARCH_WS_METHODS.workspaceStateSet]: study.workspaceStateSet,
  });

export const makeResearchRpcHandlers = Effect.fn("Research.handlers")(function* () {
  const research = yield* ResearchService,
    session = yield* SocketSession,
    sql = yield* SqlClient.SqlClient;
  const identity =
    Option.getOrUndefined(yield* Effect.serviceOption(ServerEnvironmentIdentity)) ??
    Option.getOrUndefined(yield* Effect.serviceOption(ServerEnvironment));
  const spawner = Option.getOrUndefined(
    yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner),
  );
  const config = Option.getOrUndefined(yield* Effect.serviceOption(ServerConfig));
  const runsRoot = projectRunsRoot(config?.stateDir ?? NodeOS.tmpdir() + "/ntpo");
  const provideStudyDeps = <A>(
    effect: Effect.Effect<
      A,
      ResearchError,
      | SqlClient.SqlClient
      | ResearchService
      | ServerEnvironmentIdentity
      | ChildProcessSpawner.ChildProcessSpawner
    >,
  ): Effect.Effect<A, ResearchError> =>
    identity && spawner
      ? effect.pipe(
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.provideService(ResearchService, research),
          Effect.provideService(ServerEnvironmentIdentity, identity),
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        )
      : Effect.fail(
          new ResearchError({
            reason: "not_found",
            message: "This study environment is unavailable.",
          }),
        );

  const unavailable = () =>
    new ResearchError({ reason: "not_found", message: "Private study data unavailable." });
  // Generic report, comment and feedback paths may all expose the private revision.
  const guard = Effect.fn("Research.guardReport")(function* <A>(
    target: { reportId: string } | { commentId: string },
    action: Effect.Effect<A, ResearchError>,
  ) {
    const report =
      "reportId" in target
        ? sql`${target.reportId}`
        : sql`(SELECT report_id FROM research_review_comments WHERE comment_id=${target.commentId})`;
    const [scope] = yield* sql<{ projectId: ProjectId; authorityId: string }>`
        SELECT r.project_id AS projectId,s.authority AS authorityId FROM research_study_revisions s
        JOIN research_reports r ON r.report_id=s.report WHERE s.report=${report} LIMIT 1
      `.pipe(Effect.mapError(unavailable));
    if (scope) {
      if (!identity || !session?.scopes.includes(AuthOrchestrationReadScope))
        return yield* unavailable();
      yield* owned(
        yield* decodeLedgerScope(scope).pipe(Effect.mapError(unavailable)),
        session,
      ).pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
        Effect.provideService(ServerEnvironmentIdentity, identity),
        Effect.mapError(unavailable),
      );
    }
    return yield* action;
  });
  const master = yield* makeMaster;
  const interview = yield* makeStudyInterview(master.models);
  return makeHandlers(
    session,
    master,
    interview,
    {
      ...research,
      memorySearch: Effect.fn("Research.localMemory")(function* (input: ResearchMemorySearchInput) {
        if (
          !isDirectResearchSession(session) ||
          !session?.scopes.includes(AuthOrchestrationReadScope)
        )
          return yield* unavailable();
        if (session.method === "browser-session-cookie")
          yield* directPersonSession(session).pipe(Effect.mapError(unavailable));
        return yield* research.memorySearch(input);
      }),
      reviewGet: (input) => guard(input, research.reviewGet(input)),
      reviewCommentAdd: (input) => guard(input, research.reviewCommentAdd(input)),
      reviewCommentSetState: (input) => guard(input, research.reviewCommentSetState(input)),
      reviewRoundStart: (input) => guard(input, research.reviewRoundStart(input)),
      reviewFeedbackPreview: (input) => guard(input, research.reviewFeedbackPreview(input)),
      reviewFeedbackDispatch: (input) => guard(input, research.reviewFeedbackDispatch(input)),
      reviewFeedbackHistory: (input) => guard(input, research.reviewFeedbackHistory(input)),
    },
    Effect.fn("Research.reportRead")(function* (input) {
      if (!input.study) {
        const document = yield* guard(input, research.reportRead(input));
        const [row] =
          yield* sql`SELECT 1 FROM research_study_revisions WHERE report=${input.reportId} AND version=${document.version.version}`.pipe(
            Effect.mapError(
              () =>
                new ResearchError({ reason: "storage", message: "Study metadata unavailable." }),
            ),
          );
        return row ? { ...document, studyAvailable: true as const } : document;
      }
      if (!identity)
        return yield* new ResearchError({
          reason: "not_found",
          message: "This study revision is unavailable.",
        });
      const study = yield* readStudyRevision(session, input).pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
        Effect.provideService(ServerEnvironmentIdentity, identity),
      );
      const document = yield* research.reportRead(input);
      return { ...document, study };
    }),
    Effect.fn("Research.reportSearch")(function* (input) {
      if (!identity)
        return yield* new ResearchError({
          reason: "not_found",
          message: "This report search environment is unavailable.",
        });
      return yield* searchReportVersions(session, input).pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
        Effect.provideService(ServerEnvironmentIdentity, identity),
      );
    }),
    {
      configure: (input) => provideStudyDeps(configureStudyForSession(session, input)),
      entryAdd: (input) => provideStudyDeps(appendEntryForSession(session, input)),
      reviewStart: (input) =>
        provideStudyDeps(startRunReview(session, master, input, { trigger: "person" })),
      autoReviewSet: (input) => provideStudyDeps(setAutoReviewForSession(session, input)),
      stateGet: (input) =>
        provideStudyDeps(
          Effect.gen(function* () {
            const state = yield* getStudyStateForSession(session, input.projectId, input.studyId);
            if (!state.study) return state;
            const stageSettings = yield* getStageSettings(input.projectId, state.study.studyId);
            return { ...state, stageSettings };
          }),
        ),
      questionAnswer: (input) =>
        provideStudyDeps(answerQuestionV2ForSession(session, input, runsRoot)),
      policySet: (input) => provideStudyDeps(setStudyPolicyForSession(session, input)),
      coordinatorSet: (input) => provideStudyDeps(setStudyCoordinatorForSession(session, input)),
      runCancel: (input) => provideStudyDeps(cancelStudyRunForSession(session, input, runsRoot)),
      tick: (input) => provideStudyDeps(tickStudyForSession(session, input, runsRoot)),
      targetPreflight: (input) =>
        provideStudyDeps(
          Effect.gen(function* () {
            yield* directPersonSession(session).pipe(
              Effect.mapError(
                () =>
                  new ResearchError({
                    reason: "invalid",
                    message: "Direct person session required for target preflight.",
                  }),
              ),
            );
            return yield* preflightTarget({
              mode: input.mode,
              sshHost: input.sshHost ?? null,
              sshPort: input.sshPort ?? null,
              sshConfigFile: input.sshConfigFile ?? null,
            });
          }),
        ),
      workspaceStateGet: Effect.fn("Research.workspaceStateGet")(
        function* (input: ResearchWorkspaceStateGetInput) {
          if (input.kind === "setup_draft") {
            if (!session?.scopes.includes(AuthOrchestrationReadScope)) return yield* unavailable();
            const person = yield* directPersonSession(session).pipe(Effect.mapError(unavailable));
            yield* localPerson(person).pipe(Effect.mapError(unavailable));
            let source = input.scopeKey;
            if (!source) {
              const pointer = yield* getWorkspaceState(input);
              if (pointer.payloadJson === null) return pointer;
              source = (yield* decodeDraftSource(pointer.payloadJson).pipe(
                Effect.mapError(unavailable),
              )).threadId;
            }
            const threadId = yield* decodeThreadId(source).pipe(Effect.mapError(unavailable));
            yield* requireStudyThread(input.projectId, threadId);
            return yield* getWorkspaceState({ ...input, scopeKey: threadId });
          }
          return yield* getWorkspaceState(input);
        },
        Effect.provideService(SqlClient.SqlClient, sql),
      ),
      workspaceStateSet: (input) =>
        input.kind === "setup_draft"
          ? Effect.fail(unavailable())
          : setWorkspaceState(input).pipe(Effect.provideService(SqlClient.SqlClient, sql)),
    },
  );
});

export const makeResearchRpcLayer = Effect.fn("Research.rpcLayer")(function* () {
  return ServerWsResearchRpcGroup.toLayer(yield* makeResearchRpcHandlers());
});

export const ServerWsExperimentLogRpcGroup = WsExperimentLogRpcGroup.middleware(RpcInstrumentation);

export const makeExperimentLogRpcLayer = Effect.fn("Research.experimentLogHandlers")(function* () {
  const session = yield* SocketSession;
  const log = yield* ExperimentLog.ResearchExperimentLog;
  const direct = <A>(action: Effect.Effect<A, ResearchError>) =>
    isDirectResearchSession(session)
      ? action
      : Effect.fail(
          new ResearchError({
            reason: "not_found",
            message: "Private experiment log unavailable.",
          }),
        );
  return ServerWsExperimentLogRpcGroup.toLayer({
    [WS_METHODS.researchExperimentLogList]: ({ projectId }) => direct(log.list(projectId)),
    [WS_METHODS.researchExperimentLogPut]: (input) => direct(log.put(input)),
    [WS_METHODS.researchExperimentLogSetDeleted]: (input) => direct(log.setDeleted(input)),
    [WS_METHODS.researchExperimentLogSettingsSet]: (input) => direct(log.setSettings(input)),
    [WS_METHODS.researchExperimentLogImport]: (input) => direct(log.importBatch(input)),
  });
}, Effect.provide(ExperimentLog.layer));
