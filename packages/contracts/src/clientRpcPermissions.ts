import { GLOBAL_SKILLS_WS_METHODS } from "./globalSkillsRpc.ts";
import { REMOTE_LAUNCHES_WS_METHODS } from "./remoteLaunchesRpc.ts";
import { RESEARCH_WS_METHODS } from "./researchRpc.ts";
import * as Schema from "effect/Schema";
import { GitPreparePullRequestThreadInput, GitRunStackedActionInput } from "./git.ts";
import {
  AuthMemoryReadScope,
  AuthMemoryWriteScope,
  AuthFilesystemReadScope,
  AuthAccessWriteScope,
  AuthOrchestrationReadScope,
  AuthOrchestrationOperateScope,
  AuthProvidersManageScope,
  AuthPreviewOperateScope,
  AuthSettingsWriteScope,
  AuthEnvironmentMaintainScope,
  AuthSourceControlWriteScope,
  type AuthEnvironmentScope,
} from "./auth.ts";
import { requiredScopesForServerSettingsPatch } from "./settings.ts";
import { CHANNEL_GATEWAY_WS_METHODS } from "./channelGateway.ts";
import { ORCHESTRATION_V2_WS_METHODS } from "./orchestrationV2.ts";
import { WS_METHODS, ServerSettingsUpdateInput } from "./rpc.ts";
import { SLACK_CHANNEL_WS_METHODS } from "./slackChannel.ts";
import { isSecretReference } from "./secretReference.ts";
import { SPEECH_STREAM_WS_METHODS } from "./voice.ts";

