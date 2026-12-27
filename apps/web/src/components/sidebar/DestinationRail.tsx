import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { useResearchLocale } from "~/research/i18n";
import { FileTextIcon } from "~/components/solar";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { usePullRequestsSupported } from "../../state/environments";
import { msg, useGT, useLocale, useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { FACE_MOTION_RANK, ntpoBotFaceSpoken } from "@ntpo/client-runtime/ntpoBot";
import type { FleetMachineSummary } from "@ntpo/client-runtime/state/fleet";
import { Link, useLocation, useParams } from "@tanstack/react-router";
import { memo, type MouseEvent, type ReactElement, type ReactNode } from "react";

import { ActivityIcon, Columns2Icon, ListChecksIcon, SettingsIcon } from "~/components/solar";

import { TERMINAL_WORKSPACE_ID, terminalWorkspaceLocation } from "../fleet/deviceTerminalTabs";
import { isNtpoBotRoute } from "../../globalAgentRoute";
import { useGlobalAgentStore } from "../../globalAgentStore";
import { useClientSettings, useClientSettingsHydrationStatus } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { decisionInbox } from "../../state/decisionInbox";
import { useFleetSummary } from "../../state/fleet";
import { resolveThreadRouteTarget } from "../../threadRoutes";
import { NtpoBotAvatar, useNtpoBotMainFace, type NtpoBotShownFace } from "../ntpoBot/NtpoBotAvatar";
import { useBotRoster } from "../ntpoBot/useBotRoster";
import { useNtpoBotReadMenu } from "../ntpoBot/useNtpoBotReadMenu";
import { isHomeThreadRoute, useHomeRailDestination } from "./homeReturnThread";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  DEFAULT_RAIL_PREFERENCES,
  railPreferencesForHydration,
  resolveActiveDestination,
  resolveRailItems,
  type DestinationId,
  type RailItemId,
} from "./destinationRail.logic";
import { SidebarUpdatePill } from "./SidebarUpdatePill";

const EXACT_MATCH = { exact: true } as const;

const RAIL_ITEM_LABELS: Record<RailItemId, string> = {
  fleet: msg("Fleet"),
  bot: "ntpo bot",
  decisions: msg("Decisions"),
};

function railItemClassName(active: boolean, labelled = false) {
  if (labelled)
    return cn(
      "flex h-8 min-w-0 items-center gap-(--sidebar-control-gap) rounded-md px-(--sidebar-row-content-inset) text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0",
      active
        ? "bg-sidebar-row-selected font-medium text-sidebar-foreground"
        : "text-sidebar-foreground hover:bg-sidebar-row-hover [&_svg]:text-(--sidebar-icon-color)",
    );
  return cn(
    "relative flex size-8 shrink-0 items-center justify-center rounded-lg @max-[14rem]/footer:w-7 outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-4",
    active
      ? "bg-accent text-accent-foreground"
      : "text-sidebar-muted-foreground hover:bg-accent hover:text-accent-foreground",
  );
}

function RailCount({ count, inline }: { count: number | undefined; inline?: boolean }) {
  if (count === undefined || count <= 0) return null;
  return (
    <span
      aria-hidden
      className={
        inline
          ? "ml-auto text-xs tabular-nums text-info-foreground"
          : "absolute -top-1 -right-1 min-w-4 rounded-full bg-primary px-1 text-center text-3xs leading-4 font-medium text-primary-foreground tabular-nums"
      }
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

function RailTooltip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup side="top">{label}</TooltipPopup>
    </Tooltip>
  );
}

type DestinationProps = { active: boolean; labelled?: boolean };

const FLEET_TOOLTIP_ROWS = 8;

const machineBusy = (machine: FleetMachineSummary) => machine.running + machine.attention > 0;

function machineWork(machine: FleetMachineSummary, gt: ReturnType<typeof useGT>) {
  const { running, attention } = machine;
  if (running > 0 && attention > 0)
    return gt("{running} running, {attention} need you", { running, attention });
  if (running > 0) return gt("{running} running", { running });
  if (attention > 0) return gt("{attention} need you", { attention });
  return gt("Idle");
}

