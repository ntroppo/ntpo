import { botPictureKey } from "./BotPicture";
import { HoldsNavigation } from "~/lib/navigationHolds";
import { NtpoBotTemplateRetry } from "./NtpoBotTemplateRetry";
import type { NtpoBotRow } from "@ntpo/client-runtime/ntpoBot";
import {
  type ChannelBotArtifact,
  ChannelQuestionId,
  ChannelTaskId,
  type EnvironmentId,
  type OrchestrationV2ProjectedTurnItem,
  type ScopedThreadRef,
} from "@ntpo/contracts";
import { Link } from "@tanstack/react-router";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ntpoBotHomeKey } from "./ntpoBotHomeRequest";
import {
  NTPO_BOT_HOME_DOCKED_WIDTH,
  NtpoBotHomeDockedRegistry,
  NtpoBotHomeSheetRegistry,
  useNtpoBotHomePresentation,
} from "./ntpoBotLayout";

import { cn } from "~/lib/utils";
import { Sheet, SheetPopup, SheetTitle } from "../ui/sheet";
import { NtpoBotFileViewer } from "./NtpoBotFileViewer";
import { NtpoBotOpenFileContext } from "./NtpoBotReplyFiles";
import {
  centerNtpoBotRow,
  focusNtpoBotRow,
  NtpoBotRunInChat,
  ntpoBotRunReplyRow,
} from "./ntpoBotRunRow";
import { NtpoBotWorkPanel } from "./NtpoBotWorkPanel";
import { useNtpoBotRoutineLanding } from "./useNtpoBotRoutineLanding";
import { useRetainedNoteWordings } from "./useRetainedNoteWordings";

import { useResearchLocale } from "~/research/i18n";
import { isElectron } from "~/env";
import { type GlobalAgentLegacyRoute } from "~/globalAgentRoute";
import { useStableCallback } from "~/hooks/useStableCallback";

import { WorkspaceFileDropOverlay } from "../chat/TimelineOverlays";
import { makeWorkspaceFileDropHandlers } from "../chat/workspaceFileDrop";
import { ActivityIcon, ArrowUpLeftIcon, ChartNoAxesColumnIcon, ListChecksIcon } from "../solar";
import { Button } from "../ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { toastManager } from "../ui/toast";
import { OpenWorkspaces } from "../../research/shell/OpenWorkspaces";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { NtpoBotAvatar, NtpoBotMainAvatar, NtpoBotSessionAvatar } from "./NtpoBotAvatar";
import {
  useNtpoBotAccentStyle,
  useNtpoBotPicture,
  useNtpoBotMainName,
  useNtpoBotMember,
  useNtpoBotName,
} from "./ntpoBotMemberContext";
import { useNtpoBotMemberWaitingCount } from "./useNtpoBotMemberStatus";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import type { NtpoBotAttachmentSupport, NtpoBotDraftAttachment } from "./ntpoBotAttachments";
import { NtpoBotComposer, type NtpoBotComposerHandle } from "./NtpoBotComposer";
import { NtpoBotMemberModelPicker } from "./NtpoBotMemberModelPicker";
import { NtpoBotModelPicker } from "./NtpoBotModelPicker";
import { NtpoBotTab } from "./NtpoBotTab";
import { NtpoBotNameRow } from "./NtpoBotNameRow";
import { NtpoBotRemovedNotice } from "./NtpoBotRemovedNotice";
import { NtpoBotActivityContext, NtpoBotTimeline } from "./NtpoBotTimeline";
import {
  ntpoBotDraftDestination,
  useNtpoBotDraftSeed,
  useNtpoBotDraftReply,
} from "./NtpoBotRouteDrafts";
import { NtpoBotTypedAnswersScope } from "./NtpoBotTypedAnswers";
import { NtpoBotActivityStatus } from "./NtpoBotActivityStatus";
import { NtpoBotReplyStatus } from "./NtpoBotReplyStatus";
import { NtpoBotStepsReader } from "./NtpoBotStepsProvider";
import type { NtpoBotLocalSubmission } from "./useNtpoBotFollow";
import { useNtpoBotSource } from "./useNtpoBotSource";
import { useNtpoBotReplyAnnouncement } from "./useNtpoBotReplyAnnouncement";
import { useNtpoBotReading } from "./useNtpoBotFace";
import {
  ntpoBotComposerPlaceholder,
  ntpoBotExamples,
  ntpoBotMemberDefaultPurpose,
  ntpoBotNoticeCopy,
  ntpoBotOfflineHomeCopy,
  ntpoBotReadOnlyNotice,
} from "./ntpoBotCopy";
import {
  buildNtpoBotQuote,
  canSendToNtpoBot,
  ntpoBotOpenQuestionPlaceholder,
  ntpoBotNotesRefreshKey,
  ntpoBotRefusalStep,
  ntpoBotRefusedBy,
  ntpoBotRefusedText,
  type NtpoBotAvailability,
  type NtpoBotRemoval,
} from "@ntpo/client-runtime/ntpoBot";
const NO_ITEMS: ReadonlyArray<OrchestrationV2ProjectedTurnItem> = [];

