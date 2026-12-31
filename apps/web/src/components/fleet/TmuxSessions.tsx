import type { DesktopTmuxPane } from "@ntpo/contracts";
import { useState } from "react";
import {
  ArrowRightIcon,
  ChevronDownIcon,
  CpuIcon,
  LayersIcon,
  MessageSquareIcon,
  RefreshCwIcon,
  TerminalIcon,
  XIcon,
} from "../solar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { cn } from "../../lib/utils";
import { ProviderLogo } from "../chat/ProviderLogo";
import { panePriority, paneStatus, type PaneStatus } from "./deviceTasks";
import { TmuxSessionDelete } from "./TmuxSessionDelete";
import { FleetPhasePill, FleetStatusText, logoDriver } from "./FleetTopologyNodes";
import {
  fleetWorkPhaseLabel,
  isComputeProgram,
  paneWorkPhase,
  programOf,
  type FleetGpuOptions,
} from "./fleetTopologyModel";
import {
  tmuxAgentDriver,
  tmuxContinueDescription,
  tmuxContinueLabel,
  tmuxCwdLabel,
  type TmuxContinueMode,
} from "./tmuxChatTakeover";

/** What a pane without a research phase is doing. */
const quietLabels: Partial<Record<PaneStatus, readonly [string, string]>> = {
  working: ["실행 중", "Running"],
  running: ["실행 중", "Running"],
  idle: ["대기", "Idle"],
  failed: ["실패", "Failed"],
  ended: ["종료", "Exited"],
};

function paneStateLabel(
  pane: DesktopTmuxPane,
  ko: boolean,
  gpuOptions?: FleetGpuOptions | undefined,
): string {
  const phase = paneWorkPhase(pane, gpuOptions);
  if (phase !== null) return fleetWorkPhaseLabel(phase, ko);
  return quietLabels[paneStatus(pane)]?.[ko ? 0 : 1] ?? "";
}

function PaneState({
  pane,
  ko,
  gpuOptions,
}: {
  readonly pane: DesktopTmuxPane;
  readonly ko: boolean;
  readonly gpuOptions?: FleetGpuOptions | undefined;
}) {
  const phase = paneWorkPhase(pane, gpuOptions);
  if (phase !== null) return <FleetPhasePill phase={phase} ko={ko} />;
  return (
    <FleetStatusText
      label={paneStateLabel(pane, ko, gpuOptions)}
      failed={paneStatus(pane) === "failed"}
    />
  );
}

export type PaneLog = { key: string; screen?: string; error?: string };

function commandIcon(pane: DesktopTmuxPane) {
  const program = pane.jobState ? "" : programOf(pane.command).toLowerCase();
  const driver = logoDriver(program);
  if (driver !== null) return <ProviderLogo driver={driver} className="size-4" />;
  const Icon = pane.jobState || isComputeProgram(program) ? CpuIcon : TerminalIcon;
  return <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />;
}

function scrollToLatest(node: HTMLPreElement | null) {
  if (node) node.scrollTop = node.scrollHeight;
}

