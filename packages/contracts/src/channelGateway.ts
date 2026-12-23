import { BotProposalFields } from "./botProfile.ts";
import * as Schema from "effect/Schema";

import { BotColor, BotId, BotProfile, BotRole } from "./botProfile.ts";
import { AuthEnvironmentScopes } from "./auth.ts";
import {
  AuthSessionId,
  EnvironmentId,
  IsoDateTime,
  NonNegativeInt,
  PositiveInt,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import {
  ChannelChildWork,
  ChannelChildWorkId,
  ChannelChildWorkState,
  NtpoBotWorkKind,
} from "./channelChildWork.ts";
import { ChatAttachment } from "./chatAttachment.ts";
import {
  ChannelActorRef,
  ChannelBindingId,
  ChannelConversationId,
  ChannelDeliveryErrorCode,
  ChannelDeliveryId,
  ChannelInputId,
  ChannelKind,
  ChannelQuestionId,
  ChannelReceptionId,
  ChannelReplyAddress,
  ChannelTaskId,
} from "./channelCommon.ts";
import {
  ChannelBotRef,
  ChannelTask,
  ChannelTaskChip,
  ChannelTaskStatus,
  ChannelWorkerRef,
  ChannelTaskDoneMeans,
  ChannelTaskAttemptEvidence,
} from "./channelLedger.ts";
import { ChannelDeliverableView } from "./channelDeliverables.ts";
import { ChannelTaskNeedsYou, ChannelTaskPullRequest } from "./channelWorkerObservation.ts";
import { RuntimeMode } from "./providerPolicy.ts";
import { NtpoBotHomeClaim } from "./settings.ts";

export const ChannelInboundMessage = Schema.Struct({
  kind: ChannelKind,
  connectionId: TrimmedNonEmptyString,
  conversationKey: TrimmedNonEmptyString,
  externalMessageId: TrimmedNonEmptyString,
  idempotencyKey: TrimmedNonEmptyString,
  actor: ChannelActorRef,
  replyAddress: ChannelReplyAddress,
  text: Schema.String,
  attachments: Schema.Array(ChatAttachment),
  receivedAt: IsoDateTime,
  intent: Schema.Literals(["message", "report", "answer"]),
  taskId: Schema.optional(ChannelTaskId),
  questionId: Schema.optional(ChannelQuestionId),
});
export type ChannelInboundMessage = typeof ChannelInboundMessage.Type;

export const ChannelIngestInput = ChannelInboundMessage;
export type ChannelIngestInput = ChannelInboundMessage;

export const ChannelIngestState = Schema.Literals([
  "accepted",
  "processing",
  "replied",
  "rejected",
]);
export type ChannelIngestState = typeof ChannelIngestState.Type;

export const ChannelIngestResult = Schema.Struct({
  inputId: ChannelInputId,
  conversationId: ChannelConversationId,
  bindingId: ChannelBindingId,
  receptionId: Schema.optional(ChannelReceptionId),
  duplicate: Schema.Boolean,
  state: ChannelIngestState,
  acceptedAt: IsoDateTime,
  taskIds: Schema.Array(ChannelTaskId),
  timelineSequence: Schema.optional(Schema.Number),
});
export type ChannelIngestResult = typeof ChannelIngestResult.Type;

export const ChannelInputSnapshot = Schema.Struct({
  ...ChannelIngestResult.fields,
  readAt: Schema.optional(IsoDateTime),
  reply: Schema.optional(
    Schema.Struct({
      text: Schema.String,
      sentAt: Schema.optional(IsoDateTime),
      inReplyToInputId: ChannelInputId,
    }),
  ),
  failure: Schema.optional(
    Schema.Struct({
      reason: TrimmedNonEmptyString,
      message: Schema.String,
    }),
  ),
});
export type ChannelInputSnapshot = typeof ChannelInputSnapshot.Type;

export const ChannelOutboundKind = Schema.Literals([
  "receipt",
  "result",
  "question",
  "failure",
  "task_chip",
]);
export type ChannelOutboundKind = typeof ChannelOutboundKind.Type;

export const ChannelOutboundMessage = Schema.Struct({
  followApproval: Schema.optionalKey(
    Schema.Struct({
      sessionId: AuthSessionId,
      principalId: Schema.String,
      instance: Schema.optionalKey(Schema.Struct({ key: Schema.String, id: Schema.String })),
    }),
  ),
  deliveryId: ChannelDeliveryId,
  destination: ChannelReplyAddress,
  kind: ChannelOutboundKind,
  text: Schema.String,
  inReplyToInputId: Schema.optional(ChannelInputId),
  taskId: Schema.optional(ChannelTaskId),
  taskVersion: Schema.optional(PositiveInt),
  taskGeneration: Schema.optional(PositiveInt),
  chip: Schema.optional(ChannelTaskChip),
  mentionActorId: Schema.optional(TrimmedNonEmptyString),
  slackPrivateNotice: Schema.optionalKey(
    Schema.Struct({
      userId: TrimmedNonEmptyString,
      text: TrimmedNonEmptyString,
    }),
  ),
  slackBotName: Schema.optionalKey(TrimmedNonEmptyString),
  options: Schema.optional(Schema.Array(TrimmedNonEmptyString)),
  questionId: Schema.optional(ChannelQuestionId),
  interim: Schema.optional(Schema.Literal(true)),
  questionKind: Schema.optional(Schema.Literal("task")),
  personAnswer: Schema.optional(
    Schema.Struct({ answersQuestionId: Schema.NullOr(ChannelQuestionId) }),
  ),
});
export type ChannelOutboundMessage = typeof ChannelOutboundMessage.Type;

export const ChannelDeliveryReceipt = Schema.Struct({
  deliveryId: ChannelDeliveryId,
  acceptedAt: IsoDateTime,
  externalMessageId: Schema.optional(TrimmedNonEmptyString),
});
export type ChannelDeliveryReceipt = typeof ChannelDeliveryReceipt.Type;

export { ChannelTaskReportInput } from "./channelTaskReport.ts";

export const ChannelIdentityLinkCreateInput = Schema.Struct({
  connectionId: TrimmedNonEmptyString,
  runtimeModeCeiling: RuntimeMode,
  grantedScopes: Schema.optional(AuthEnvironmentScopes),
  expiresInSeconds: Schema.optional(PositiveInt),
});
export type ChannelIdentityLinkCreateInput = typeof ChannelIdentityLinkCreateInput.Type;

export const ChannelIdentityLinkCreateResult = Schema.Struct({
  code: TrimmedNonEmptyString,
  expiresAt: IsoDateTime,
});
export type ChannelIdentityLinkCreateResult = typeof ChannelIdentityLinkCreateResult.Type;

export const ChannelIdentityLinkConsumeInput = Schema.Struct({
  connectionId: TrimmedNonEmptyString,
  externalActorId: TrimmedNonEmptyString,
  code: TrimmedNonEmptyString,
  idempotencyKey: TrimmedNonEmptyString,
  replyAddress: ChannelReplyAddress,
});
export type ChannelIdentityLinkConsumeInput = typeof ChannelIdentityLinkConsumeInput.Type;

export const ChannelIdentityLinkConsumeResult = Schema.Struct({
  principalId: TrimmedNonEmptyString,
  linkedAt: IsoDateTime,
});
export type ChannelIdentityLinkConsumeResult = typeof ChannelIdentityLinkConsumeResult.Type;

export const ChannelNoticeKind = Schema.Literals(["link_help", "link_invalid"]);
export type ChannelNoticeKind = typeof ChannelNoticeKind.Type;

export const ChannelNoticeInput = Schema.Struct({
  connectionId: TrimmedNonEmptyString,
  idempotencyKey: TrimmedNonEmptyString,
  replyAddress: ChannelReplyAddress,
  actor: ChannelActorRef,
  notice: ChannelNoticeKind,
});
export type ChannelNoticeInput = typeof ChannelNoticeInput.Type;

export const ChannelNoticeReceipt = Schema.Struct({
  deliveryId: ChannelDeliveryId,
  duplicate: Schema.Boolean,
});
export type ChannelNoticeReceipt = typeof ChannelNoticeReceipt.Type;

export const ChannelIdentityUnlinkInput = Schema.Struct({
  connectionId: TrimmedNonEmptyString,
  externalActorId: TrimmedNonEmptyString,
});
export type ChannelIdentityUnlinkInput = typeof ChannelIdentityUnlinkInput.Type;

const CHANNEL_GATEWAY_FAILURE_MESSAGES = {
  identity_unlinked: "This account is not linked to ntpo yet.",
  forbidden: "This request is not allowed for this sender.",
  cross_environment_follow: "Following requires the bot and thread to be on the same environment.",
  invalid_input: "The channel message is not valid.",
  bot_package_invalid: "This bot package is invalid, unsupported, or exceeds the export limits.",
  idempotency_conflict: "A different message was already stored under this idempotency key.",
  adapter_unavailable: "This channel is not available on this server.",
  legacy_active: "The previous global agent is still running. Stop it before switching.",
  provider_unavailable: "Set up the bot’s provider in Settings before opening this conversation.",
  persistence_failed: "Could not store the channel message.",
  delivery_failed: "Could not deliver the channel message.",
  not_found: "The requested channel record does not exist.",
  task_not_found: "The requested channel task does not exist.",
  not_home: "ntpo bot runs on another machine in this cluster.",
  bot_busy: "This bot still has work in progress.",
  bot_limit: "This owner already has the most bots allowed.",
  stream_unavailable: "Task changes are not streaming here; read again when you return.",
} as const;

export const ChannelGatewayErrorReason = Schema.Literals(
  Object.keys(CHANNEL_GATEWAY_FAILURE_MESSAGES) as Array<
    keyof typeof CHANNEL_GATEWAY_FAILURE_MESSAGES
  >,
);
export type ChannelGatewayErrorReason = typeof ChannelGatewayErrorReason.Type;

export class ChannelGatewayError extends Schema.TaggedError<ChannelGatewayError>()(
  "ChannelGatewayError",
  {
    reason: ChannelGatewayErrorReason,
    conflictingBotName: Schema.optionalKey(BotProfile.fields.name),
    deliverableProblem: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
    attachmentProblem: Schema.optionalKey(Schema.Literal("expired")),
    retryAfterSeconds: Schema.optionalKey(PositiveInt),
    deliveryOutcome: Schema.optionalKey(Schema.Literals(["not_sent", "unknown"])),
    deliveryErrorCode: Schema.optionalKey(ChannelDeliveryErrorCode),
    homeEnvironmentId: Schema.optionalKey(EnvironmentId),
  },
) {
  override get message(): string {
    if (this.deliverableProblem) return this.deliverableProblem;
    return this.conflictingBotName === undefined
      ? CHANNEL_GATEWAY_FAILURE_MESSAGES[this.reason]
      : `A bot named “${this.conflictingBotName}” is already active.`;
  }
}

export const ChannelEnsureBotInput = Schema.Struct({
  candidateThreadId: Schema.optional(ThreadId),
});
export type ChannelEnsureBotInput = typeof ChannelEnsureBotInput.Type;

export const ChannelEnsureBotResult = ChannelBotRef;
export type ChannelEnsureBotResult = ChannelBotRef;

export const ChannelGetBotStatusInput = Schema.Struct({ botId: Schema.optionalKey(BotId) });
export type ChannelGetBotStatusInput = typeof ChannelGetBotStatusInput.Type;

export const ChannelGetBotStatusResult = Schema.Struct({
  bot: Schema.NullOr(ChannelBotRef),
  waitingCount: NonNegativeInt,
  latest: Schema.optionalKey(
    Schema.Struct({
      text: Schema.String,
      at: IsoDateTime,
      author: Schema.Literals(["bot", "person"]),
    }),
  ),
  tasks: Schema.optionalKey(Schema.Struct({ active: Schema.Boolean })),
});
export type ChannelGetBotStatusResult = typeof ChannelGetBotStatusResult.Type;

export const ChannelOpenAsk = Schema.Struct({
  botId: BotId,
  taskId: ChannelTaskId,
  kind: Schema.Literals(["question", "approval", "sign_in", "usage_limit"]),
  text: Schema.String,
  askedAt: IsoDateTime,
  questionId: Schema.optionalKey(ChannelQuestionId),
  requestId: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ChannelOpenAsk = typeof ChannelOpenAsk.Type;
export const CHANNEL_OPEN_ASKS_DEFAULT_LIMIT = 50;
export const CHANNEL_OPEN_ASKS_MAX_LIMIT = 500;
export const ChannelListOpenAsksInput = Schema.Struct({
  limit: Schema.optionalKey(
    PositiveInt.check(Schema.isLessThanOrEqualTo(CHANNEL_OPEN_ASKS_MAX_LIMIT)),
  ),
});
export type ChannelListOpenAsksInput = typeof ChannelListOpenAsksInput.Type;
export const ChannelListOpenAsksResult = Schema.Struct({
  asks: Schema.Array(ChannelOpenAsk),
  total: NonNegativeInt,
  truncated: Schema.Boolean,
});
export type ChannelListOpenAsksResult = typeof ChannelListOpenAsksResult.Type;
export const ChannelSubscribeTaskChangesInput = Schema.Struct({});
export type ChannelSubscribeTaskChangesInput = typeof ChannelSubscribeTaskChangesInput.Type;
export const ChannelTaskChangesEvent = Schema.Struct({ revision: NonNegativeInt });
export type ChannelTaskChangesEvent = typeof ChannelTaskChangesEvent.Type;

export const ChannelListBotsInput = Schema.Struct({
  includeDeleted: Schema.optionalKey(Schema.Boolean),
});
export const ChannelListBotsResult = Schema.Struct({ bots: Schema.Array(BotProfile) });
export type ChannelListBotsInput = typeof ChannelListBotsInput.Type;
export type ChannelListBotsResult = typeof ChannelListBotsResult.Type;

export const ChannelBotSummary = Schema.Struct({
  botId: BotId,
  role: BotRole,
  name: BotProfile.fields.name,
  purpose: BotProfile.fields.purpose,
  tools: BotProfile.fields.tools,
  importedToolNames: BotProfile.fields.importedToolNames,
  hidden: Schema.Boolean,
  sessionThreadId: ThreadId,
});

export const ChannelUpdateBotInput = Schema.Struct({
  botId: BotId,
  name: Schema.optionalKey(BotProfile.fields.name),
  avatar: Schema.optionalKey(BotProfile.fields.avatar),
  purpose: Schema.optionalKey(BotProfile.fields.purpose),
  instructions: BotProfile.fields.instructions,
  tools: BotProfile.fields.tools,
  defaultModelSelection: Schema.optionalKey(BotProfile.fields.defaultModelSelection),
  color: Schema.optionalKey(Schema.NullOr(BotColor)),
});
export const ChannelUpdateBotResult = Schema.Struct({ bot: BotProfile });

export const ChannelProposeBotInput = Schema.Struct({
  ...BotProposalFields.fields,
  clientRequestId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  templateId: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
});
export type ChannelProposeBotInput = typeof ChannelProposeBotInput.Type;
export const ChannelProposeBotResult = Schema.Struct({ proposalId: TrimmedNonEmptyString });
export const ChannelResolveBotProposalInput = Schema.Struct({
  proposalId: TrimmedNonEmptyString.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  accept: Schema.Boolean,
});
export type ChannelResolveBotProposalInput = typeof ChannelResolveBotProposalInput.Type;

export { ChannelBotResult, ChannelCreateBotInput } from "./channelBotCreate.ts";

export const ChannelSetBotHiddenInput = Schema.Struct({ botId: BotId, hidden: Schema.Boolean });
export type ChannelSetBotHiddenInput = typeof ChannelSetBotHiddenInput.Type;
export const ChannelDeleteBotInput = Schema.Struct({ botId: BotId });
export type ChannelDeleteBotInput = typeof ChannelDeleteBotInput.Type;
export const ChannelRestoreBotInput = Schema.Struct({ botId: BotId });
export type ChannelRestoreBotInput = typeof ChannelRestoreBotInput.Type;
export type ChannelUpdateBotInput = typeof ChannelUpdateBotInput.Type;
export type ChannelUpdateBotResult = typeof ChannelUpdateBotResult.Type;

export const ChannelTaskView = Schema.Struct({
  taskId: ChannelTaskId,
  pinnedAt: Schema.NullOr(IsoDateTime),
  doneAt: Schema.NullOr(IsoDateTime),
  readThrough: Schema.NullOr(IsoDateTime),
  snoozedUntil: Schema.optionalKey(IsoDateTime),
});
export type ChannelTaskView = typeof ChannelTaskView.Type;

export const ChannelUpdateTaskViewInput = Schema.Struct({
  taskId: ChannelTaskId,
  pinned: Schema.optional(Schema.Boolean),
  done: Schema.optional(Schema.Boolean),
  readThrough: Schema.optional(IsoDateTime),
});
export type ChannelUpdateTaskViewInput = typeof ChannelUpdateTaskViewInput.Type;

export const ChannelUnsnoozeBotTaskInput = Schema.Struct({ taskId: ChannelTaskId, botId: BotId });
export type ChannelUnsnoozeBotTaskInput = typeof ChannelUnsnoozeBotTaskInput.Type;
const ChannelBotTaskSnoozePreset = Schema.Literals(["hour", "tomorrow", "week"]);
export const ChannelSnoozeBotTaskInput = Schema.Union([
  Schema.Struct({ ...ChannelUnsnoozeBotTaskInput.fields, until: IsoDateTime }),
  Schema.Struct({
    ...ChannelUnsnoozeBotTaskInput.fields,
    preset: ChannelBotTaskSnoozePreset,
    timeZone: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  }),
]);
export type ChannelSnoozeBotTaskInput = typeof ChannelSnoozeBotTaskInput.Type;

export const CHANNEL_BOT_ROW_PULL_REQUESTS = 5;
export const BotRowPullRequest = ChannelTaskPullRequest.mapFields(
  ({ url: _url, linkedAt: _linkedAt, ...fields }) => fields,
);
export type BotRowPullRequest = typeof BotRowPullRequest.Type;
const botRowPullRequestFields = {
  pullRequests: Schema.optionalKey(
    Schema.Array(BotRowPullRequest).check(Schema.isMaxLength(CHANNEL_BOT_ROW_PULL_REQUESTS)),
  ),
  pullRequestsOmitted: Schema.optionalKey(PositiveInt),
};

export const BotThreadRow = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("task"),
    task: Schema.Struct({
      taskId: ChannelTaskId,
      doneMeans: Schema.optionalKey(ChannelTaskDoneMeans),
      title: TrimmedNonEmptyString,
      status: ChannelTaskStatus,
      version: Schema.optionalKey(PositiveInt),
      updatedAt: IsoDateTime,
      completedAt: Schema.optional(IsoDateTime),
      generation: Schema.optional(PositiveInt),
    }),
    view: ChannelTaskView,
    lastActivityAt: IsoDateTime,
    unread: Schema.Boolean,
    mainMessagesSinceQuiet: NonNegativeInt,
    worker: Schema.optional(Schema.Struct({ environmentId: EnvironmentId, threadId: ThreadId })),
    ...botRowPullRequestFields,
  }),
  Schema.Struct({
    kind: Schema.Literal("coding"),
    taskId: ChannelTaskId,
    environmentId: EnvironmentId,
    threadId: ThreadId,
    title: Schema.optional(Schema.String),
    state: ChannelChildWorkState,
    lastActivityAt: IsoDateTime,
    workKind: Schema.optional(NtpoBotWorkKind),
  }),
]);
export type BotThreadRow = typeof BotThreadRow.Type;
export const BotRemoteWork = Schema.Struct({
  childWorkId: ChannelChildWorkId,
  taskId: ChannelTaskId,
  callerThreadId: ThreadId,
  host: TrimmedNonEmptyString,
  state: ChannelChildWorkState,
  lastActivityAt: IsoDateTime,
  threadId: Schema.optional(ThreadId),
  environmentId: Schema.optional(EnvironmentId),
  workKind: Schema.optional(NtpoBotWorkKind),
  ...botRowPullRequestFields,
});
export type BotRemoteWork = typeof BotRemoteWork.Type;
export const BotTaskSummary = Schema.Struct({
  taskId: ChannelTaskId,
  title: TrimmedNonEmptyString,
  doneMeans: Schema.optionalKey(ChannelTaskDoneMeans),
  titleTruncated: Schema.optionalKey(Schema.Boolean),
  status: ChannelTaskStatus,
  version: Schema.optionalKey(PositiveInt),
  updatedAt: IsoDateTime,
  completedAt: Schema.optional(IsoDateTime),
  generation: Schema.optional(PositiveInt),
});
export const BotTaskRow = Schema.Struct({
  kind: Schema.Literal("task"),
  task: BotTaskSummary,
  view: ChannelTaskView,
  lastActivityAt: IsoDateTime,
  unread: Schema.Boolean,
  mainMessagesSinceQuiet: NonNegativeInt,
  worker: Schema.optional(Schema.Struct({ environmentId: EnvironmentId, threadId: ThreadId })),
  ...botRowPullRequestFields,
});
export const BotCodingRow = Schema.Struct({
  kind: Schema.Literal("coding"),
  taskId: ChannelTaskId,
  environmentId: EnvironmentId,
  threadId: ThreadId,
  title: Schema.optional(Schema.String),
  titleTruncated: Schema.optionalKey(Schema.Boolean),
  state: ChannelChildWorkState,
  lastActivityAt: IsoDateTime,
  workKind: Schema.optional(NtpoBotWorkKind),
});
export const CHANNEL_BOT_TASK_APPROVAL_LIMIT = 64;
export const CHANNEL_BOT_TASK_ACTIVITY_LIMIT = 50;
const activityFields = {
  id: TrimmedNonEmptyString,
  actor: Schema.Literals(["bot", "person", "ntpo"]),
  at: IsoDateTime,
};
const questionFields = { requestId: TrimmedNonEmptyString };
const activityEntry = <const Type extends string, Fields extends Schema.Struct.Fields>(
  type: Type,
  fields: Fields,
) => Schema.Struct({ type: Schema.Literal(type), ...activityFields, ...fields });
const workerActivityEntry = <const Type extends "worker_started" | "worker_finished">(type: Type) =>
  activityEntry(type, {
    environmentId: Schema.optionalKey(EnvironmentId),
    host: Schema.optionalKey(TrimmedNonEmptyString),
    threadId: ThreadId,
  }).check(
    Schema.makeFilter(
      ({ environmentId, host }) => environmentId !== undefined || host !== undefined,
      {
        expected: "a worker environment or SSH host",
      },
    ),
  );