export interface NtpoBotChatViewProps {
  readonly source?: ReturnType<typeof useNtpoBotSource> | undefined;
  readonly projectionRef?: ScopedThreadRef | null | undefined;
  readonly visibleTurnItems?: ReadonlyArray<OrchestrationV2ProjectedTurnItem> | undefined;
  readonly unreadSince?: string | null | undefined;
  readonly onHomeHandled?: (() => void) | undefined;
  /** History state naming a Home to open, with its entry's key; each entry opens Home once. */
  readonly openHome?:
    | {
        readonly key: string;
        readonly entry: string;
        readonly taskId?: import("@ntpo/contracts").ChannelTaskId;
      }
    | null
    | undefined;
  /** The bot's server supports task threads, so task chips render as task-thread pills. */
  readonly supportsTaskThreads?: boolean | undefined;
  /** The bot's server runs failed or stopped work again when a person asks. */
  readonly supportsTaskRetry?: boolean | undefined;
  readonly homeMove?:
    | { readonly label: string; readonly busy: boolean; readonly onMove: () => void }
    | undefined;
  readonly homeMoveError?: string | null | undefined;
  readonly availability: NtpoBotAvailability;
  readonly canOperate: boolean;
  readonly rows: ReadonlyArray<NtpoBotRow>;
  /** A task's own conversation, for reading it in the bot's panel. */
  readonly rowsForTask?: ((taskId: ChannelTaskId) => ReadonlyArray<NtpoBotRow>) | undefined;
  /** When ntpo bot started reading a message it is still answering. */
  readonly replyingSince?: string | null | undefined;
  readonly onSend: (
    text: string,
    attachments?: ReadonlyArray<NtpoBotDraftAttachment>,
  ) => boolean | string | void;
  /** Sends an answer to the task whose question offered it. */
  readonly onSendToTask?:
    | ((
        taskId: ChannelTaskId,
        text: string,
        attachments?: ReadonlyArray<never>,
        questionId?: ChannelQuestionId,
      ) => boolean | string | void)
    | undefined;
  /** What ntpo bot's server takes with a message; null when it takes no files. */
  readonly attachmentSupport?: NtpoBotAttachmentSupport | null | undefined;
  readonly onRetryInput: (clientKey: string) => void;
  readonly onDiscardInput?: (clientKey: string) => void;
  /** Asks the server for its bot again, after a failure or a busy global agent. */
  readonly onRetryAvailability?: (() => void) | undefined;
  /** The old global agent, which keeps its coding view and history. */
  readonly legacyAgentRoute: GlobalAgentLegacyRoute | null;
  /** The bot thread was archived or deleted, here or on another device. */
  readonly removal?: NtpoBotRemoval | undefined;
  /** Checks the archive again after that check failed. */
  readonly onCheckAgain?: (() => void) | undefined;
  /** Brings an archived bot chat back. */
  readonly onUnarchive?: (() => void) | undefined;
  /** Brings a deleted member bot back, with its conversation. */
  readonly onRestore?: (() => void) | undefined;
  /** Only offer navigation when this connection confirmed a different bot chat. */
  readonly canOpenCurrentBot?: boolean | undefined;
  /** The environment whose bot history is shown, which can differ from a new home during a move. */
  readonly environmentId?: EnvironmentId | null | undefined;
  /** The right panel's toggle, for a header that has one. */
  readonly panelControls?: ReactNode | undefined;
}

/** ntpo bot as a messenger: bubbles and work cards, never tool calls. */
export function NtpoBotChatView(props: NtpoBotChatViewProps) {
  return props.source === undefined ? (
    <NtpoBotChatViewWithSource {...props} />
  ) : (
    <NtpoBotChatViewContent {...props} source={props.source} />
  );
}

function NtpoBotChatViewWithSource(props: NtpoBotChatViewProps) {
  const member = useNtpoBotMember();
  const source = useNtpoBotSource(
    props.projectionRef,
    member?.botId ?? "main",
    props.visibleTurnItems ?? [],
  );
  return <NtpoBotChatViewContent {...props} source={source} />;
}