export const CLIENT_GUARDED_RPC_SCOPES = {
  [SPEECH_STREAM_WS_METHODS.start]: AuthOrchestrationOperateScope,
  [SPEECH_STREAM_WS_METHODS.feed]: AuthOrchestrationOperateScope,
  [SPEECH_STREAM_WS_METHODS.finish]: AuthOrchestrationOperateScope,
  [SPEECH_STREAM_WS_METHODS.cancel]: AuthOrchestrationOperateScope,
  [SPEECH_STREAM_WS_METHODS.events]: AuthOrchestrationOperateScope,
  [WS_METHODS.providerAuthRemoveMethod]: AuthProvidersManageScope,
  [GLOBAL_SKILLS_WS_METHODS.globalRemove]: AuthSettingsWriteScope,
  [GLOBAL_SKILLS_WS_METHODS.globalRescan]: AuthSettingsWriteScope,
  [GLOBAL_SKILLS_WS_METHODS.globalOrigins]: AuthSettingsWriteScope,
  [GLOBAL_SKILLS_WS_METHODS.globalInspect]: AuthSettingsWriteScope,
  [GLOBAL_SKILLS_WS_METHODS.globalInstall]: AuthSettingsWriteScope,
  [REMOTE_LAUNCHES_WS_METHODS.dismiss]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.getNativeChildWork]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.forkThread]: AuthOrchestrationOperateScope,
  [WS_METHODS.serverUpdateSettings]: AuthSettingsWriteScope,
  [WS_METHODS.serverPersonalSync]: AuthSettingsWriteScope,
  [WS_METHODS.serverRefreshProviders]: AuthOrchestrationReadScope,
  [WS_METHODS.decisionList]: AuthOrchestrationReadScope,
  [WS_METHODS.decisionGet]: AuthOrchestrationReadScope,
  [WS_METHODS.decisionRequest]: AuthOrchestrationOperateScope,
  [WS_METHODS.decisionAnswer]: AuthOrchestrationOperateScope,
  [WS_METHODS.decisionWithdraw]: AuthOrchestrationOperateScope,
  [WS_METHODS.decisionSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.researchExperimentLogList]: AuthOrchestrationReadScope,
  [WS_METHODS.researchExperimentLogPut]: AuthOrchestrationOperateScope,
  [WS_METHODS.researchExperimentLogSetDeleted]: AuthOrchestrationOperateScope,
  [WS_METHODS.researchExperimentLogSettingsSet]: AuthOrchestrationOperateScope,
  [WS_METHODS.researchExperimentLogImport]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.compassGet]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.directionContextPreview]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.inboxList]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.evidenceList]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.threadContext]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.reportList]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.reportRead]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.memorySearch]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.reportSearch]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.reviewFeedbackPreview]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.reviewFeedbackDispatch]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.reviewFeedbackHistory]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.directionInjectionHistory]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.approvalGateGet]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.reviewGet]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.compassUpdate]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.directionContextSet]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.decisionLock]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.decisionWithdraw]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.cardCreate]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.cardFromAgentMessage]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.cardSelect]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.inboxSetState]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.evidenceLinkRun]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.reportPublish]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.reviewCommentAdd]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.reviewCommentSetState]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.reviewRoundStart]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.gateCheck]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.gateOverrideRequest]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.gateOverrideConfirm]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyConfigure]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyEntryAdd]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyReviewStart]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyAutoReviewSet]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.masterModels]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.masterReview]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.independentReviewRun]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.masterFollowup]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyInterviewStep]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyStateGet]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.questionV2Answer]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyPolicySet]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyCoordinatorSet]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyRunCancel]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyTick]: AuthOrchestrationOperateScope,
  [RESEARCH_WS_METHODS.studyTargetPreflight]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.workspaceStateGet]: AuthOrchestrationReadScope,
  [RESEARCH_WS_METHODS.workspaceStateSet]: AuthOrchestrationOperateScope,
  [WS_METHODS.sshHostStatus]: AuthOrchestrationReadScope,
  [WS_METHODS.providerHostMatrix]: AuthOrchestrationReadScope,
  [WS_METHODS.providerHostSyncStart]: AuthProvidersManageScope,
  [WS_METHODS.providerHostSyncStatus]: AuthOrchestrationReadScope,
  [WS_METHODS.providerHostSyncCancel]: AuthProvidersManageScope,
  [WS_METHODS.sshHostHandoffProgress]: AuthOrchestrationReadScope,
  [WS_METHODS.sshHostProbe]: AuthSettingsWriteScope,
  [WS_METHODS.sshHostPreflight]: AuthSettingsWriteScope,
  [WS_METHODS.sshHostTrust]: AuthSettingsWriteScope,
  [WS_METHODS.sshHostPrepare]: AuthEnvironmentMaintainScope,
  [WS_METHODS.sshHostForget]: AuthSettingsWriteScope,
  [WS_METHODS.handoffsOpen]: AuthOrchestrationOperateScope,
  [WS_METHODS.handoffsRespond]: AuthOrchestrationOperateScope,
  [WS_METHODS.computerUseStop]: AuthOrchestrationOperateScope,
  [WS_METHODS.computerUseStopAll]: AuthOrchestrationOperateScope,
  [WS_METHODS.computerUseRemoveAllowedApp]: AuthSettingsWriteScope,
  [WS_METHODS.computerUseResume]: AuthOrchestrationOperateScope,
  [WS_METHODS.previewSessionsSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.computerUseStatusChanges]: AuthOrchestrationReadScope,
  [WS_METHODS.computerUseHistory]: AuthOrchestrationReadScope,
  [WS_METHODS.previewSessionsControl]: AuthOrchestrationOperateScope,
  [WS_METHODS.previewSessionsFrames]: AuthOrchestrationReadScope,
  [WS_METHODS.secretsAnswerRequest]: AuthOrchestrationOperateScope,
  [WS_METHODS.memorySearch]: AuthMemoryReadScope,
  [WS_METHODS.memoryList]: AuthMemoryReadScope,
  [WS_METHODS.memoryOverview]: AuthMemoryReadScope,
  [WS_METHODS.memoryTimeline]: AuthMemoryReadScope,
  [WS_METHODS.memoryRead]: AuthMemoryReadScope,
  [WS_METHODS.memoryThreadPreference]: AuthMemoryReadScope,
  [WS_METHODS.memoryTurnInspect]: AuthMemoryReadScope,
  [WS_METHODS.memoryHistory]: AuthMemoryReadScope,
  [WS_METHODS.memoryResetReportAttempts]: AuthSettingsWriteScope,
  [WS_METHODS.memoryHubReconcile]: AuthSettingsWriteScope,
  [WS_METHODS.memoryChanges]: AuthMemoryReadScope,
  [WS_METHODS.memoryHubDiagnostics]: AuthMemoryReadScope,
  [WS_METHODS.memorySyncStatus]: AuthMemoryReadScope,
  [WS_METHODS.memoryOwnerSourceReadPolicyGet]: AuthSettingsWriteScope,
  [WS_METHODS.memoryOwnerSourceReadPolicyUpdate]: AuthSettingsWriteScope,
  [WS_METHODS.memoryUpsert]: AuthMemoryWriteScope,
  [WS_METHODS.memoryMove]: AuthMemoryWriteScope,
  [WS_METHODS.memoryForget]: AuthMemoryWriteScope,
  [WS_METHODS.memorySuggestionsList]: AuthMemoryReadScope,
  [WS_METHODS.memorySuggestionsAccept]: AuthMemoryWriteScope,
  [WS_METHODS.memorySuggestionsDismiss]: AuthMemoryWriteScope,
  [WS_METHODS.memoryRevertResolution]: AuthMemoryWriteScope,
  [WS_METHODS.memoryImportProvider]: AuthMemoryWriteScope,
  [WS_METHODS.memoryProjectBindingGet]: AuthMemoryWriteScope,
  [WS_METHODS.memoryProjectBindingUpdate]: AuthMemoryWriteScope,
  [WS_METHODS.memoryHubSettingsGet]: AuthSettingsWriteScope,
  [WS_METHODS.memoryHubSettingsUpdate]: AuthSettingsWriteScope,
  [WS_METHODS.memoryReadSource]: AuthMemoryReadScope,

  [WS_METHODS.browserClaimsWindows]: AuthOrchestrationOperateScope,
  [WS_METHODS.browserClaimsClaim]: AuthOrchestrationOperateScope,
  [WS_METHODS.browserClaimsAnswer]: AuthOrchestrationOperateScope,
  [WS_METHODS.browserClaimsRevoke]: AuthOrchestrationOperateScope,
  [WS_METHODS.browserClaimsEnd]: AuthOrchestrationOperateScope,
  [WS_METHODS.browserClaimsList]: AuthOrchestrationReadScope,
  [WS_METHODS.browserClaimsSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.previewClose]: AuthPreviewOperateScope,
  [WS_METHODS.serverRunStorageCleanup]: AuthSettingsWriteScope,
  [WS_METHODS.threadRestoreWorkspace]: AuthOrchestrationOperateScope,
  [WS_METHODS.serverRespondWorktreeCleanupPreview]: AuthSettingsWriteScope,
  [WS_METHODS.serverResumeAutomation]: AuthSettingsWriteScope,
  [WS_METHODS.serverCompactStorage]: AuthEnvironmentMaintainScope,
  [WS_METHODS.serverCleanUpStrayProcesses]: AuthEnvironmentMaintainScope,
  [WS_METHODS.serverCleanUpStorageItems]: AuthEnvironmentMaintainScope,
  [WS_METHODS.serverCheckOtlpEndpoint]: AuthSettingsWriteScope,
  [WS_METHODS.serverCheckSecretSource]: AuthSettingsWriteScope,
  [WS_METHODS.pullRequestsRunAction]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsUpdate]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsComment]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsUpdateComment]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSubmitReview]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsReplyToThread]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetThreadResolution]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetReaction]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetFilesViewed]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsRequestReviewers]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetLabels]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsGenerateReviewGuide]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectsCreateFromThread]: AuthOrchestrationOperateScope,
  [WS_METHODS.sourceControlCloneRepository]: AuthSourceControlWriteScope,
  [WS_METHODS.sourceControlPublishRepository]: AuthSourceControlWriteScope,
  [WS_METHODS.projectCloneStart]: AuthSourceControlWriteScope,
  [WS_METHODS.projectCloneCancel]: AuthSourceControlWriteScope,
  [WS_METHODS.projectCloneRetry]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsPull]: AuthSourceControlWriteScope,
  [WS_METHODS.gitRunStackedAction]: AuthSourceControlWriteScope,
  [WS_METHODS.gitPreparePullRequestThread]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsCreateWorktree]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsRemoveWorktree]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsCreateRef]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsSwitchRef]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsInit]: AuthSourceControlWriteScope,
  [WS_METHODS.sshWorkspaceLaunch]: AuthSourceControlWriteScope,
  [WS_METHODS.sshWorkspaceFetchBack]: AuthSourceControlWriteScope,

  [WS_METHODS.scheduledTasksUpsert]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksSetEnabled]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksRunNow]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksRotateWebhookToken]: AuthOrchestrationOperateScope,

  [WS_METHODS.notesList]: AuthOrchestrationReadScope,
  [WS_METHODS.notesRead]: AuthOrchestrationReadScope,
  [WS_METHODS.notesSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.notesWorkTargets]: AuthOrchestrationReadScope,
  [WS_METHODS.notesWorkTargetProjects]: AuthOrchestrationReadScope,
  [WS_METHODS.notesWrite]: AuthOrchestrationOperateScope,
  [WS_METHODS.notesUpdate]: AuthOrchestrationOperateScope,
  [WS_METHODS.notesMove]: AuthOrchestrationOperateScope,
  [WS_METHODS.notesDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.notesStartWork]: AuthOrchestrationOperateScope,
  [WS_METHODS.notesAttach]: AuthOrchestrationOperateScope,

  [CHANNEL_GATEWAY_WS_METHODS.followThread]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.stopFollowingThread]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.listFollowedThreads]: AuthOrchestrationReadScope,
  [CHANNEL_GATEWAY_WS_METHODS.ensureBot]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.listOpenAsks]: AuthOrchestrationReadScope,
  [CHANNEL_GATEWAY_WS_METHODS.listBotAttention]: AuthOrchestrationReadScope,
  [CHANNEL_GATEWAY_WS_METHODS.getBotTask]: AuthOrchestrationReadScope,
  [CHANNEL_GATEWAY_WS_METHODS.searchBotTasks]: AuthOrchestrationReadScope,
  [CHANNEL_GATEWAY_WS_METHODS.subscribeTaskChanges]: AuthOrchestrationReadScope,
  [CHANNEL_GATEWAY_WS_METHODS.updateBot]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.createBot]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.exportBotPackage]: AuthSettingsWriteScope,
  [CHANNEL_GATEWAY_WS_METHODS.reviewBotPackage]: AuthSettingsWriteScope,
  [CHANNEL_GATEWAY_WS_METHODS.importBotPackage]: AuthSettingsWriteScope,
  [CHANNEL_GATEWAY_WS_METHODS.resolveBotProposal]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.setBotHidden]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.deleteBot]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.restoreBot]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.listBotNotes]: AuthMemoryReadScope,
  [CHANNEL_GATEWAY_WS_METHODS.listBotArtifacts]: AuthFilesystemReadScope,
  [CHANNEL_GATEWAY_WS_METHODS.readBotArtifact]: AuthFilesystemReadScope,
  [CHANNEL_GATEWAY_WS_METHODS.updateTaskView]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.snoozeBotTask]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.unsnoozeBotTask]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.retryTask]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.ingest]: AuthOrchestrationOperateScope,
  [CHANNEL_GATEWAY_WS_METHODS.createIdentityLink]: AuthSettingsWriteScope,
  [CHANNEL_GATEWAY_WS_METHODS.unlinkIdentity]: AuthSettingsWriteScope,
  [SLACK_CHANNEL_WS_METHODS.configure]: AuthSettingsWriteScope,
  [SLACK_CHANNEL_WS_METHODS.disconnect]: AuthSettingsWriteScope,
  [WS_METHODS.cloudMachinesConfigure]: AuthSettingsWriteScope,
  [WS_METHODS.cloudMachinesDisconnect]: AuthSettingsWriteScope,
  [WS_METHODS.cloudMachinesCreate]: AuthSettingsWriteScope,
  [WS_METHODS.cloudMachinesStop]: AuthSettingsWriteScope,
  [WS_METHODS.cloudMachinesResume]: AuthSettingsWriteScope,
  [WS_METHODS.cloudMachinesDelete]: AuthSettingsWriteScope,
  [WS_METHODS.cloudMachinesForget]: AuthSettingsWriteScope,
  [WS_METHODS.cloudMachinesDismissUnconfirmed]: AuthSettingsWriteScope,
  [WS_METHODS.cloudMachinesEnsureReady]: AuthSettingsWriteScope,
  [WS_METHODS.cloudAgentsAcceptFolderTrust]: AuthSettingsWriteScope,
  [WS_METHODS.hubNodesList]: AuthOrchestrationReadScope,
  [WS_METHODS.hubNodesSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.hubNodesCheck]: AuthOrchestrationReadScope,
  [WS_METHODS.hubNodesAdd]: AuthSettingsWriteScope,
  [WS_METHODS.hubNodesRemove]: AuthSettingsWriteScope,
  [WS_METHODS.hubNodesImport]: AuthSettingsWriteScope,
  [WS_METHODS.hubNodesDismissNotice]: AuthSettingsWriteScope,
  [ORCHESTRATION_V2_WS_METHODS.stopWorkflow]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.forceStopThread]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.stopHeldTurn]: AuthOrchestrationOperateScope,
  [WS_METHODS.authAccessCreatePairing]: AuthAccessWriteScope,
  [WS_METHODS.authAccessRevokePairing]: AuthAccessWriteScope,
  [WS_METHODS.authAccessRevokeClient]: AuthAccessWriteScope,
} as const;
export type ClientGuardedRpcTag = keyof typeof CLIENT_GUARDED_RPC_SCOPES;

