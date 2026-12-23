import { useGT } from "gt-react";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import {
  ArrowLeftIcon,
  ChartNoAxesColumnIcon,
  FolderPlusIcon,
  MessageCircleQuestionIcon,
  MessageSquarePlusIcon,
  SettingsIcon,
} from "~/components/solar";
import type { ReactNode } from "react";
import { memo } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";

import { openCommandPalette } from "../../commandPaletteBus";
import { isElectron as desktopShell } from "../../env";
import { useGlobalAgentStore } from "../../globalAgentStore";
import { NTPO_BOT_PATH } from "../../globalAgentRoute";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useStartChatNew } from "../../hooks/useStartChatNew";
import { cn } from "../../lib/utils";
import { usePullRequestsSupported } from "../../state/environments";
import { currentBrandChannel } from "./brandChannel";
import { BrandChannelPill } from "./BrandChannelPill";
import { DevSshBadge } from "./DevSshBadge";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import {
  isSettingsPage,
  isSidebarUtilityPage,
  useCloseAppModal,
  useNavigateToMainApp,
} from "./mainAppLocation";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { RemoteLauncherReads } from "./RemoteLauncherReads";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { observeResize } from "~/lib/observeResize";
import { useNtpoBotWaitingCount } from "../ntpoBot/useNtpoBotWaitingCount";
import { DestinationRail } from "./DestinationRail";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
  workspace = false,
}: {
  isElectron: boolean;
  workspace?: boolean;
}) {
  const gt = useGT();
  const startChatNew = useStartChatNew();
  const newChatLabel = gt("New chat");
  const addProjectLabel = gt("Add project");
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const showChannel = environmentIdentificationMode === "pill" && currentBrandChannel() === "dev";

  return (
    <div
      className={cn(
        "relative flex h-(--workspace-topbar-height) shrink-0 flex-row items-center gap-2 pr-3",
        isElectron && "drag-region",
      )}
    >
      {showChannel ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-channel-dev"
        />
      ) : null}
      <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)+1px-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
        <SidebarTrigger
          variant="ghost"
          className="relative top-auto translate-y-0"
          aria-label="Toggle main sidebar"
        />
      </div>
      <div className="relative z-10 flex h-8 min-w-0 flex-1 flex-wrap content-start items-center gap-x-2 overflow-hidden py-0.5 md:ml-(--workspace-titlebar-content-left)">
        <SidebarWaiting />
        <DevSshBadge />
      </div>
      {!workspace && (
        <div className="relative z-10 flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={newChatLabel}
                  onClick={() => void startChatNew()}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-hidden"
                >
                  <MessageSquarePlusIcon aria-hidden className="size-3.5 shrink-0" />
                  <span className="md:max-[900px]:hidden">{newChatLabel}</span>
                </button>
              }
            />
            <TooltipPopup>{newChatLabel}</TooltipPopup>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={addProjectLabel}
                  onClick={() => openCommandPalette({ open: "add-project" })}
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-hidden"
                >
                  <FolderPlusIcon aria-hidden className="size-4 shrink-0" />
                </button>
              }
            />
            <TooltipPopup side="bottom">{addProjectLabel}</TooltipPopup>
          </Tooltip>
        </div>
      )}
    </div>
  );
});

export function SidebarBrandWidthProbe({
  onWidthChange,
}: {
  isElectron?: boolean;
  onWidthChange: (width: number) => void;
}) {
  const gt = useGT();
  const newChatLabel = gt("New chat");
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max items-center gap-2 border-r border-transparent pr-3"
      ref={observeWidth}
    >
      {/* The thread header's inset, so opening Settings keeps the sidebar's minimum width. */}
      <div className="ml-[var(--workspace-thread-titlebar-content-left,var(--workspace-titlebar-content-left))] flex">
        <SidebarWaiting measure />
      </div>
      <span className="flex shrink-0 items-center gap-1">
        <span className="inline-flex h-7 shrink-0 items-center gap-1.5 px-2 text-xs font-medium whitespace-nowrap">
          <span className="size-3.5 shrink-0" />
          <span className="md:max-[900px]:hidden">{newChatLabel}</span>
        </span>
        <span className="size-7 shrink-0" />
      </span>
    </div>
  );
}