export const ChannelBotTaskActivityEntry = Schema.Union([
  activityEntry("created", {}),
  activityEntry("status", { status: ChannelTaskStatus }),
  workerActivityEntry("worker_started"),
  workerActivityEntry("worker_finished"),
  activityEntry("pr_linked", { repo: TrimmedNonEmptyString, number: PositiveInt }),
  activityEntry("asked", questionFields),
  activityEntry("answered", questionFields),
  activityEntry("snoozed", { until: IsoDateTime }),
  activityEntry("unsnoozed", {}),
]);
export type ChannelBotTaskActivityEntry = typeof ChannelBotTaskActivityEntry.Type;
export const ChannelBotTaskActivity = Schema.Struct({
  entries: Schema.Array(ChannelBotTaskActivityEntry).check(
    Schema.isMaxLength(CHANNEL_BOT_TASK_ACTIVITY_LIMIT),
  ),
  incompleteBefore: Schema.optionalKey(IsoDateTime),
});

export const BotWorkResult = Schema.Struct({
  requiredDeliverables: Schema.optionalKey(
    Schema.Array(ChannelDeliverableView).check(Schema.isMaxLength(16)),
  ),
  task: Schema.Union([
    Schema.Struct({ state: Schema.Literal("known"), row: BotTaskRow }),
    Schema.Struct({
      state: Schema.Literal("unavailable"),
      task: BotTaskSummary,
      worker: Schema.optional(Schema.Struct({ environmentId: EnvironmentId, threadId: ThreadId })),
    }),
  ]),
  codingRows: Schema.Array(BotCodingRow),
  remoteWork: Schema.Array(BotRemoteWork),
  activity: Schema.optionalKey(ChannelBotTaskActivity),
  attemptEvidence: Schema.optionalKey(ChannelTaskAttemptEvidence),
  launchesTruncated: Schema.Boolean,
  partial: Schema.Boolean,
  approvalObservation: Schema.optional(
    Schema.Struct({
      worker: Schema.optional(
        Schema.Struct({
          environmentId: ChannelWorkerRef.fields.environmentId,
          threadId: ChannelWorkerRef.fields.threadId,
          host: ChannelWorkerRef.fields.host,
        }),
      ),
      needsYou: Schema.Array(ChannelTaskNeedsYou).check(
        Schema.isMaxLength(CHANNEL_BOT_TASK_APPROVAL_LIMIT),
      ),
    }),
  ),
});
export type BotWorkResult = typeof BotWorkResult.Type;
export const ChannelGetBotTaskInput = Schema.Struct({ taskId: ChannelTaskId, botId: BotId });
export type ChannelGetBotTaskInput = typeof ChannelGetBotTaskInput.Type;
export const ChannelSearchBotTasksInput = Schema.Struct({
  botId: BotId,
  query: TrimmedNonEmptyString.check(
    Schema.isMaxLength(256),
    Schema.makeFilter((value) => !value.includes("\0"), {
      expected: "a search query without NUL characters",
    }),
  ),
  cursor: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
  limit: Schema.optionalKey(PositiveInt.check(Schema.isLessThanOrEqualTo(50))),
});
export type ChannelSearchBotTasksInput = typeof ChannelSearchBotTasksInput.Type;
export const ChannelSearchBotTasksResult = Schema.Struct({
  tasks: Schema.Array(
    Schema.Struct({
      taskId: ChannelTaskId,
      title: TrimmedNonEmptyString,
      titleTruncated: Schema.optionalKey(Schema.Boolean),
      createdAt: IsoDateTime,
    }),
  ).check(Schema.isMaxLength(50)),
  nextCursor: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
  partial: Schema.optionalKey(Schema.Boolean),
  endedEarly: Schema.optionalKey(Schema.Boolean),
});
export type ChannelSearchBotTasksResult = typeof ChannelSearchBotTasksResult.Type;
export const CHANNEL_BOT_THREADS_HISTORY_LIMIT = 50;
export const CHANNEL_BOT_THREADS_HISTORY_LAUNCHES = 20;
export const CHANNEL_BOT_THREADS_CURSOR_MAX_LENGTH = 512;
export const CHANNEL_BOT_THREADS_SNOOZE_CHECK_LIMIT = 700;
export const CHANNEL_BOT_THREADS_SNOOZED_LIMIT = 50;
const BotTaskSnooze = Schema.Struct({ taskId: ChannelTaskId, until: IsoDateTime });
export const ChannelBotThreadsCursor = TrimmedNonEmptyString.check(
  Schema.isMaxLength(CHANNEL_BOT_THREADS_CURSOR_MAX_LENGTH),
);
export const ChannelListBotThreadsInput = Schema.Struct({
  botId: Schema.optionalKey(BotId),
  snoozedAfter: Schema.optionalKey(ChannelBotThreadsCursor),
  checkSnoozes: Schema.optionalKey(
    Schema.Array(ChannelTaskId).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(CHANNEL_BOT_THREADS_SNOOZE_CHECK_LIMIT),
    ),
  ),
  history: Schema.optionalKey(
    Schema.Struct({ cursor: Schema.optionalKey(ChannelBotThreadsCursor) }),
  ),
});
export type ChannelListBotThreadsInput = typeof ChannelListBotThreadsInput.Type;
export type ChannelFollowTarget = typeof ChannelFollowTarget.Type;
export const ChannelFollowTarget = Schema.Struct({
  botId: BotId,
  environmentId: EnvironmentId,
  threadId: ThreadId,
});
export type ChannelFollowThreadInput = typeof ChannelFollowThreadInput.Type;
export const ChannelFollowThreadInput = Schema.Struct({
  ...ChannelFollowTarget.fields,
  taskId: ChannelTaskId,
  doneMeans: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(2_000))),
});
export const ChannelFollowedThread = Schema.Struct({
  environmentId: EnvironmentId,
  threadId: ThreadId,
  taskId: ChannelTaskId,
  doneMeans: ChannelFollowThreadInput.fields.doneMeans,
  status: Schema.optionalKey(Schema.String),
  pullRequest: Schema.optionalKey(Schema.String),
});
export type ChannelListFollowedThreadsInput = typeof ChannelListFollowedThreadsInput.Type;
export const ChannelListFollowedThreadsInput = Schema.Struct({ botId: BotId });
export type ChannelListFollowedThreadsResult = typeof ChannelListFollowedThreadsResult.Type;
export const ChannelListFollowedThreadsResult = Schema.Struct({
  followedThreads: Schema.Array(ChannelFollowedThread),
});

