import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopeProjectRef,
  scopedThreadKey,
} from "@ntpo/client-runtime/environment";
import { resolveUserMessagePresentation } from "@ntpo/client-runtime/user-message";
import type { OrchestrationV2ProjectedTurnItem, ScopedThreadRef } from "@ntpo/contracts";
import { shouldPreserveAssistantLineBreaks } from "@ntpo/shared/markdownPipeline";
import ChatMarkdown from "~/components/ChatMarkdown";
import { ChartActionContext } from "~/components/chat/chartActionContext";
import { ProviderLogo } from "~/components/chat/ProviderLogo";
import { ServerMonitorBar } from "~/components/chat/ServerMonitorBar";
import {
  sideChatParentStatus,
  type SideChatParentTone,
} from "~/components/sideChat/sideChat.logic";
import { ArrowRightIcon, MessageSquareIcon } from "~/components/solar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectTrigger,
} from "~/components/ui/select";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useThreadRouteRef } from "~/hooks/useThreadRouteTarget";
import { cn } from "~/lib/utils";
import {
  useAssistantMessageText,
  useProject,
  useQuietThreadShell,
  useThreadStatus,
  useTimelineVisibleTurnItems,
} from "~/state/entities";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { environmentThreadDetails, environmentThreadShells } from "~/state/threads";
import { useResearchLocale } from "../i18n";
import { CloseSplitButton } from "./DualPaneSplitHost";
import { useDualPaneSplitStore } from "./dualPaneSplitStore";
import { splitServers } from "./splitThreads";
import { inferThreadDriver } from "./threadDriver";
import { useOpenSplitThread } from "./useOpenSplitThread";

/** The pane follows the end of a conversation; the main pane holds all of it. */
const RECENT_MESSAGES = 24;

const STATUS_VARIANT = {
  active: "info",
  attention: "warning",
  idle: "secondary",
  error: "error",
} as const satisfies Record<SideChatParentTone, string>;

const STATUS_KO: Record<string, string> = {
  "Needs approval": "승인 필요",
  "Needs input": "답변 필요",
  Starting: "시작 중",
  Working: "작업 중",
  "Goal paused": "목표 멈춤",
  Interrupted: "중단됨",
  Failed: "실패",
  Idle: "대기 중",
};

/**
 * A second conversation, read-only: another ChatView would compete with the main one for the
 * route, the keyboard shortcuts and the composer.
 */
export default function DualPaneThread({ thread }: { readonly thread: ScopedThreadRef }) {
  const ko = useResearchLocale() === "ko";
  const key = scopedThreadKey(thread);
  const main = useThreadRouteRef();
  const shownInMain = main !== null && scopedThreadKey(main) === key;
  const shell = useQuietThreadShell(thread);
  const openThread = useOpenSplitThread(thread);
  const status = shell && sideChatParentStatus(shell);
  const askInThread = (prompt: string) => {
    const drafts = useComposerDraftStore.getState();
    const unsent = drafts.getComposerDraft(thread)?.prompt.trimEnd();
    drafts.setPrompt(thread, unsent ? `${unsent}\n${prompt}` : prompt);
    openThread();
  };
  return (
    <section
      aria-label={ko ? "나란히 보는 대화" : "Second conversation"}
      className="@container/dual-pane flex min-h-0 min-w-0 flex-1 flex-col bg-background"
    >
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border/70 px-3">
        <ThreadSwitcher thread={thread} mainKey={main && scopedThreadKey(main)} />
        {status ? (
          <Badge variant={STATUS_VARIANT[status.tone]}>
            {ko ? (STATUS_KO[status.label] ?? status.label) : status.label}
          </Badge>
        ) : null}
        {shell && !shownInMain ? (
          <Button size="xs" variant="outline" onClick={openThread}>
            <ArrowRightIcon aria-hidden />
            {ko ? "이 대화로 이동" : "Open full"}
          </Button>
        ) : null}
        <CloseSplitButton />
      </header>
      {shownInMain ? (
        <PaneNotice>
          {ko
            ? "왼쪽에 열려 있는 대화예요. 위에서 다른 대화를 골라 주세요."
            : "This conversation is open on the left. Pick another one above."}
        </PaneNotice>
      ) : (
        <>
          <ServerMonitorBar key={thread.environmentId} environmentId={thread.environmentId} />
          <ChartActionContext value={askInThread}>
            <RecentMessages key={key} thread={thread} />
          </ChartActionContext>
        </>
      )}
    </section>
  );
}