function SidebarWaiting({ measure = false }: { measure?: boolean }) {
  const gt = useGT();
  const count = useNtpoBotWaitingCount();
  if (!count || !isNtpoFeatureEnabled("inAppBot")) return null;
  const style =
    "inline-flex h-7 shrink-0 items-center gap-1 px-1.5 text-xs font-medium tabular-nums text-warning-foreground";
  const contents = (
    <>
      <MessageCircleQuestionIcon aria-hidden className="size-3.5" />
      {count}
    </>
  );
  if (measure) return <span className={style}>{contents}</span>;
  const label = gt("{count} waiting for your answer", { count });
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to={NTPO_BOT_PATH}
            onClick={() => useGlobalAgentStore.getState().setMode("bot")}
            aria-label={label}
            className={cn(
              style,
              "pointer-events-auto rounded-md hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [-webkit-app-region:no-drag]",
            )}
          >
            {contents}
          </Link>
        }
      />
      <TooltipPopup side="bottom">{label}</TooltipPopup>
    </Tooltip>
  );
}

export function SidebarCollapsedBrand({
  visible,
  onWidthChange,
}: {
  visible: boolean;
  onWidthChange: (width: number) => void;
}) {
  const showChannel = useEnvironmentIdentificationMode() === "pill";
  const observeWidth = (probe: HTMLDivElement) =>
    observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });

  return (
    <div
      ref={observeWidth}
      data-collapsed-brand=""
      aria-hidden={!visible}
      className={cn(
        "hidden shrink-0 items-center gap-2 pl-(--workspace-titlebar-control-gap) empty:pl-0 md:flex",
        visible ? "pointer-events-auto" : "invisible pointer-events-none",
      )}
    >
      <SidebarWaiting measure={!visible} />
      {showChannel ? <BrandChannelPill channel={currentBrandChannel()} /> : null}
    </div>
  );
}

function SidebarUtilityItem({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <SidebarMenuItem className="shrink-0">
      <Tooltip>
        <TooltipTrigger
          render={
            <SidebarMenuButton aria-label={label} onClick={onClick} size="icon">
              {icon}
            </SidebarMenuButton>
          }
        />
        <TooltipPopup side="top">{label}</TooltipPopup>
      </Tooltip>
    </SidebarMenuItem>
  );
}

export const SidebarUtilityMenu = memo(function SidebarUtilityMenu({
  workspace = false,
}: {
  workspace?: boolean;
}) {
  const { isMobile } = useSidebar();
  const showChannel = useEnvironmentIdentificationMode() === "pill";
  const badge = showChannel ? <BrandChannelPill channel={currentBrandChannel()} /> : null;
  return isMobile ? (
    <SidebarUtilityActions badge={badge} />
  ) : (
    <DestinationRail badge={badge} placement={workspace ? "footer" : "all"} />
  );
});

function SidebarUtilityActions({ badge }: { badge: ReactNode }) {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const closeSettings = useCloseAppModal();
  const { isMobile, setOpenMobile } = useSidebar();
  const utilityPage = useLocation({
    select: (location) =>
      isSettingsPage(location.pathname)
        ? "settings"
        : isSidebarUtilityPage(location.pathname)
          ? "other"
          : null,
  });
  const isOnUtilityPage = utilityPage !== null;
  const pullRequestsSupported = usePullRequestsSupported();
  const showPullRequests = isNtpoFeatureEnabled("pullRequests") && pullRequestsSupported;
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };

  const handleUsageClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  const handleBackClick = () => {
    closeMobileSidebar();
    void (utilityPage === "settings" ? closeSettings() : navigateToMainApp());
  };

  return (
    <SidebarMenu className="flex-row items-center">
      {isOnUtilityPage ? (
        <SidebarMenuItem className="min-w-0 flex-1">
          <SidebarMenuButton onClick={handleBackClick}>
            <ArrowLeftIcon />
            <span>Back</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ) : (
        <>
          <SidebarUtilityItem
            icon={<SettingsIcon />}
            label="Settings"
            onClick={handleSettingsClick}
          />
          {showPullRequests ? (
            <SidebarUtilityItem
              icon={<PullRequestGlyph.pullRequest />}
              label="Pull requests"
              onClick={handlePullRequestsClick}
            />
          ) : null}
          <SidebarUtilityItem
            icon={<ChartNoAxesColumnIcon />}
            label="Usage"
            onClick={handleUsageClick}
          />
        </>
      )}
      {badge}
      {desktopShell ? (
        <SidebarMenuItem className="ml-auto shrink-0">
          <SidebarUpdatePill placement="rail" />
        </SidebarMenuItem>
      ) : (
        <SidebarUpdatePill />
      )}
    </SidebarMenu>
  );
}

export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  showUndoNotice = false,
  workspace = false,
}: {
  workspace?: boolean;
  showUndoNotice?: boolean;
}) {
  return (
    <SidebarFooter className="@container/footer">
      <RemoteLauncherReads />
      {showUndoNotice ? <SidebarThreadUndoNotice /> : null}
      <SidebarProviderUpdatePill />
      <SidebarUpdateArchitectureWarning />
      <SidebarUtilityMenu workspace={workspace} />
    </SidebarFooter>
  );
});
