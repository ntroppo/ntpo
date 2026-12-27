import type { DesktopTmuxPane } from "@ntpo/contracts";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import type { HomeStudy } from "~/research/home/useHomeStudies";
import { useResearchText } from "~/research/i18n";
import { cn } from "../../lib/utils";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ArrowRightIcon, MessageSquareIcon, TerminalIcon } from "../solar";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { paneStatus } from "./deviceTasks";
import { useDeviceTerminalTabs } from "./deviceTerminalTabs";
import type { FleetConnection } from "./fleetConnection";
import type {
  FleetAttentionItem,
  FleetAttentionServer,
  FleetAttentionTone,
  PendingDecision,
} from "./fleetServerList";
import { fleetWorkPhaseLabel, programOf } from "./fleetTopologyModel";
import { shownRunStatus, type FleetExperiment } from "./groupFleetExperiments";
import { tmuxPaneTitle } from "./terminalWorkspacesStore";
import {
  tmuxAgentDriver,
  tmuxContinueDescription,
  tmuxContinueLabel,
  tmuxCwdLabel,
} from "./tmuxChatTakeover";
import { TmuxTakeoverChoice } from "./TmuxTakeoverChoice";
import { useResumeTmuxInChat } from "./useResumeTmuxInChat";

const MAX_LISTED = 5;

const ACCENT: Record<FleetAttentionTone, string> = {
  waiting: "border-warning",
  failed: "border-destructive",
  reporting: "border-muted-foreground/40",
};
const DOT: Record<FleetAttentionTone, string> = {
  waiting: "bg-warning",
  failed: "bg-destructive",
  reporting: "border border-foreground",
};

type OpenStudy = (study: HomeStudy, runId?: string) => void;

function AttentionRow({
  tone,
  live = false,
  heading,
  status,
  details,
  action,
  children,
}: {
  readonly tone: FleetAttentionTone;
  /** An agent holds its turn open for this answer. */
  readonly live?: boolean;
  readonly heading: string;
  readonly status: string;
  readonly details: ReadonlyArray<string>;
  readonly action: ReactNode;
  /** Follow-up questions and failures of the action. */
  readonly children?: ReactNode;
}) {
  return (
    <li>
      <div className={cn("border-l-2 px-3 py-2", ACCENT[tone])}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span
            aria-hidden
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              DOT[tone],
              live && "motion-safe:animate-pulse",
            )}
          />
          <div className="min-w-40 flex-1">
            <p className="line-clamp-2 text-sm break-keep wrap-anywhere">{heading}</p>
            <p className="flex min-w-0 gap-x-2 text-meta text-muted-foreground">
              <span className="shrink-0 text-foreground">{status}</span>
              <span className="min-w-0 truncate">{details.filter(Boolean).join(" · ")}</span>
            </p>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 empty:hidden">{action}</div>
        </div>
        {children}
      </div>
    </li>
  );
}

function OpenStudyButton({
  label,
  ko,
  opening,
  onClick,
}: {
  readonly label: string;
  readonly ko: boolean;
  readonly opening: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Button
      size="compact"
      variant="ghost-muted"
      aria-label={(ko ? "작업 열기 " : "Open study ") + label}
      disabled={opening}
      onClick={onClick}
    >
      {ko ? "작업 열기" : "Open study"}
      <ArrowRightIcon aria-hidden className="size-3.5" />
    </Button>
  );
}

function DecisionRow({
  study,
  question,
  ko,
  opening,
  onOpenStudy,
}: PendingDecision & {
  readonly ko: boolean;
  readonly opening: boolean;
  readonly onOpenStudy: OpenStudy;
}) {
  const { studyQuestionKind } = useResearchText();
  const project = study.project.title;
  return (
    <AttentionRow
      tone="waiting"
      heading={question.question || study.state.study?.hypothesis || project}
      status={
        question.kind === "plan_approval"
          ? ko
            ? "승인 대기"
            : "Awaiting approval"
          : studyQuestionKind[question.kind]
      }
      details={[project]}
      action={
        <OpenStudyButton
          label={project}
          ko={ko}
          opening={opening}
          onClick={() => onOpenStudy(study)}
        />
      }
    />
  );
}