function ThreadSwitcher({
  thread,
  mainKey,
}: {
  readonly thread: ScopedThreadRef;
  readonly mainKey: string | null;
}) {
  const ko = useResearchLocale() === "ko";
  const shells = useAtomValue(environmentThreadShells.navigationThreadShellsAtom);
  const environments = useAtomValue(fleetPageEnvironmentsAtom);
  const shell = useQuietThreadShell(thread);
  const key = scopedThreadKey(thread);
  const environment = environments.find((entry) => entry.environmentId === thread.environmentId);
  const connected = environment !== undefined && environment.connected !== false;
  const servers = splitServers({
    shells,
    environments,
    mainThreadKey: mainKey,
    shownThreadKey: key,
  });
  const status = connected
    ? ko
      ? "서버 연결됨"
      : "Server connected"
    : ko
      ? "서버 연결 안 됨"
      : "Server not connected";
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <span
        role="img"
        aria-label={status}
        className={cn(
          "size-2 shrink-0 rounded-full",
          connected ? "bg-success" : "border border-muted-foreground",
        )}
      />
      <Select
        value={key}
        onValueChange={(value) => {
          const next = value === null ? null : parseScopedThreadKey(value);
          if (next) useDualPaneSplitStore.getState().setSecondaryThread(next);
        }}
      >
        <SelectTrigger
          variant="ghost"
          size="xs"
          className="min-w-0"
          aria-label={ko ? "나란히 볼 대화 고르기" : "Choose the second conversation"}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <ThreadLogo selection={shell?.modelSelection} />
            {environment ? (
              <span className="hidden max-w-24 shrink-0 truncate text-muted-foreground @md/dual-pane:inline">
                {environment.label}
              </span>
            ) : null}
            <span className="truncate">
              {shell?.title ?? (ko ? "대화 고르기" : "Choose a conversation")}
            </span>
          </span>
        </SelectTrigger>
        <SelectPopup alignItemWithTrigger={false}>
          {servers.map((server) => (
            <SelectGroup key={server.environmentId}>
              <SelectGroupLabel>{server.label}</SelectGroupLabel>
              {server.threads.map((entry) => (
                <SelectItem key={entry.key} value={entry.key}>
                  <span className="flex max-w-72 min-w-0 items-center gap-2">
                    <ThreadLogo selection={entry.shell.modelSelection} />
                    <span className="truncate">{entry.shell.title}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}

function ThreadLogo({
  selection,
}: {
  readonly selection: Parameters<typeof inferThreadDriver>[0];
}) {
  const driver = inferThreadDriver(selection);
  return driver ? (
    <ProviderLogo driver={driver} className="size-3.5" />
  ) : (
    <MessageSquareIcon aria-hidden className="size-3.5" />
  );
}

function isMessage(row: OrchestrationV2ProjectedTurnItem) {
  const { item } = row;
  if (item.type === "assistant_message") return item.streaming || item.text.trim() !== "";
  return item.type === "user_message";
}

function RecentMessages({ thread }: { readonly thread: ScopedThreadRef }) {
  const ko = useResearchLocale() === "ko";
  const shell = useQuietThreadShell(thread);
  const project = useProject(shell ? scopeProjectRef(thread.environmentId, shell.projectId) : null);
  const messages = useTimelineVisibleTurnItems(thread).filter(isMessage);
  const recent = messages.slice(-RECENT_MESSAGES);
  if (recent.length === 0) return <EmptyPane thread={thread} />;
  return (
    // Reversed, the scroll position is measured from the end, so new text stays in view.
    <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain">
      <div className="mb-auto flex w-full flex-col gap-5 px-4 py-4">
        {messages.length > recent.length ? (
          <p className="text-center text-meta text-muted-foreground">
            {ko
              ? "최근 메시지만 보여요. 이전 내용은 이 대화로 이동해서 확인해 주세요."
              : "Showing recent messages. Open the conversation in full for the rest."}
          </p>
        ) : null}
        <ol aria-label={ko ? "최근 메시지" : "Recent messages"} className="flex flex-col gap-5">
          {recent.map((row) => (
            <MessageRow
              key={`${row.sourceThreadId}:${row.item.id}`}
              row={row}
              thread={thread}
              cwd={shell?.worktreePath ?? project?.workspaceRoot}
            />
          ))}
        </ol>
      </div>
    </div>
  );
}

function MessageRow({
  row,
  thread,
  cwd,
}: {
  readonly row: OrchestrationV2ProjectedTurnItem;
  readonly thread: ScopedThreadRef;
  readonly cwd: string | undefined;
}) {
  const ko = useResearchLocale() === "ko";
  const { item } = row;
  const streaming = item.type === "assistant_message" && item.streaming;
  const liveText = useAssistantMessageText(streaming ? thread : null, row);
  if (item.type === "user_message") {
    const { text } = resolveUserMessagePresentation({ ...item, id: item.messageId, role: "user" });
    return (
      <li className="flex flex-col items-end">
        <span className="sr-only">{ko ? "보낸 메시지" : "Sent message"}</span>
        <p className="max-w-4/5 rounded-xl bg-muted px-3 py-2 text-sm whitespace-pre-wrap wrap-anywhere text-foreground">
          {text ||
            (ko ? `첨부 파일 ${item.attachments.length}개` : `${item.attachments.length} attached`)}
        </p>
      </li>
    );
  }
  if (item.type !== "assistant_message") return null;
  const text = liveText ?? item.text;
  return (
    <li className="min-w-0">
      <span className="sr-only">{ko ? "에이전트 답변" : "Agent reply"}</span>
      <ChatMarkdown
        text={text}
        cwd={cwd}
        threadRef={thread}
        isStreaming={streaming}
        streamingId={item.messageId}
        lineBreaks={shouldPreserveAssistantLineBreaks(text)}
        // A file opens in its own thread's panel, which this pane does not have.
        fileActions={false}
      />
    </li>
  );
}

function EmptyPane({ thread }: { readonly thread: ScopedThreadRef }) {
  const ko = useResearchLocale() === "ko";
  const status = useThreadStatus(thread);
  const error = useAtomValue(environmentThreadDetails.errorAtom(thread));
  const disconnected = useAtomValue(fleetPageEnvironmentsAtom, (environments) =>
    environments.some(
      (entry) => entry.environmentId === thread.environmentId && entry.connected === false,
    ),
  );
  if (status === "deleted")
    return (
      <PaneNotice>
        {ko
          ? "삭제된 대화예요. 위에서 다른 대화를 골라 주세요."
          : "This conversation was deleted. Pick another one above."}
      </PaneNotice>
    );
  if (disconnected)
    return (
      <PaneNotice>
        {ko
          ? "서버에 연결되면 대화를 보여 드릴게요."
          : "The conversation appears once its server connects."}
      </PaneNotice>
    );
  if (error !== null)
    return (
      <PaneNotice>
        {ko
          ? "대화를 불러오지 못했어요. 이 대화로 이동해서 확인해 주세요."
          : "Could not load the conversation. Open it in full to check."}
      </PaneNotice>
    );
  return (
    <PaneNotice>
      {status === "live"
        ? ko
          ? "아직 메시지가 없어요."
          : "No messages yet."
        : ko
          ? "대화를 불러오고 있어요."
          : "Loading the conversation."}
    </PaneNotice>
  );
}

function PaneNotice({ children }: { readonly children: string }) {
  return (
    <p role="status" className="m-auto px-6 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}