function NtpoBotChatViewContent({
  source,
  projectionRef,
  visibleTurnItems,
  unreadSince,
  supportsTaskThreads = false,
  supportsTaskRetry = false,
  availability,
  homeMove,
  homeMoveError,
  canOperate,
  rows,
  replyingSince = null,
  onSend,
  onSendToTask,
  attachmentSupport = null,
  onRetryInput,
  rowsForTask,
  onDiscardInput,
  onRetryAvailability,
  legacyAgentRoute,
  removal = null,
  canOpenCurrentBot = false,
  environmentId = null,
  onUnarchive,
  onRestore,
  onCheckAgain,
  openHome = null,
  onHomeHandled,
  panelControls,
}: NtpoBotChatViewProps & { readonly source: ReturnType<typeof useNtpoBotSource> }) {
  const member = useNtpoBotMember();
  const [panelOpen, setPanelOpen] = useState(false);
  const noteWordings = useRetainedNoteWordings(
    environmentId,
    member?.botId ?? null,
    availability.kind === "ready" ? availability.bot.environmentId : null,
  );
  const accentStyle = useNtpoBotAccentStyle();
  const memberWaiting = useNtpoBotMemberWaitingCount(member);
  const title = useNtpoBotName();
  const mainName = useNtpoBotMainName();
  const picture = useNtpoBotPicture();
  const { viewRef, presentation, hidden } = useNtpoBotHomePresentation(panelOpen);
  const registerHomeDocked = useContext(NtpoBotHomeDockedRegistry);
  const registerHomeSheet = useContext(NtpoBotHomeSheetRegistry);
  const narrow = presentation === "sheet";
  const bot = availability.kind === "ready" ? availability.bot : null;
  const destination = member
    ? ntpoBotDraftDestination(member.environmentId, member.sessionThreadId)
    : projectionRef
      ? ntpoBotDraftDestination(projectionRef.environmentId, projectionRef.threadId)
      : bot
        ? ntpoBotDraftDestination(bot.environmentId, bot.threadId)
        : null;
  const routineLanding = useNtpoBotRoutineLanding(bot, panelOpen, () => setPanelOpen(true));
  const locale = useResearchLocale();
  const removed = removal !== null;
  const ready = availability.kind === "ready" && !removed;
  const canSend = !removed && canSendToNtpoBot(availability, canOperate);
  const acceptsFiles = canSend && attachmentSupport !== null;
  const composerRef = useRef<NtpoBotComposerHandle>(null);
  const homeRef = useRef<HTMLButtonElement>(null);
  const conversationRef = useRef<HTMLDivElement>(null);
  // Why the narrow sheet last closed: a draft action leaves focus in the message box and a file
  // takes focus itself, and Show in chat lands on its row; plain dismissal returns focus to the
  // chip that opened the sheet.
  const sheetClosedFor = useRef<"draft" | "file" | { readonly row: string } | null>(null);
  const sheetFinalFocus = () => {
    const reason = sheetClosedFor.current;
    sheetClosedFor.current = null;
    if (reason === "file") return false;
    if (typeof reason === "object" && reason !== null) {
      return centerNtpoBotRow(conversationRef.current, reason.row) ?? homeRef.current ?? true;
    }
    const field = reason === "draft" ? composerRef.current?.field() : null;
    if (!field) return homeRef.current ?? true;
    field.setSelectionRange(field.value.length, field.value.length);
    return field;
  };
  const botIdentity = `${environmentId ?? ""}:${member?.sessionThreadId ?? bot?.threadId ?? ""}`;
  // A bot or environment switch remounts Home, so its history walk starts over.
  const homeKey = ntpoBotHomeKey(bot?.environmentId ?? null, member?.botId ?? null);
  const [openedHomeEntry, setOpenedHomeEntry] = useState<string | null>(null);
  const [homeReturn, setHomeReturn] = useState<{
    taskId: import("@ntpo/contracts").ChannelTaskId;
    focusFrom: Element | null;
  } | null>(null);
  if (bot && openHome?.key === homeKey && openHome.entry !== openedHomeEntry) {
    setOpenedHomeEntry(openHome.entry);
    setHomeReturn(
      openHome.taskId === undefined
        ? null
        : { taskId: openHome.taskId, focusFrom: document.activeElement },
    );
    setPanelOpen(true);
  }
  // oxlint-disable-next-line ntpo/react-effect-budget -- Release the consumed history request after Home receives it.
  useEffect(() => {
    if (openHome !== null && openHome.entry === openedHomeEntry) onHomeHandled?.();
  }, [openHome, openedHomeEntry, onHomeHandled]);
  const sourceBotId = member?.botId ?? "main";
  const [lastSource, setLastSource] = useState<{
    identity: string;
    botId: string;
    environmentId: EnvironmentId;
  } | null>(() =>
    source.identity !== null && projectionRef != null
      ? {
          identity: source.identity,
          botId: sourceBotId,
          environmentId: projectionRef.environmentId,
        }
      : null,
  );
  if (source.identity !== null && projectionRef != null && source.identity !== lastSource?.identity)
    setLastSource({
      identity: source.identity,
      botId: sourceBotId,
      environmentId: projectionRef.environmentId,
    });
  const timelineIdentity =
    source.identity ??
    (projectionRef === null &&
    rows.length > 0 &&
    lastSource?.botId === sourceBotId &&
    (environmentId === null || lastSource.environmentId === environmentId)
      ? lastSource.identity
      : null) ??
    botIdentity;
  const { announcement, onExposure } = useNtpoBotReplyAnnouncement(timelineIdentity, source);
  const [local, setLocal] = useState<{
    identity: string;
    submissions: ReadonlyArray<NtpoBotLocalSubmission>;
    sends: number;
  }>({ identity: timelineIdentity, submissions: [], sends: 0 });
  if (local.identity !== timelineIdentity)
    setLocal({ identity: timelineIdentity, submissions: [], sends: 0 });
  const recordSubmission = (result: boolean | string | void) => {
    if (result !== false) {
      setLocal((previous) => ({
        identity: timelineIdentity,
        submissions:
          typeof result === "string"
            ? [
                ...(previous.identity === timelineIdentity ? previous.submissions : []),
                { key: result },
              ]
            : previous.identity === timelineIdentity
              ? previous.submissions
              : [],
        sends: previous.identity === timelineIdentity ? previous.sends + 1 : 1,
      }));
    }
    return result !== false;
  };
  const [replyTo, setReplyTo] = useNtpoBotDraftReply(destination, botIdentity);
  // Home in its sheet over a task would fill a message box nobody can see.
  const offerDraft = useStableCallback((text: string) => {
    const composer = composerRef.current;
    if (composer === null) return false;
    if (!composer.offerDraft(text)) {
      toastManager.add({
        type: "info",
        title: "Your message box already has a message. Send or clear it, then try again.",
      });
      return false;
    }
    if (narrow) {
      sheetClosedFor.current = "draft";
      setPanelOpen(false);
    }
    return true;
  });
  const onDraft = canSend && !hidden ? offerDraft : undefined;
  const notesRefreshKey = ntpoBotNotesRefreshKey(rows);
  // A Library file open in place of the conversation, for the bot it was opened from.
  const [viewing, setViewing] = useState<{
    readonly environmentId: EnvironmentId;
    readonly threadId: string;
    readonly file: ChannelBotArtifact;
  } | null>(null);
  const fileOpener = useRef<HTMLElement | null>(null);
  const openFile = bot
    ? (file: ChannelBotArtifact) => {
        fileOpener.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (narrow) {
          sheetClosedFor.current = "file";
          setPanelOpen(false);
        }
        setViewing({ environmentId: bot.environmentId, threadId: bot.threadId, file });
      }
    : () => {};
  const closeFile = () => {
    setViewing(null);
    const opener = fileOpener.current;
    fileOpener.current = null;
    // Focus returns to the Library row; on a narrow screen its sheet is gone, so to the composer.
    if (opener?.isConnected) opener.focus();
    else composerRef.current?.focus();
  };
  // Another bot, or this one moved to another server, closes the file for good; a bot that is
  // only briefly unavailable keeps it.
  if (
    viewing !== null &&
    bot !== null &&
    (viewing.environmentId !== bot.environmentId || viewing.threadId !== bot.threadId)
  ) {
    setViewing(null);
  }
  const shownFile =
    viewing !== null &&
    viewing.environmentId === bot?.environmentId &&
    viewing.threadId === bot.threadId
      ? viewing
      : null;
  // A routine run's reply in this chat, for Home's run popover; none while the chat is out of view.
  const showRunInChat = (inputId: string) => {
    if (hidden || shownFile !== null) return undefined;
    const rowId = ntpoBotRunReplyRow(visibleTurnItems ?? [], rows, inputId);
    if (rowId === null) return undefined;
    return () => {
      if (narrow) {
        sheetClosedFor.current = { row: rowId };
        setHomeReturn(null);
        setPanelOpen(false);
      } else {
        focusNtpoBotRow(conversationRef.current, rowId);
      }
    };
  };
  const [dragActive, setDragActive] = useState(false);
  // One value per bot server, so the reply file cards under every message skip re-rendering.
  const openFileStable = useStableCallback(openFile);
  const botEnvironmentId = bot?.environmentId ?? null;
  const fileOpening =
    botEnvironmentId === null ? null : { environmentId: botEnvironmentId, open: openFileStable };
  if (!acceptsFiles && dragActive) setDragActive(false);
  const addDroppedFiles = useStableCallback((files: File[]) =>
    composerRef.current?.addFiles(files),
  );
  const dropHandlers = makeWorkspaceFileDropHandlers({
    setDragActive,
    addFiles: addDroppedFiles,
    addFolders: () =>
      toastManager.add({
        type: "error",
        title: `Folders can't be attached to ${title}. Drop the files instead.`,
      }),
  });
  const { seed, setSeed, draftFor, routeDraft } = useNtpoBotDraftSeed(
    destination,
    member?.environmentId,
    member?.sessionThreadId,
  );
  const working = useContext(NtpoBotActivityContext);
  const reading = useNtpoBotReading(replyingSince);
  const headerStatus =
    removal === "archived"
      ? "Archived"
      : removal === "deleted"
        ? "Deleted"
        : removal === "unchecked"
          ? "Couldn't check this chat"
          : availability.kind === "ready"
            ? null
            : statusLine(availability);
  const refusedBy = ntpoBotRefusedBy(availability);
  const refusalStep = ntpoBotRefusalStep(availability);
  return (
    <div ref={viewRef} className="flex min-h-0 min-w-0 flex-1" style={accentStyle}>
      {noteWordings[0].size > 0 ? <HoldsNavigation /> : null}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="surface-glass relative">
          <OpenWorkspaces />
          <NtpoBotTab title={title}>
            <h1
              className={cn(
                "flex min-w-0 shrink-0",
                // Every header status is at least 2rem (32px) wide; a shorter one would cut a name that fits.
                headerStatus ? "max-w-[calc(100%-2.5rem)]" : "max-w-full",
              )}
            >
              <button
                type="button"
                ref={homeRef}
                aria-label={`${title} home`}
                aria-expanded={panelOpen}
                disabled={!bot}
                onClick={() => {
                  if (panelOpen) setHomeReturn(null);
                  setPanelOpen(!panelOpen);
                }}
                className="ntpo-name-capsule max-w-full min-w-0 text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="ntpo-name-avatar flex shrink-0">
                  {member ? (
                    <NtpoBotSessionAvatar
                      size="sm"
                      surface="chip"
                      chatOpen
                      emoji={picture.emoji}
                      accent={picture.accent}
                      waitingCount={memberWaiting}
                      threadRef={scopeThreadRef(member.environmentId, member.sessionThreadId)}
                      activity={reading ? { state: "reading" } : removed ? null : working}
                    />
                  ) : (
                    <NtpoBotMainAvatar
                      size="sm"
                      surface="chip"
                      chatOpen
                      emoji={picture.emoji}
                      activity={reading ? { state: "reading" } : removed ? null : working}
                    />
                  )}
                </span>
                <span className="min-w-0 truncate">{title}</span>
              </button>
            </h1>
            {headerStatus ? (
              <p className="truncate text-2xs text-muted-foreground">{headerStatus}</p>
            ) : null}
          </NtpoBotTab>
          <div aria-hidden className="w-9 shrink-0" />
          {panelControls}
        </WorkspacePageHeader>
        {availability.kind === "offline" ||
        availability.kind === "home_offline" ||
        availability.kind === "connecting" ? (
          <div
            role="status"
            className="border-b border-border px-4 py-2 text-sm text-muted-foreground"
          >
            {refusedBy !== null
              ? ntpoBotRefusedText(refusedBy)
              : availability.kind === "home_offline"
                ? ntpoBotOfflineHomeCopy(availability, mainName, locale)
                : availability.kind === "offline"
                  ? locale === "ko"
                    ? `${mainName}의 기기가 오프라인이에요. 다시 연결되면 메시지를 보낼 수 있어요.`
                    : `${mainName}'s computer is offline. You can send messages again once it reconnects.`
                  : locale === "ko"
                    ? `${mainName}에 연결하는 중…`
                    : `Connecting to ${mainName}…`}
            {refusalStep === null ? null : <span className="block">{refusalStep}</span>}
            {availability.kind === "home_offline" && homeMove && rows.length > 0 ? (
              <div className="mt-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={homeMove.busy}
                  onClick={homeMove.onMove}
                >
                  Move {mainName} to {homeMove.label}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        {homeMoveError ? (
          <p role="alert" className="px-4 py-2 text-sm text-muted-foreground">
            {homeMoveError}
          </p>
        ) : null}
        {rows.length > 0 &&
        availability.kind !== "ready" &&
        availability.kind !== "offline" &&
        availability.kind !== "home_offline" &&
        availability.kind !== "connecting" ? (
          <div role="status">
            <NtpoBotNotice
              availability={availability}
              onRetryAvailability={onRetryAvailability}
              legacyAgentRoute={legacyAgentRoute}
            />
          </div>
        ) : null}
        <div
          className="relative flex min-h-0 flex-1 flex-col"
          {...(acceptsFiles ? dropHandlers : {})}
        >
          {dragActive ? <WorkspaceFileDropOverlay /> : null}
          {shownFile !== null ? (
            <NtpoBotFileViewer
              key={`${shownFile.file.relativePath}:${shownFile.file.modifiedAt}`}
              environmentId={shownFile.environmentId}
              file={shownFile.file}
              onClose={closeFile}
            />
          ) : null}
          {/* Mounted before the first message, so the chat's first status is heard. */}
          <NtpoBotActivityStatus
            key={`${timelineIdentity}:activity`}
            replyingSince={removed ? null : replyingSince}
          />
          <NtpoBotReplyStatus
            key={`${timelineIdentity}:reply`}
            announcement={announcement}
            sends={local.identity === timelineIdentity ? local.sends : 0}
          />
          {/* The conversation stays mounted under an open file, so closing it keeps its place. */}
          <div
            ref={conversationRef}
            className={cn("flex min-h-0 flex-1 flex-col", shownFile !== null && "hidden")}
          >
            {/* An open file covers the conversation, so its activity lines stop reading. */}
            <NtpoBotStepsReader rows={rows} paused={shownFile !== null || hidden}>
              <NtpoBotOpenFileContext value={fileOpening}>
                <NtpoBotTypedAnswersScope
                  destination={destination}
                  routeDestination={destination}
                  visibleTurnItems={visibleTurnItems ?? NO_ITEMS}
                  mainChat
                >
                  {rows.length > 0 ? (
                    // History stays readable while the bot is unavailable; only sending stops.
                    <NtpoBotTimeline
                      key={timelineIdentity}
                      rows={rows}
                      baselineIds={source.baselineIds}
                      sourceIds={source.sourceIds}
                      onExposure={onExposure}
                      committedSends={source.committedSends}
                      submissions={local.identity === timelineIdentity ? local.submissions : []}
                      unreadSince={unreadSince}
                      onReply={
                        canSend
                          ? (text) => {
                              setReplyTo(text);
                              composerRef.current?.focus();
                            }
                          : undefined
                      }
                      environmentId={environmentId}
                      onOpenRoutine={routineLanding.openRoutine}
                      taskThreads={supportsTaskThreads}
                      retryEnvironmentId={supportsTaskRetry ? environmentId : null}
                      replyingSince={removed ? null : replyingSince}
                      onRetry={onRetryInput}
                      onDiscard={onDiscardInput}
                      onPick={
                        canSend
                          ? (answer, taskId, questionId) => {
                              const result =
                                taskId !== undefined && onSendToTask !== undefined
                                  ? onSendToTask(
                                      ChannelTaskId.make(taskId),
                                      answer,
                                      [],
                                      questionId === undefined
                                        ? undefined
                                        : ChannelQuestionId.make(questionId),
                                    )
                                  : onSend(answer);
                              return recordSubmission(result);
                            }
                          : undefined
                      }
                    />
                  ) : removal !== null ? (
                    <NtpoBotRemovedNotice
                      removal={removal}
                      availability={availability}
                      onRetryAvailability={onRetryAvailability}
                      canOpenCurrentBot={canOpenCurrentBot}
                      onUnarchive={onUnarchive}
                      onRestore={member ? onRestore : undefined}
                      memberName={member?.name ?? null}
                      onCheckAgain={onCheckAgain}
                    />
                  ) : (
                    <NtpoBotNotice
                      availability={availability}
                      homeMove={homeMove}
                      onRetryAvailability={onRetryAvailability}
                      legacyAgentRoute={legacyAgentRoute}
                      onSelectExample={
                        canSend
                          ? (text) => {
                              if (routeDraft !== null && destination !== null) {
                                routeDraft.update(destination, "text", () => text);
                                composerRef.current?.focus();
                              } else {
                                setSeed((previous) => ({
                                  text,
                                  nonce: (previous?.nonce ?? 0) + 1,
                                }));
                              }
                            }
                          : undefined
                      }
                    />
                  )}
                </NtpoBotTypedAnswersScope>
              </NtpoBotOpenFileContext>
            </NtpoBotStepsReader>
          </div>
          <NtpoBotNameRow composer={composerRef} />
          {member?.templateSetup !== undefined && (
            <NtpoBotTemplateRetry key={member.botId} bot={member} />
          )}
          {ready && !canOperate ? (
            <p className="mx-auto w-full max-w-3xl px-4 pb-2 text-xs text-muted-foreground">
              {ntpoBotReadOnlyNotice(locale)}
            </p>
          ) : null}
          <NtpoBotComposer
            ref={composerRef}
            key={`${draftFor.generation}:${seed?.nonce ?? 0}`}
            initialText={seed?.text ?? ""}
            routeDestination={destination}
            disabled={!canSend}
            botName={title}
            placeholder={ntpoBotComposerPlaceholder({
              botName: title,
              canSend,
              memberName: title,
              memberDeleted: false,
              openQuestion: ntpoBotOpenQuestionPlaceholder(rows),
              locale,
            })}
            attachmentSupport={attachmentSupport}
            modelPicker={
              member ? <NtpoBotMemberModelPicker member={member} /> : <NtpoBotModelPicker />
            }
            replyTo={replyTo}
            onClearReply={() => setReplyTo(null)}
            onSend={(text, attachments) => {
              const result = onSend(
                replyTo === null ? text : buildNtpoBotQuote(replyTo, text),
                attachments,
              );
              if (result !== false) setReplyTo(null);
              return recordSubmission(result);
            }}
          />
        </div>
      </div>
      {bot && panelOpen && presentation === "docked" && (
        <aside
          ref={registerHomeDocked}
          data-ntpo-bot-home-docked
          aria-label={`${title} work`}
          className="flex shrink-0 border-l border-border wco:pt-(--workspace-topbar-height)"
          style={{ width: NTPO_BOT_HOME_DOCKED_WIDTH }}
        >
          <NtpoBotRunInChat value={showRunInChat}>
            <NtpoBotWorkPanel
              key={homeKey}
              environmentId={bot.environmentId}
              threadId={bot.threadId}
              onDraft={onDraft}
              noteWordings={noteWordings}
              notesRefreshKey={notesRefreshKey}
              onClose={() => {
                setHomeReturn(null);
                setPanelOpen(false);
                // The chip says whether the panel is open, so closing hands control back to it.
                homeRef.current?.focus();
              }}
              peekRows={rowsForTask}
              peekSource={source}
              onRetryInput={onRetryInput}
              openFile={shownFile?.file.relativePath ?? null}
              onOpenFile={openFile}
              routineLanding={routineLanding.landing}
              homeReturn={homeReturn}
              onHomeReturnConsumed={() => setHomeReturn(null)}
            />
          </NtpoBotRunInChat>
        </aside>
      )}
      {bot && narrow && (
        <Sheet
          open={panelOpen}
          onOpenChange={(open) => {
            if (!open) setHomeReturn(null);
            setPanelOpen(open);
          }}
        >
          {/* A phone-width window gives the home the whole screen; wider, the chat stays beside it. */}
          <SheetPopup
            ref={registerHomeSheet}
            finalFocus={sheetFinalFocus}
            showCloseButton={false}
            className="max-sm:w-full max-sm:max-w-none wco:mt-(--workspace-topbar-height) wco:h-[calc(100%-var(--workspace-topbar-height))] wco:max-h-[calc(100%-var(--workspace-topbar-height))]"
          >
            <SheetTitle className="sr-only">{title} work</SheetTitle>
            <NtpoBotRunInChat value={showRunInChat}>
              <NtpoBotWorkPanel
                key={homeKey}
                environmentId={bot.environmentId}
                threadId={bot.threadId}
                onDraft={onDraft}
                noteWordings={noteWordings}
                notesRefreshKey={notesRefreshKey}
                onShowChat={() => {
                  setHomeReturn(null);
                  setPanelOpen(false);
                }}
                peekRows={rowsForTask}
                peekSource={source}
                onRetryInput={onRetryInput}
                openFile={shownFile?.file.relativePath ?? null}
                onOpenFile={openFile}
                routineLanding={routineLanding.landing}
                homeReturn={homeReturn}
                onHomeReturnConsumed={() => setHomeReturn(null)}
              />
            </NtpoBotRunInChat>
          </SheetPopup>
        </Sheet>
      )}
    </div>
  );
}

function statusLine(availability: NtpoBotAvailability): string {
  switch (availability.kind) {
    case "ready":
      return "Answers here, works in its own threads";
    case "connecting":
      return "Connecting…";
    case "offline":
    case "home_offline":
      return availability.refused === true ? "Not accepted" : "Offline";
    case "legacy_active":
      return "Waiting for the global agent";
    case "error":
      return "Couldn't connect";
    case "unsupported":
      return "Not available on this server";
  }
}

const exampleIcons = [ChartNoAxesColumnIcon, ListChecksIcon, ActivityIcon];

function NtpoBotNotice({
  availability,
  homeMove,
  onRetryAvailability,
  legacyAgentRoute,
  onSelectExample,
}: {
  readonly availability: NtpoBotAvailability;
  readonly onRetryAvailability: (() => void) | undefined;
  readonly legacyAgentRoute: GlobalAgentLegacyRoute | null;
  readonly homeMove?: NtpoBotChatViewProps["homeMove"];
  readonly onSelectExample?: ((text: string) => void) | undefined;
}) {
  const locale = useResearchLocale();
  const member = useNtpoBotMember();
  const picture = useNtpoBotPicture();
  const openName = useNtpoBotName();
  const mainName = useNtpoBotMainName();
  const copy = ntpoBotNoticeCopy(availability, mainName, openName, locale);
  const { title, description, retryLabel } =
    member !== null && availability.kind === "ready"
      ? {
          ...copy,
          title: member.name,
          description: member.purpose || ntpoBotMemberDefaultPurpose(locale),
        }
      : copy;
  const actions: ReactNode[] = [];
  if (availability.kind === "home_offline" && homeMove)
    actions.push(
      <Button
        key="move"
        size="sm"
        variant="outline"
        disabled={homeMove.busy}
        onClick={homeMove.onMove}
      >
        Move {mainName} to {homeMove.label}
      </Button>,
    );
  if (retryLabel !== null && onRetryAvailability !== undefined) {
    actions.push(
      <Button key="retry" size="sm" variant="outline" onClick={onRetryAvailability}>
        {retryLabel}
      </Button>,
    );
  }
  if (legacyAgentRoute !== null && availability.kind !== "ready") {
    actions.push(
      <Button
        key="legacy"
        size="sm"
        variant="outline"
        render={
          legacyAgentRoute.kind === "thread" ? (
            <Link
              to="/$environmentId/$threadId"
              params={{
                environmentId: legacyAgentRoute.environmentId,
                threadId: legacyAgentRoute.threadId,
              }}
            />
          ) : (
            <Link to="/draft/$draftId" params={{ draftId: legacyAgentRoute.draftId }} />
          )
        }
      >
        Open global agent
      </Button>,
    );
  }
  return (
    <Empty className="min-h-0 flex-1 justify-center-safe scrollbar-gutter-both overflow-y-auto">
      <EmptyHeader className="max-w-sm shrink-0">
        <NtpoBotAvatar
          photoKey={
            member
              ? botPictureKey(member.environmentId, member.sessionThreadId)
              : availability.kind === "ready"
                ? botPictureKey(availability.bot.environmentId, availability.bot.threadId)
                : undefined
          }
          size="lg"
          emoji={picture.emoji}
          accent={picture.accent}
          className={cn("mx-auto mb-3", member === null && "rounded-lg border-transparent")}
        />
        <EmptyTitle className="wrap-anywhere">{title}</EmptyTitle>
        <EmptyDescription className="break-keep wrap-anywhere">{description}</EmptyDescription>
      </EmptyHeader>
      {availability.kind === "ready" && onSelectExample && member === null ? (
        <div className="flex w-full max-w-[22rem] shrink-0 flex-col gap-1.5">
          {ntpoBotExamples(locale).map((example, index) => {
            const Icon = exampleIcons[index] ?? ActivityIcon;
            return (
              <button
                key={example}
                type="button"
                className="group flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-md bg-foreground/5 px-3 py-2 text-left text-sm leading-5 text-pretty break-keep text-foreground transition-colors hover:bg-foreground/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-foreground/15 pointer-coarse:min-h-11"
                onClick={() => onSelectExample(example)}
              >
                <Icon
                  aria-hidden
                  className="size-4.5 shrink-0 text-muted-foreground group-hover:text-foreground"
                />
                <span className="min-w-0 flex-1 wrap-anywhere">{example}</span>
                <ArrowUpLeftIcon
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground/70 group-hover:text-foreground"
                />
              </button>
            );
          })}
        </div>
      ) : null}
      {actions.length > 0 ? (
        <EmptyContent>
          <div className="flex flex-wrap justify-center gap-2">{actions}</div>
        </EmptyContent>
      ) : null}
    </Empty>
  );
}