export const ChannelBotListResult = Schema.Struct({
  bots: Schema.Array(ChannelBotSummary),
  followedThreads: Schema.optionalKey(Schema.Array(ChannelFollowedThread)),
});
export type ChannelBotListResult = typeof ChannelBotListResult.Type;

export const ChannelListBotThreadsResult = Schema.Struct({
  followedThreads: Schema.optionalKey(Schema.Array(ChannelFollowedThread)),
  rows: Schema.Array(BotThreadRow),
  snoozed: Schema.optionalKey(
    Schema.Array(BotTaskRow).check(Schema.isMaxLength(CHANNEL_BOT_THREADS_SNOOZED_LIMIT)),
  ),
  snoozedNextCursor: Schema.optionalKey(ChannelBotThreadsCursor),
  snoozedRevision: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  nextSnoozeExpiry: Schema.optionalKey(IsoDateTime),
  readAt: Schema.optionalKey(IsoDateTime),
  activeSnoozes: Schema.optionalKey(
    Schema.Array(BotTaskSnooze).check(Schema.isMaxLength(CHANNEL_BOT_THREADS_SNOOZE_CHECK_LIMIT)),
  ),
  mainMessageCount: NonNegativeInt,
  remoteWork: Schema.optional(Schema.Array(BotRemoteWork)),
  history: Schema.optionalKey(
    Schema.Struct({
      nextCursor: Schema.optionalKey(ChannelBotThreadsCursor),
      launchesTruncated: Schema.optionalKey(Schema.Array(ChannelTaskId)),
      endedEarly: Schema.optionalKey(Schema.Boolean),
      partial: Schema.optionalKey(Schema.Boolean),
    }),
  ),
});
export type ChannelListBotThreadsResult = typeof ChannelListBotThreadsResult.Type;

