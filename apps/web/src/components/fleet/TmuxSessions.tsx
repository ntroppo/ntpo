import type { DesktopTmuxPane } from "@ntpo/contracts";
import {
  ArrowRightIcon,
  CpuIcon,
  LayersIcon,
  RefreshCwIcon,
  TerminalIcon,
  UsersIcon,
  XIcon,
} from "../solar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { Button } from "../ui/button";
import { cn } from "../../lib/utils";
import { ProviderLogo } from "../chat/ProviderLogo";
import { panePriority, paneStatus, type PaneStatus } from "./deviceTasks";

const statusMeta: Record<
  PaneStatus,
  {
    readonly label: readonly [string, string];
    readonly badgeClass?: string;
    readonly dotClass?: string;
  }
> = {
  needs_approval: {
    label: ["승인 필요", "Needs approval"],
    badgeClass:
      "rounded-full bg-destructive/15 px-2 py-0.5 font-medium text-destructive-foreground",
    dotClass: "bg-destructive",
  },
  waiting_input: {
    label: ["답변 대기", "Waiting for reply"],
    badgeClass: "rounded-full bg-warning/15 px-2 py-0.5 font-medium text-warning-foreground",
    dotClass: "bg-warning",
  },
  working: {
    label: ["작업 중", "Working"],
    badgeClass: "rounded-full bg-success/15 px-2 py-0.5 font-medium text-success-foreground",
    dotClass: "bg-success",
  },
  running: {
    label: ["실행 중", "Running"],
    dotClass: "bg-success",
  },
  idle: {
    label: ["대기", "Idle"],
  },
  done: {
    label: ["완료", "Completed"],
  },
  failed: {
    label: ["실패", "Failed"],
    badgeClass:
      "rounded-full bg-destructive/15 px-2 py-0.5 font-medium text-destructive-foreground",
  },
  ended: {
    label: ["종료", "Exited"],
  },
  unknown: {
    label: ["확인 필요", "Unknown"],
    badgeClass: "rounded-full bg-warning/15 px-2 py-0.5 font-medium text-warning-foreground",
    dotClass: "bg-warning",
  },
};

export type PaneLog = { key: string; screen?: string; error?: string };

const agentDrivers = new Map([
  ["claude", "claudeAgent"],
  ["codex", "codex"],
]);

function commandIcon(command: string) {
  const driver = agentDrivers.get(command);
  if (driver) return <ProviderLogo driver={driver} className="size-4" />;
  const Icon = command.includes("gpu") ? CpuIcon : TerminalIcon;
  return <Icon aria-hidden className="size-4 text-muted-foreground" />;
}

function scrollToLatest(node: HTMLPreElement | null) {
  if (node) node.scrollTop = node.scrollHeight;
}

export function TmuxSessions({
  rows,
  panes,
  ko,
  view,
  busy,
  readLog,
  close,
  attach,
}: {
  rows: boolean;
  panes: readonly DesktopTmuxPane[];
  ko: boolean;
  view: PaneLog | null;
  busy: boolean;
  readLog: (pane: DesktopTmuxPane) => void;
  close: () => void;
  attach: ((pane: DesktopTmuxPane) => void) | undefined;
}) {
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
  const row = (p: DesktopTmuxPane) => {
    const active = selected?.key === p.key;
    const status = paneStatus(p);
    const meta = statusMeta[status];
    const showState = rows || !!p.jobState || status !== "running";
    const state = showState ? meta.label[ko ? 0 : 1] : "";
    const logOnly = p.dead || !!p.jobState;
    const action = logOnly ? (ko ? "로그 보기" : "View log") : ko ? "터미널 열기" : "Open terminal";
    return (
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
        aria-pressed={logOnly ? active : undefined}
        onClick={() => (logOnly ? readLog(p) : attach?.(p))}
        className="flex min-h-9 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-xs enabled:hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset disabled:opacity-60 aria-pressed:bg-success/12 aria-pressed:text-success-foreground @min-[42rem]/list:gap-5"
      >
        {rows && !p.jobState ? (
          <span className="flex min-w-0 flex-1 flex-col gap-1 py-2.5">
            <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex w-full min-w-0 items-center gap-2 @min-[31rem]/list:w-auto @min-[31rem]/list:flex-1">
                <TerminalIcon
                  aria-hidden
                  className="hidden size-4 shrink-0 text-muted-foreground @min-[31rem]/list:block"
                />
                <span className="min-w-0 text-sm font-medium wrap-anywhere">{p.name}</span>
                <span className="shrink-0 text-muted-foreground">
                  {ko ? "창" : "Window"} {number(p)}
                </span>
              </span>
              <span className="flex min-w-0 items-center gap-2 @min-[31rem]/list:w-32 @min-[42rem]/list:w-1/4">
                {commandIcon(p.command)}
                <span className="min-w-0 truncate font-mono">{p.command}</span>
              </span>
              <span className="w-20 text-muted-foreground @min-[42rem]/list:w-1/6">
                {p.attached
                  ? ko
                    ? "접속 " + p.attached
                    : p.attached + " attached"
                  : ko
                    ? "미접속"
                    : "Detached"}
              </span>
            </span>
            {p.preview ? (
              <span className="min-w-0 truncate pl-0 font-mono text-2xs text-muted-foreground/85 @min-[31rem]/list:pl-6">
                {p.preview}
              </span>
            ) : null}
          </span>
        ) : p.jobState ? (
          <>
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
            <span className="text-muted-foreground">{ko ? "백그라운드" : "Background"}</span>
          </>
        ) : (
          <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-1.5">
            <span className="flex min-w-0 items-center gap-2">
              <span className="min-w-9 font-mono text-muted-foreground">{number(p)}</span>
              {commandIcon(p.command)}
              <span className="min-w-0 flex-1 truncate font-mono">{p.command}</span>
            </span>
            {p.preview ? (
              <span className="min-w-0 truncate pl-11 font-mono text-2xs text-muted-foreground/85">
                {p.preview}
              </span>
            ) : null}
          </span>
        )}
        {state && (
          <span
            className={cn(
              "flex shrink-0 items-center gap-1.5 text-muted-foreground",
              meta.badgeClass,
            )}
          >
            {meta.dotClass ? (
              <span aria-hidden className={cn("size-1.5 rounded-full", meta.dotClass)} />
            ) : null}
            {state}
          </span>
        )}
        <span className="flex shrink-0 items-center gap-1 text-info-foreground">
          {logOnly ? action : ko ? (rows ? "열기" : "접속") : "Attach"}
          <ArrowRightIcon aria-hidden className="size-3.5" />
        </span>
      </button>
    );
  };
  return (
    <div className="@container/list mt-1 grid min-w-0 gap-2">
      {sessions.size > 0 && (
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
        <div className="min-w-0 divide-y divide-border/60">{sortedPanes.map(row)}</div>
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
                  <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    {first.attached > 0 && <UsersIcon aria-hidden className="size-3.5" />}
                    {first.attached
                      ? ko
                        ? "접속 " + first.attached
                        : first.attached + " attached"
                      : ko
                        ? "미접속"
                        : "Detached"}
                  </span>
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
          className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card"
        >
          <header className="flex min-w-0 items-center gap-2 border-b border-border/70 px-3 py-2">
            {commandIcon(selected.command)}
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
              className="max-h-72 min-h-36 flex-1 bg-background overflow-auto p-4 font-mono text-xs leading-relaxed"
            >
              {view.screen || (ko ? "출력이 없어요." : "No output.")}
            </pre>
          )}
        </section>
      )}
    </div>
  );
}