function RunRow({
  server,
  experiment,
  tone,
  ko,
  opening,
  onOpenStudy,
}: {
  readonly server: FleetAttentionServer;
  readonly experiment: FleetExperiment;
  readonly tone: FleetAttentionTone;
  readonly ko: boolean;
  readonly opening: boolean;
  readonly onOpenStudy: OpenStudy;
}) {
  const { studyRunStatus } = useResearchText();
  const { study, run, review } = experiment;
  const project = study.project.title;
  return (
    <AttentionRow
      tone={tone}
      heading={study.state.study?.hypothesis || project}
      status={
        review ? fleetWorkPhaseLabel("reporting", ko) : studyRunStatus[shownRunStatus(experiment)]
      }
      details={[server.label, project, run.conditionLabel]}
      action={
        <OpenStudyButton
          label={`${project} ${run.conditionLabel}`}
          ko={ko}
          opening={opening}
          onClick={() => onOpenStudy(study, run.runId)}
        />
      }
    />
  );
}

const paneLabels = {
  needs_approval: ["승인 대기", "Awaiting approval"],
  waiting_input: ["답변 대기", "Waiting"],
} as const;

function PaneRow({
  server,
  pane,
  tone,
  linked,
  ko,
  onShowAll,
}: {
  readonly server: FleetAttentionServer;
  readonly pane: DesktopTmuxPane;
  readonly tone: FleetAttentionTone;
  readonly linked: boolean;
  readonly ko: boolean;
  readonly onShowAll: () => void;
}) {
  const { studyRunStatus } = useResearchText();
  const tabs = useDeviceTerminalTabs();
  const { environmentId, alias, label } = server;
  const takeover = useResumeTmuxInChat({ environmentId, sshAlias: alias ?? null, linked, ko });
  const status = paneStatus(pane);
  const resuming = takeover.resumingKey !== null;
  const continues = tmuxAgentDriver(pane) !== null && takeover.canContinue;
  const continueLabel = tmuxContinueLabel(takeover.continueMode, ko);
  const continueDescription = tmuxContinueDescription(
    takeover.continueMode,
    programOf(pane.command),
    ko,
  );
  const program = programOf(pane.command);
  const sourceLabel = pane.jobState
    ? ""
    : program && program !== pane.name
      ? `tmux · ${program}`
      : "tmux";
  const folderLabel = pane.jobState ? null : tmuxCwdLabel(pane.cwd, pane.name);
  // A background job has a log in its server's list but no live window to attach to.
  const attach =
    tabs && alias !== undefined && window.desktopBridge?.openDeviceTerminal && !pane.jobState
      ? () =>
          tabs.open({
            target: { alias, mode: "attach", pane: pane.key },
            title: tmuxPaneTitle(pane),
          })
      : null;
  const openLabel = ko ? "터미널 열기" : "Open terminal";
  const openName = ko ? `${pane.name} 터미널 열기` : `Open ${pane.name} terminal`;
  return (
    <AttentionRow
      tone={tone}
      live={tone === "waiting"}
      heading={pane.name}
      status={
        status === "needs_approval" || status === "waiting_input"
          ? paneLabels[status][ko ? 0 : 1]
          : studyRunStatus.unknown
      }
      details={[label, sourceLabel, folderLabel ?? ""]}
      action={
        <>
          {continues ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="compact"
                    variant="outline"
                    disabled={resuming}
                    aria-busy={resuming}
                    aria-label={
                      ko
                        ? `${pane.name} ${continueLabel}`
                        : takeover.continueMode === "ssh"
                          ? `${continueLabel} for ${pane.name}`
                          : `Continue ${pane.name} in chat`
                    }
                    onClick={() => void takeover.resumePane(pane)}
                  >
                    <MessageSquareIcon aria-hidden className="size-3.5" />
                    {continueLabel}
                  </Button>
                }
              />
              <TooltipPopup>{continueDescription}</TooltipPopup>
            </Tooltip>
          ) : null}
          {attach === null ? null : continues ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={openName}
                    onClick={attach}
                  >
                    <TerminalIcon aria-hidden className="size-3.5" />
                  </Button>
                }
              />
              <TooltipPopup>{openLabel}</TooltipPopup>
            </Tooltip>
          ) : (
            <Button size="compact" variant="ghost-muted" aria-label={openName} onClick={attach}>
              {openLabel}
              <ArrowRightIcon aria-hidden className="size-3.5" />
            </Button>
          )}
          {!continues && attach === null ? (
            <Button
              size="compact"
              variant="ghost-muted"
              aria-label={ko ? `${pane.name} 목록에서 보기` : `Show ${pane.name} in the list`}
              onClick={onShowAll}
            >
              {ko ? "목록에서 보기" : "Show in list"}
              <ArrowRightIcon aria-hidden className="size-3.5" />
            </Button>
          ) : null}
        </>
      }
    >
      {!pane.jobState && pane.preview ? (
        <p className="mt-1 truncate font-mono text-meta text-muted-foreground">{pane.preview}</p>
      ) : null}
      {takeover.error !== null ? (
        <p role="alert" className="mt-1.5 text-sm text-destructive-foreground">
          {takeover.error}
        </p>
      ) : null}
      {takeover.pendingChoice !== null ? (
        <div className="mt-1.5">
          <TmuxTakeoverChoice
            choice={takeover.pendingChoice}
            ko={ko}
            onSelect={takeover.selectCandidate}
            onCancel={takeover.clearChoice}
          />
        </div>
      ) : null}
    </AttentionRow>
  );
}