const FleetRailItem = memo(function FleetRailItem({ active, labelled = false }: DestinationProps) {
  const gt = useGT();
  const locale = useLocale();
  const ko = locale === "ko";
  const summary = useFleetSummary();
  const live = summary.running + summary.attention;
  const ranked = [
    ...summary.machines.filter(machineBusy),
    ...summary.machines.filter((machine) => !machineBusy(machine)),
  ];
  const tooltipRows = ranked.slice(0, FLEET_TOOLTIP_ROWS);
  const title = ko ? "서버 현황" : "Servers";
  const activity =
    live === 0
      ? null
      : gt("{running} running, {attention} need you", {
          running: summary.running,
          attention: summary.attention,
        });
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to="/fleet"
            aria-label={activity === null ? title : gt("{title}, {activity}", { title, activity })}
            activeOptions={EXACT_MATCH}
            aria-current={active ? "page" : undefined}
            className={railItemClassName(active, labelled)}
          >
            <ActivityIcon aria-hidden />
            {labelled && <span className="truncate">{title}</span>}
            <RailCount count={live} inline={labelled} />
          </Link>
        }
      />
      <TooltipPopup side="top">
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">
            {activity === null
              ? locale === "en"
                ? "Servers: nothing running"
                : gt("Fleet: nothing running")
              : gt("{title}: {activity}", { title, activity })}
          </span>
          {summary.machines.length > 0
            ? tooltipRows.map((machine) => (
                <span key={machine.environmentId}>
                  {gt("{name}: {activity}", {
                    name: machine.label,
                    activity: machineWork(machine, gt),
                  })}
                </span>
              ))
            : null}
          {summary.machines.length > FLEET_TOOLTIP_ROWS ? (
            <span>
              {gt("and {count} more", { count: summary.machines.length - FLEET_TOOLTIP_ROWS })}
            </span>
          ) : null}
        </span>
      </TooltipPopup>
    </Tooltip>
  );
});

function botRailLabel(face: NtpoBotShownFace, name: string) {
  const spoken = ntpoBotFaceSpoken(face.state, face.waitingCount);
  return spoken === null ? name : `${spoken}, ${name}`;
}

export function WorkspacesRailItem({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const ko = useResearchLocale() === "ko";
  const active = useLocation({
    select: (location) => location.pathname === `/terminal/${TERMINAL_WORKSPACE_ID}`,
  });
  return (
    <Link
      {...terminalWorkspaceLocation()}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={railItemClassName(active, true)}
    >
      <Columns2Icon aria-hidden />
      <span className="truncate">{ko ? "워크스페이스" : "Workspaces"}</span>
    </Link>
  );
}

export const BotRailItem = memo(function BotRailItem({ active }: { active: boolean }) {
  const face = useNtpoBotMainFace(null, false);
  const botWaiting = face.waitingCount;
  const { roster } = useBotRoster();
  const params = useParams({ strict: false });
  const selected =
    active ||
    roster.some(
      (entry) =>
        entry.kind === "member" &&
        entry.profile.environmentId === params.environmentId &&
        entry.profile.sessionThreadId === params.threadId,
    );
  const mainName = roster[0]?.profile?.name ?? "ntpo bot";
  const setMode = useGlobalAgentStore((state) => state.setMode);
  const botReadMenu = useNtpoBotReadMenu(botWaiting, mainName);
  return (
    <RailTooltip label={mainName}>
      <Link
        to="/bot"
        aria-label={botRailLabel(face, mainName)}
        activeOptions={EXACT_MATCH}
        aria-current={selected ? "page" : undefined}
        className={cn(railItemClassName(selected), "group/rail")}
        {...botReadMenu}
        onClick={() => setMode("bot")}
      >
        <NtpoBotAvatar
          size="sm"
          state={face.state}
          emoji={roster[0]?.profile?.avatar}
          surface="rail"
          motion={{ rank: FACE_MOTION_RANK.rail, since: face.since }}
        />
        <RailCount count={botWaiting} />
      </Link>
    </RailTooltip>
  );
});

export const ReportsRailItem = memo(function ReportsRailItem({
  active,
  labelled = false,
}: DestinationProps) {
  const label = useResearchLocale() === "ko" ? "보고서" : "Reports";
  return (
    <RailTooltip label={label}>
      <Link
        to="/review"
        aria-label={label}
        aria-current={active ? "page" : undefined}
        className={railItemClassName(active, labelled)}
      >
        <FileTextIcon aria-hidden />
        {labelled && <span className="truncate">{label}</span>}
      </Link>
    </RailTooltip>
  );
});

export function ResumeThreadLink({
  label,
  fallback,
}: {
  readonly label: string;
  readonly fallback: ReactElement;
}) {
  const destination = useHomeRailDestination();
  const params = useParams({ strict: false });
  const botRef = useGlobalAgentStore((state) => state.botRef);
  const onHomeThread = isHomeThreadRoute(params, botRef);
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const plainClick =
      event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    if (onHomeThread && plainClick) event.preventDefault();
  };
  if (destination.kind === "landing") return fallback;
  const shared = {
    "aria-current": onHomeThread ? ("page" as const) : undefined,
    className: "text-sm text-muted-foreground hover:text-foreground hover:underline",
    onClick: handleClick,
    children: label,
  };
  return destination.kind === "thread" ? (
    <Link
      to="/$environmentId/$threadId"
      params={{ environmentId: destination.environmentId, threadId: destination.threadId }}
      {...shared}
    />
  ) : (
    <Link to="/draft/$draftId" params={{ draftId: destination.draftId }} {...shared} />
  );
}