export const CHANNEL_LIST_CHILD_WORK_MAX_TASKS = 50;
export const ChannelListChildWorkInput = Schema.Struct({
  taskIds: Schema.Array(ChannelTaskId).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(CHANNEL_LIST_CHILD_WORK_MAX_TASKS),
  ),
});
export type ChannelListChildWorkInput = typeof ChannelListChildWorkInput.Type;
export const ChannelChildWorkGroup = Schema.Struct({
  taskId: ChannelTaskId,
  children: Schema.Array(ChannelChildWork),
  truncated: Schema.Boolean,
});
export type ChannelChildWorkGroup = typeof ChannelChildWorkGroup.Type;
export const ChannelListChildWorkResult = Schema.Struct({
  groups: Schema.Array(ChannelChildWorkGroup),
});
export type ChannelListChildWorkResult = typeof ChannelListChildWorkResult.Type;

export const ChannelGetTaskInput = Schema.Struct({
  taskId: ChannelTaskId,
  botId: Schema.optionalKey(BotId),
  attentionRequest: Schema.optionalKey(Schema.String),
});
export type ChannelGetTaskInput = typeof ChannelGetTaskInput.Type;

export const CHANNEL_LIST_TASKS_MAX_LIMIT = 100;

export const ChannelListTasksInput = Schema.Struct({
  status: Schema.optional(Schema.Array(ChannelTaskStatus)),
  limit: Schema.optional(
    PositiveInt.check(Schema.isLessThanOrEqualTo(CHANNEL_LIST_TASKS_MAX_LIMIT)),
  ),
  cursor: Schema.optional(TrimmedNonEmptyString),
});
export type ChannelListTasksInput = typeof ChannelListTasksInput.Type;
export const ChannelListTasksRpcInput = Schema.Struct({
  ...ChannelListTasksInput.fields,
  botId: Schema.optionalKey(BotId),
});
export type ChannelListTasksRpcInput = typeof ChannelListTasksRpcInput.Type;