export function TmuxSessions({
  alias,
  rows,
  expandIdle = false,
  gpuOptions,
  panes,
  ko,
  view,
  busy,
  readLog,
  close,
  attach,
  onContinueInChat,
  continueMode = "server",
  resumingKey,
}: {
  alias: string;
  /** Flat rows for a server section that already names the server, with idle shells folded. */
  rows: boolean;
  /** Shows idle shells at once, for a search that asked for one. */
  expandIdle?: boolean;
  gpuOptions?: FleetGpuOptions | undefined;
  panes: readonly DesktopTmuxPane[];
  ko: boolean;
  view: PaneLog | null;
  busy: boolean;
  readLog: (pane: DesktopTmuxPane) => void;
  close: () => void;
  attach: ((pane: DesktopTmuxPane) => void) | undefined;
  /** Continues a live Claude or Codex pane as a chat. */
  onContinueInChat?: ((pane: DesktopTmuxPane) => void) | undefined;
  /** Over SSH a takeover only drafts a request on this device, so it is named that way. */
  continueMode?: TmuxContinueMode | undefined;
  /** The pane whose takeover is under way. */
  resumingKey?: string | null | undefined;
}) {
  const [idleShown, showIdle] = useState(false);
  const sortedPanes = [...panes].sort((a, b) => panePriority(a) - panePriority(b));
  const sessions = new Map<string, DesktopTmuxPane[]>();
  const jobs = [];
  for (const pane of sortedPanes) {
    if (pane.jobState) {
      jobs.push(pane);
      continue;
    }
    const group = sessions.get(pane.session);
    if (group) group.push(pane);
    else sessions.set(pane.session, [pane]);
  }
  const selected = sortedPanes.find((p) => p.key === view?.key);
  const number = (p: DesktopTmuxPane) => p.window + "." + p.index;
  const refresh = ko ? "로그 새로고침" : "Refresh log";
  const idle = rows ? sortedPanes.filter((p) => paneStatus(p) === "idle") : [];
  const listed = sortedPanes.filter((p) => !idle.includes(p));
  // Rows have no session card, so the first row of a session carries its delete button.
  const deletes = rows && window.desktopBridge?.closeTmuxSession !== undefined;
  const deletable = new Set(
    deletes ? [...sessions.values()].flatMap(([first]) => first?.key ?? []) : [],
  );
  const deleteSlot = (p: DesktopTmuxPane) =>
    deletes ? (
      <div className="flex w-10 shrink-0 justify-center">
        {deletable.has(p.key) ? (
          <TmuxSessionDelete alias={alias} session={p.session} name={p.name} ko={ko} />
        ) : null}
      </div>
    ) : null;
  const row = (p: DesktopTmuxPane) => {
    const state = paneStateLabel(p, ko, gpuOptions);
    const logOnly = p.dead || !!p.jobState;
    const action = logOnly ? (ko ? "로그 보기" : "View log") : ko ? "터미널 열기" : "Open terminal";
    // A session's own card already carries its name.
    const named = rows || !!p.jobState;
    const title = named ? p.name : p.command;
    const shared = (sessions.get(p.session)?.length ?? 0) > 1;
    const agentDriver = tmuxAgentDriver(p);
    const labels = p.jobState
      ? [ko ? "백그라운드" : "Background"]
      : named
        ? [p.command === p.name ? "" : p.command, shared ? number(p) : ""]
        : [number(p)];
    const tags = new Set([...labels, tmuxCwdLabel(p.cwd, p.name) ?? ""].filter(Boolean));
    const info = (
      <>
        {commandIcon(p)}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-baseline gap-2">
            <span
              className={cn(
                "min-w-0 truncate text-sm text-foreground",
                named ? "font-medium" : "font-mono",
                p.active && "font-medium",
              )}
            >
              {title}
            </span>
            {[...tags].map((tag) => (
              <span
                key={tag}
                className={cn(
                  "min-w-0 truncate text-xs text-muted-foreground",
                  !p.jobState && "font-mono",
                  rows && "hidden @md/list:block",
                )}
              >
                {tag}
              </span>
            ))}
          </span>
          {p.preview ? (
            <span className="truncate font-mono text-meta text-muted-foreground">{p.preview}</span>
          ) : null}
        </span>
      </>
    );
    if (agentDriver !== null && !logOnly && onContinueInChat !== undefined) {
      const resuming = resumingKey === p.key;
      const overSsh = continueMode === "ssh";
      const continueLabel = tmuxContinueLabel(continueMode, ko);
      const resumingLabel = overSsh
        ? ko
          ? "작성 중…"
          : "Drafting…"
        : ko
          ? "불러오는 중…"
          : "Importing…";
      return (
        <div
          key={p.key}
          className={cn(
            "flex w-full min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5",
            rows ? "min-h-10 py-2 pl-4" : "min-h-9 rounded-md px-2 py-1.5",
            rows && !deletes && "pr-4",
          )}
        >
          <div className="flex min-w-40 flex-1 items-center gap-2.5">{info}</div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <PaneState pane={p} ko={ko} gpuOptions={gpuOptions} />
            {attach ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="compact"
                      variant="outline"
                      disabled={busy}
                      aria-label={ko ? `${p.name} 터미널 열기` : `Open ${p.name} terminal`}
                      onClick={() => attach(p)}
                    >
                      <TerminalIcon aria-hidden className="size-3.5" />
                      {ko ? "터미널 열기" : "Open terminal"}
                    </Button>
                  }
                />
                <TooltipPopup>{ko ? "터미널로 열기" : "Open in terminal"}</TooltipPopup>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="compact"
                    variant="ghost-muted"
                    disabled={busy || (resumingKey !== null && resumingKey !== undefined)}
                    aria-busy={resuming}
                    aria-label={
                      ko
                        ? `${p.name} ${continueLabel}`
                        : overSsh
                          ? `${continueLabel} for ${p.name}`
                          : `Continue ${p.name} in chat`
                    }
                    onClick={() => onContinueInChat(p)}
                  >
                    <MessageSquareIcon aria-hidden className="size-3.5" />
                    {resuming ? resumingLabel : continueLabel}
                  </Button>
                }
              />
              <TooltipPopup>
                {tmuxContinueDescription(continueMode, programOf(p.command), ko)}
              </TooltipPopup>
            </Tooltip>
            {deleteSlot(p)}
          </div>
        </div>
      );
    }
    const line = (
      <button
        key={p.key}
        type="button"
        disabled={busy || (!logOnly && !attach)}
        aria-label={
          p.jobState
            ? [p.name, ko ? "백그라운드" : "Background", state].join(" ")
            : [p.name, ko ? "창" : "Window", number(p), p.command, state, action]
                .filter(Boolean)
                .join(" ")
        }
        aria-pressed={logOnly ? selected?.key === p.key : undefined}
        onClick={() => (logOnly ? readLog(p) : attach?.(p))}
        className={cn(
          "group flex w-full min-w-0 items-center gap-2.5 text-left outline-hidden enabled:hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-60 aria-pressed:bg-accent",
          rows ? "min-h-10 px-4 py-2" : "min-h-9 rounded-md px-2 py-1.5",
        )}
      >
        {info}
        <PaneState pane={p} ko={ko} gpuOptions={gpuOptions} />
        <span className="flex shrink-0 items-center gap-1 text-meta text-muted-foreground group-enabled:group-hover:text-foreground">
          <span className="hidden @md/list:inline">
            {logOnly ? action : ko ? (rows ? "열기" : "접속") : rows ? "Open" : "Attach"}
          </span>
          <ArrowRightIcon aria-hidden className="size-3.5" />
        </span>
      </button>
    );
    if (!deletes) return line;
    return (
      <div key={p.key} className="flex min-w-0 items-center">
        <div className="min-w-0 flex-1">{line}</div>
        {deleteSlot(p)}
      </div>
    );
  };
  return (
    <div className={cn("@container/list min-w-0", !rows && "mt-1 grid gap-2")}>
      {!rows && sessions.size > 0 && (
        <div className="flex items-baseline gap-2">
          <h4 className="text-sm font-medium">{ko ? "tmux 세션" : "tmux sessions"}</h4>
          <span className="text-xs text-muted-foreground">
            {ko
              ? `세션 ${sessions.size}개 · 창 ${sortedPanes.length - jobs.length}개`
              : `${sessions.size} sessions · ${sortedPanes.length - jobs.length} panes`}
          </span>
        </div>
      )}
      {rows ? (
        <div className="min-w-0">
          {listed.map(row)}
          {expandIdle ? idle.map(row) : null}
          {idle.length > 0 && !expandIdle ? (
            <Collapsible open={idleShown} onOpenChange={showIdle}>
              <CollapsibleTrigger className="flex min-h-9 w-full items-center gap-2.5 px-4 text-left text-muted-foreground outline-hidden hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <ChevronDownIcon
                  aria-hidden
                  className={cn(
                    "size-4 shrink-0 motion-safe:transition-transform",
                    idleShown && "rotate-180",
                  )}
                />
                <span className="text-meta">
                  {idleShown
                    ? ko
                      ? "대기 세션 숨기기"
                      : "Hide idle sessions"
                    : ko
                      ? `대기 세션 ${idle.length}개 보기`
                      : idle.length === 1
                        ? "Show 1 idle session"
                        : `Show ${idle.length} idle sessions`}
                </span>
              </CollapsibleTrigger>
              <CollapsiblePanel>{idle.map(row)}</CollapsiblePanel>
            </Collapsible>
          ) : null}
        </div>
      ) : (
        <div className="grid max-h-104 min-w-0 grid-cols-1 gap-2 overflow-y-auto @lg/list:grid-cols-2">
          {[...sessions].map(([id, group]) => {
            const first = group[0];
            if (!first) return null;
            return (
              <section
                aria-label={first.name}
                key={id}
                className="min-w-0 rounded-xl border border-border/70 bg-card p-1.5"
              >
                <header className="flex min-w-0 items-center gap-2 px-2 py-1.5">
                  <LayersIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <h5 className="min-w-0 flex-1 text-sm font-medium wrap-anywhere">{first.name}</h5>
                  <TmuxSessionDelete alias={alias} session={id} name={first.name} ko={ko} />
                </header>
                {group.map(row)}
              </section>
            );
          })}
          {jobs.map(row)}
        </div>
      )}
      {selected && view && (
        <section
          aria-label={ko ? "작업 로그" : "Task log"}
          className={cn(
            "flex min-w-0 flex-col",
            rows
              ? "border-t border-border/60"
              : "overflow-hidden rounded-xl border border-border bg-card",
          )}
        >
          <header
            className={cn(
              "flex min-w-0 items-center gap-2 border-b border-border/70 py-2",
              rows ? "px-4" : "px-3",
            )}
          >
            {commandIcon(selected)}
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {selected.name}
              {!selected.jobState && " · " + number(selected) + " · " + selected.command}
            </span>
            {!selected.dead && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="icon-sm"
                      variant="ghost-muted"
                      aria-label={refresh}
                      disabled={busy}
                      onClick={() => readLog(selected)}
                    >
                      <RefreshCwIcon aria-hidden />
                    </Button>
                  }
                />
                <TooltipPopup>{refresh}</TooltipPopup>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={ko ? "닫기" : "Close"}
                    onClick={close}
                  >
                    <XIcon aria-hidden />
                  </Button>
                }
              />
              <TooltipPopup>{ko ? "닫기" : "Close"}</TooltipPopup>
            </Tooltip>
          </header>
          {busy ? (
            <p role="status" className="min-h-36 flex-1 p-4 text-xs text-muted-foreground">
              {ko ? "출력을 불러오는 중…" : "Loading output…"}
            </p>
          ) : view.error ? (
            <p role="alert" className="flex-1 p-4 text-sm text-destructive-foreground">
              {view.error}
            </p>
          ) : (
            <pre
              dir="ltr"
              tabIndex={0}
              ref={scrollToLatest}
              key={view.key}
              className="max-h-72 min-h-36 flex-1 overflow-auto bg-background p-4 font-mono text-xs leading-relaxed outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {view.screen || (ko ? "출력이 없어요." : "No output.")}
            </pre>
          )}
        </section>
      )}
    </div>
  );
}