export const DecisionsRailItem = memo(function DecisionsRailItem({
  active,
  labelled = false,
}: DestinationProps) {
  const gt = useGT();
  const m = useMessages();
  const { count } = useAtomValue(decisionInbox.summaryAtom);
  const label = m(RAIL_ITEM_LABELS.decisions);

  return (
    <RailTooltip label={label}>
      <Link
        to="/decisions"
        aria-label={count > 0 ? gt("Decisions, {count} waiting", { count }) : label}
        activeOptions={EXACT_MATCH}
        aria-current={active ? "page" : undefined}
        className={railItemClassName(active, labelled)}
      >
        <ListChecksIcon aria-hidden />
        {labelled && <span className="truncate">{label}</span>}
        <RailCount count={count} inline={labelled} />
      </Link>
    </RailTooltip>
  );
});

function RailItem({
  id,
  active,
  labelled,
}: {
  id: RailItemId;
  active: DestinationId;
  labelled: boolean;
}) {
  switch (id) {
    case "fleet":
      return <FleetRailItem labelled={labelled} active={active === "fleet"} />;
    case "bot":
      return <BotRailItem active={active === "bot"} />;
    case "decisions":
      return <DecisionsRailItem labelled={labelled} active={active === "decisions"} />;
  }
}

export const DestinationRail = memo(function DestinationRail({
  badge,
  placement = "all",
}: {
  badge?: ReactNode;
  placement?: "primary" | "footer" | "all";
}) {
  const gt = useGT();
  const settings = gt("Settings");
  const pathname = useLocation({ select: (location) => location.pathname });
  const params = useParams({ strict: false });
  const botRef = useGlobalAgentStore((state) => state.botRef);
  const isBotRoute = isNtpoBotRoute(pathname, resolveThreadRouteTarget(params), botRef);
  const active = resolveActiveDestination(pathname, { isBotRoute });
  const hydration = useClientSettingsHydrationStatus();
  const savedPreferences = useClientSettings((settings) => settings.destinationRail);
  const preferences = railPreferencesForHydration(hydration, savedPreferences);

  const items = resolveRailItems(preferences ?? DEFAULT_RAIL_PREFERENCES);
  const supportsPr = usePullRequestsSupported();
  const primary = placement === "primary";
  const footer = placement === "footer";
  const shownItems = items.filter((item) => item.shown && !(primary && item.id === "bot"));
  return (
    <nav
      aria-label={footer ? settings : gt("App")}
      className={
        primary ? "flex flex-col" : "flex flex-wrap items-center gap-1 @max-[14rem]/footer:gap-x-0"
      }
    >
      {!footer && (
        <>
          {typeof window !== "undefined" && window.reviewBridge && (
            <ReportsRailItem active={pathname.startsWith("/review")} labelled={primary} />
          )}
          {preferences !== null &&
            shownItems.map((item) => (
              <RailItem key={item.id} id={item.id} active={active} labelled={primary} />
            ))}
          {primary && isNtpoFeatureEnabled("notes") && (
            <Link to="/notes" className={railItemClassName(pathname === "/notes", true)}>
              <FileTextIcon className="size-4" />
              {gt("Notes")}
            </Link>
          )}
          {primary && supportsPr && isNtpoFeatureEnabled("pullRequests") && (
            <Link
              to="/pull-requests"
              search={readPullRequestListPreferences()}
              className={railItemClassName(pathname === "/pull-requests", true)}
            >
              <PullRequestGlyph.pullRequest className="size-4" />
              {gt("Pull Requests")}
            </Link>
          )}
        </>
      )}
      {!primary && (
        <>
          <RailTooltip label={settings}>
            <Link
              to="/settings"
              aria-label={settings}
              activeOptions={EXACT_MATCH}
              aria-current={active === "settings" ? "page" : undefined}
              className={cn(
                railItemClassName(active === "settings", footer),
                footer && "flex-1",
                !footer && "ml-auto",
              )}
            >
              <SettingsIcon aria-hidden />
              {footer && <span className="truncate">{settings}</span>}
            </Link>
          </RailTooltip>
          {badge}
          <SidebarUpdatePill placement="rail" />
        </>
      )}
    </nav>
  );
});