function ThreadRow({
  server,
  thread,
  ko,
}: Extract<FleetAttentionItem, { kind: "thread" }> & { readonly ko: boolean }) {
  const label = ko ? "답변 확인" : "Review request";
  return (
    <AttentionRow
      tone="waiting"
      live
      heading={thread.title}
      status={fleetWorkPhaseLabel("waiting", ko)}
      details={[server.label, thread.agentLabel]}
      action={
        thread.ref === null ? null : (
          <Button
            size="compact"
            variant="outline"
            aria-label={`${thread.title} ${label}`}
            render={
              <Link to="/$environmentId/$threadId" params={buildThreadRouteParams(thread.ref)} />
            }
          >
            {label}
            <ArrowRightIcon aria-hidden className="size-3.5" />
          </Button>
        )
      }
    />
  );
}

/** What waits for the person, above the servers. The filter tab with the same count lists it all. */
export function FleetAttentionTray({
  items,
  connections,
  ko,
  opening,
  onOpenStudy,
  onShowAll,
}: {
  readonly items: ReadonlyArray<FleetAttentionItem>;
  readonly connections: ReadonlyMap<string, FleetConnection>;
  readonly ko: boolean;
  readonly opening: boolean;
  readonly onOpenStudy: OpenStudy;
  readonly onShowAll: () => void;
}) {
  if (items.length === 0) return null;
  const label = ko ? "확인 필요" : "Needs attention";
  const row = (item: FleetAttentionItem) => {
    switch (item.kind) {
      case "decision":
        return (
          <DecisionRow
            key={item.key}
            study={item.study}
            question={item.question}
            ko={ko}
            opening={opening}
            onOpenStudy={onOpenStudy}
          />
        );
      case "pane":
        return (
          <PaneRow
            key={item.key}
            server={item.server}
            pane={item.pane}
            tone={item.tone}
            linked={connections.get(item.server.id)?.state === "connected"}
            ko={ko}
            onShowAll={onShowAll}
          />
        );
      case "thread":
        return <ThreadRow {...item} key={item.key} ko={ko} />;
      case "run":
        return (
          <RunRow
            key={item.key}
            server={item.server}
            experiment={item.experiment}
            tone={item.tone}
            ko={ko}
            opening={opening}
            onOpenStudy={onOpenStudy}
          />
        );
    }
  };
  return (
    <section
      aria-label={label}
      className="overflow-hidden rounded-lg border border-border bg-muted/40"
    >
      <header className="flex items-center justify-between gap-2 py-1 pr-1.5 pl-3.5">
        <h3 className="text-meta font-medium tabular-nums">
          {label} {items.length}
        </h3>
        <Button size="compact" variant="ghost-muted" onClick={onShowAll}>
          {ko ? "모두 보기" : "Show all"}
          <ArrowRightIcon aria-hidden className="size-3.5" />
        </Button>
      </header>
      <ul className="divide-y divide-border/60 border-t border-border/60">
        {items.slice(0, MAX_LISTED).map(row)}
      </ul>
    </section>
  );
}

/** Decisions belong to a study and not to a server, so the filtered list carries them itself. */
export function FleetDecisionList({
  decisions,
  ko,
  opening,
  onOpenStudy,
}: {
  readonly decisions: ReadonlyArray<PendingDecision>;
  readonly ko: boolean;
  readonly opening: boolean;
  readonly onOpenStudy: OpenStudy;
}) {
  if (decisions.length === 0) return null;
  const label = ko ? "결정 대기" : "Pending decisions";
  return (
    <section aria-label={label} className="border-t border-border py-3">
      <h3 className="px-1 pb-1.5 text-sm font-semibold">{label}</h3>
      <ul className="flex flex-col gap-1">
        {decisions.map(({ study, question }) => (
          <DecisionRow
            key={JSON.stringify([
              study.project.environmentId,
              study.project.id,
              study.state.study?.studyId,
            ])}
            study={study}
            question={question}
            ko={ko}
            opening={opening}
            onOpenStudy={onOpenStudy}
          />
        ))}
      </ul>
    </section>
  );
}