export const ChannelListTasksResult = Schema.Struct({
  tasks: Schema.Array(ChannelTask),
  nextCursor: Schema.optional(TrimmedNonEmptyString),
});
export type ChannelListTasksResult = typeof ChannelListTasksResult.Type;

export const ChannelTaskMoveInput = Schema.Struct({
  taskId: ChannelTaskId,
  host: TrimmedNonEmptyString,
});
export type ChannelTaskMoveInput = typeof ChannelTaskMoveInput.Type;

export const ChannelTaskMoveResult = Schema.Struct({
  taskId: ChannelTaskId,
  generation: PositiveInt,
  host: TrimmedNonEmptyString,
  fromHost: TrimmedNonEmptyString,
  replicaCapturedAt: IsoDateTime,
});
export type ChannelTaskMoveResult = typeof ChannelTaskMoveResult.Type;

export const ChannelRetryTaskInput = Schema.Struct({
  taskId: ChannelTaskId,
  clientRequestId: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
});
export type ChannelRetryTaskInput = typeof ChannelRetryTaskInput.Type;

export const ChannelTaskRetryRefusal = Schema.Literals([
  "not_finished",
  "completed",
  "elsewhere",
  "still_running",
  "not_retryable",
  "bot_inactive",
]);
export type ChannelTaskRetryRefusal = typeof ChannelTaskRetryRefusal.Type;