const decodePrepareThread = Schema.decodeUnknownSync(GitPreparePullRequestThreadInput);
const decodeStackedAction = Schema.decodeUnknownSync(GitRunStackedActionInput);
const decodeSettingsUpdate = Schema.decodeUnknownSync(ServerSettingsUpdateInput);

export function clientRpcRequiredScopes(
  method: string,
  input: unknown,
): readonly AuthEnvironmentScope[] {
  if (method === WS_METHODS.serverCheckSecretSource) {
    return [AuthSettingsWriteScope, AuthProvidersManageScope];
  }
  if (
    method === WS_METHODS.secretsAnswerRequest &&
    typeof input === "object" &&
    input !== null &&
    "answer" in input &&
    typeof input.answer === "object" &&
    input.answer !== null &&
    "reference" in input.answer &&
    isSecretReference(input.answer.reference)
  )
    return [AuthOrchestrationOperateScope, AuthProvidersManageScope];
  if (
    method === WS_METHODS.deviceEasAccount &&
    typeof input === "object" &&
    input !== null &&
    "accessTokenReference" in input &&
    isSecretReference(input.accessTokenReference)
  )
    return [AuthSettingsWriteScope, AuthProvidersManageScope];
  if (
    (method === WS_METHODS.serverUpdateServer ||
      method === WS_METHODS.serverUpdateServerWithProgress) &&
    typeof input === "object" &&
    input !== null &&
    "stageOnly" in input &&
    input.stageOnly === true
  )
    return [AuthEnvironmentMaintainScope];
  if (
    method === WS_METHODS.serverRefreshProviders &&
    typeof input === "object" &&
    input !== null &&
    "reloadSecrets" in input &&
    input.reloadSecrets === true
  )
    return [AuthOrchestrationReadScope, AuthProvidersManageScope];
  if (method === WS_METHODS.memoryTurnInspect || method === WS_METHODS.memoryThreadPreference)
    return [AuthMemoryReadScope, AuthOrchestrationReadScope];
  if (method === WS_METHODS.browserClaimsClaim)
    return [AuthOrchestrationOperateScope, AuthSettingsWriteScope];
  if (
    method === WS_METHODS.browserClaimsAnswer &&
    (typeof input !== "object" ||
      input === null ||
      !("approved" in input) ||
      input.approved !== false)
  )
    return [AuthOrchestrationOperateScope, AuthSettingsWriteScope];
  if (method === WS_METHODS.serverUpdateSettings) {
    if (input === undefined) return [AuthSettingsWriteScope];
    const payload = decodeSettingsUpdate(input);
    const scopes = requiredScopesForServerSettingsPatch(
      payload.patch,
      payload.agentTerminalBinding,
    );
    return payload.providerInstanceMutation === undefined
      ? scopes
      : payload.agentTerminalBinding === undefined &&
          Object.values(payload.patch).every((value) => value === undefined)
        ? [AuthProvidersManageScope]
        : [...new Set([...scopes, AuthProvidersManageScope])];
  }
  if (method === WS_METHODS.memoryImportProvider)
    return typeof input === "object" &&
      input !== null &&
      "action" in input &&
      (input.action === "codexBaseline" || input.action === "compareCodex")
      ? [AuthMemoryReadScope, AuthMemoryWriteScope, AuthFilesystemReadScope]
      : [AuthMemoryWriteScope, AuthFilesystemReadScope];
  if (method === WS_METHODS.memoryReadSource)
    return [AuthMemoryReadScope, AuthOrchestrationReadScope];
  if (method === WS_METHODS.sshWorkspaceLaunch)
    return [AuthSourceControlWriteScope, AuthOrchestrationOperateScope];
  if (method === WS_METHODS.gitPreparePullRequestThread && input !== undefined) {
    const payload = decodePrepareThread(input);
    if (payload.mode === "worktree" && payload.threadId !== undefined)
      return [AuthSourceControlWriteScope, AuthOrchestrationOperateScope];
  }
  if (method === WS_METHODS.gitRunStackedAction && input !== undefined) {
    const payload = decodeStackedAction(input);
    if (
      payload.threadId !== undefined &&
      (payload.action === "create_pr" || payload.action === "commit_push_pr")
    )
      return [AuthSourceControlWriteScope, AuthOrchestrationReadScope];
  }
  return Object.hasOwn(CLIENT_GUARDED_RPC_SCOPES, method)
    ? [CLIENT_GUARDED_RPC_SCOPES[method as ClientGuardedRpcTag]]
    : [];
}