export const ChannelRetryTaskResult = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("started"),
    taskId: ChannelTaskId,
    generation: PositiveInt,
  }),
  Schema.Struct({
    status: Schema.Literal("refused"),
    taskId: ChannelTaskId,
    reason: ChannelTaskRetryRefusal,
  }),
]);
export type ChannelRetryTaskResult = typeof ChannelRetryTaskResult.Type;

export const ChannelGetInputInput = Schema.Struct({ inputId: ChannelInputId });
export type ChannelGetInputInput = typeof ChannelGetInputInput.Type;

export const ChannelBotHomeStatus = Schema.Struct({
  home: Schema.NullOr(NtpoBotHomeClaim),
  environmentId: EnvironmentId,
  isHome: Schema.Boolean,
});
export type ChannelBotHomeStatus = typeof ChannelBotHomeStatus.Type;

export const ChannelBotHomeClaimResult = Schema.Struct({
  claimed: Schema.Boolean,
  home: NtpoBotHomeClaim,
  environmentId: EnvironmentId,
});
export type ChannelBotHomeClaimResult = typeof ChannelBotHomeClaimResult.Type;

export const CHANNEL_GATEWAY_WS_METHODS = {
  ensureBot: "channel.ensureBot",
  getBotStatus: "channel.getBotStatus",
  listOpenAsks: "channel.listOpenAsks",
  listBotAttention: "channel.listBotAttention",
  subscribeTaskChanges: "channel.subscribeTaskChanges",
  listBots: "channel.listBots",
  updateBot: "channel.updateBot",
  createBot: "channel.createBot",
  exportBotPackage: "channel.exportBotPackage",
  reviewBotPackage: "channel.reviewBotPackage",
  importBotPackage: "channel.importBotPackage",
  resolveBotProposal: "channel.resolveBotProposal",
  setBotHidden: "channel.setBotHidden",
  deleteBot: "channel.deleteBot",
  restoreBot: "channel.restoreBot",
  followThread: "channel.followThread",
  stopFollowingThread: "channel.stopFollowingThread",
  listFollowedThreads: "channel.listFollowedThreads",
  listBotThreads: "channel.listBotThreads",
  listBotNotes: "channel.listBotNotes",
  listBotArtifacts: "channel.listBotArtifacts",
  readBotArtifact: "channel.readBotArtifact",
  listChildWork: "channel.listChildWork",
  updateTaskView: "channel.updateTaskView",
  snoozeBotTask: "channel.bot_task_snooze",
  unsnoozeBotTask: "channel.bot_task_unsnooze",
  retryTask: "channel.retryTask",
  ingest: "channel.ingest",
  getTask: "channel.getTask",
  getBotTask: "channel.getBotTask",
  searchBotTasks: "channel.searchBotTasks",
  listTasks: "channel.listTasks",
  getInput: "channel.getInput",
  createIdentityLink: "channel.createIdentityLink",
  unlinkIdentity: "channel.unlinkIdentity",
} as const;

export const CHANNEL_MCP_TOOL_NAMES = {
  ingest: "channel_ingest",
  inputGet: "channel_input_get",
  taskGet: "channel_task_get",
  taskList: "channel_task_list",
  taskReport: "channel_task_report",
  taskMove: "channel_task_move",
  taskFollowUp: "channel_task_follow_up",
  taskStop: "channel_task_stop",
  taskAnswer: "channel_task_answer",
  botHome: "channel_bot_home",
  botHomeClaim: "channel_bot_home_claim",
} as const;
