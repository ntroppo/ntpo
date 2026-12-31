import { tr } from "../workbench/translations";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { archiveTabs, type ArchiveTab, reportTitles, useReportKey } from "./reportTabs";
import {
  terminalLocation,
  useDeviceTerminalTabs,
  type TerminalStripTab,
} from "~/components/fleet/deviceTerminalTabs";
import { rowMenu } from "~/workspaceContextMenu";
import { observeResize } from "~/lib/observeResize";
import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { scopeProjectRef, scopeThreadRef } from "@ntpo/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@ntpo/contracts";
import { Link, useNavigate, useParams } from "@tanstack/react-router";

import { type DraftId, useComposerDraftStore } from "~/composerDraftStore";
import {
  workspaceKey,
  closeWorkspaces,
  moveWorkspace,
  pinWorkspace,
  useOpenWorkspaces,
  type HomeReturnThread,
} from "~/components/sidebar/homeReturnThread";
import {
  CheckIcon,
  CompassIcon,
  Columns2Icon,
  HistoryIcon,
  FileTextIcon,
  PinIcon,
  PlusIcon,
  ChevronDownIcon,
  MessageSquareIcon,
  SquarePenIcon,
  TerminalIcon,
  XIcon,
} from "~/components/solar";
import {
  Menu,
  MenuItem,
  MenuTrigger,
  MenuPopup,
  MenuGroup,
  MenuGroupLabel,
} from "~/components/ui/menu";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { useProject, useQuietThreadShell } from "~/state/entities";
import { useResearchLocale } from "../i18n";
import { useStartChatNew } from "~/hooks/useStartChatNew";
import { showContextMenuFallback } from "~/contextMenuFallback";
import { contextMenuSourceOf, openContextMenuFromKeyboard } from "~/contextMenuSource";
import type { DesignNavigation } from "./designView";
import { nextTabIndex } from "./workspaceView";
import { ProviderLogo } from "~/components/chat/ProviderLogo";
import { QuickLaunchPopover } from "./QuickLaunchPopover";
import { inferThreadDriver } from "./threadDriver";
import { useDualPaneSplit } from "./useDualPaneSplit";
import { setFixedTabHidden, useHiddenFixedTabs, type FixedTab } from "./fixedTabs";

const tabWidth = 156;
const minTabWidth = 104;
const tabGap = 4;
/** A split workspace names its devices, so its tab is wider than the others. */
const splitTabShare = 4 / 3;

function fitWorkspaceTabs(node: HTMLDivElement | null, fixed: number, total: number) {
  if (!node) return;
  const fit = (width: number) => {
    // Reserve one whole scrolling slot beside Home and Review even in a split pane.
    const slots = Math.min(total, Math.max(fixed + 1, Math.floor(width / minTabWidth)));
    const gaps = Math.max(0, Math.ceil(slots) - 1) * tabGap;
    node.style.setProperty("--workspace-tab-width", `${Math.max(0, width - gaps) / slots}px`);
  };
  fit(node.getBoundingClientRect().width);
  return observeResize(node, ([entry]) => {
    if (entry) fit(entry.contentRect.width);
    const active = node.querySelector<HTMLElement>(
      '[data-workspace-key][data-workspace-link="current"]',
    );
    active?.parentElement?.scrollIntoView({ block: "nearest", inline: "start" });
  });
}

function workspaceLinks(nav: HTMLElement | null) {
  return Array.from(nav?.querySelectorAll<HTMLAnchorElement>("a[data-workspace-link]") ?? []);
}

type Tab = { target: HomeReturnThread; pinned: boolean };
type Actions = {
  close: (targets: readonly HomeReturnThread[], fallback?: HomeReturnThread) => void;
  openMenu: (event: MouseEvent, tab: Tab, title: string) => void;
  getDrag: () => HomeReturnThread | null;
  setDrag: (target: HomeReturnThread | null) => void;
};

function WorkspaceTab({
  tab,
  pinned = false,
  closed = false,
  closeActive,
  design,
  actions,
}: {
  tab: HomeReturnThread;
  pinned?: boolean;
  closed?: boolean;
  closeActive?: () => void;
  design?: DesignTab | null | undefined;
  actions?: Actions;
}) {
  const ko = useResearchLocale() === "ko";
  const params = useParams({ strict: false });

  const ref =
    tab.kind === "server"
      ? scopeThreadRef(tab.environmentId as EnvironmentId, tab.threadId as ThreadId)
      : null;
  const shell = useQuietThreadShell(ref);
  const draftId = tab.kind === "draft" ? (tab.draftId as DraftId) : null;
  const draft = useComposerDraftStore((s) => (draftId ? s.getDraftSession(draftId) : null));
  const owner = draft ?? shell;
  const tabRef =
    ref ??
    (draft ? (draft.promotedTo ?? scopeThreadRef(draft.environmentId, draft.threadId)) : null);
  const report = useReportKey(tabRef, owner?.projectId);
  const reportTitle = useAtomValue(reportTitles, (titles) =>
    report ? titles.get(report) : undefined,
  );
  const project = useProject(
    owner?.projectId ? scopeProjectRef(owner.environmentId, owner.projectId) : null,
  );
  const firstLine = useComposerDraftStore((s) =>
    draftId && draft ? (s.getComposerDraft(draftId)?.prompt.trim().split("\n", 1)[0] ?? "") : null,
  );
  const tabSelection = useComposerDraftStore((s) => {
    if (!draftId || !draft) return shell?.modelSelection;
    const composer = s.getComposerDraft(draftId);
    const activeInstance = composer?.activeProvider;
    return activeInstance ? composer.modelSelectionByProvider[activeInstance] : undefined;
  });
  const tabDriver = !closed && !pinned && !report ? inferThreadDriver(tabSelection) : null;
  const active =
    tab.kind === "draft"
      ? params.draftId === tab.draftId
      : params.environmentId === tab.environmentId && params.threadId === tab.threadId;
  const reveal = (node: HTMLDivElement | null) => {
    if (active) node?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  if (
    tab.kind === "draft"
      ? firstLine === null
      : !shell || shell.archivedAt != null || shell.deletedAt != null
  )
    return null;
  const projectTitle = project?.isScratch ? undefined : project?.title;
  const title =
    reportTitle ||
    (draftId ? firstLine || projectTitle || (ko ? "초안" : "Draft") : shell?.title) ||
    (ko ? "새 대화" : "New chat");
  const Icon = closed
    ? HistoryIcon
    : pinned
      ? PinIcon
      : report
        ? FileTextIcon
        : draftId
          ? SquarePenIcon
          : MessageSquareIcon;
  const context = [
    report ? (ko ? "보고서" : "Report") : draftId ? (ko ? "초안" : "Draft") : null,
    project?.isScratch
      ? ko
        ? "프로젝트 없음"
        : "Without project"
      : projectTitle !== title
        ? projectTitle
        : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const closeLabel = ko ? "탭 닫기" : "Close tab";
  const destination =
    tab.kind === "server"
      ? {
          to: "/$environmentId/$threadId" as const,
          params: { environmentId: tab.environmentId, threadId: tab.threadId },
        }
      : { to: "/draft/$draftId" as const, params: { draftId: tab.draftId } };
  if (!actions)
    return (
      <>
        <MenuItem
          className={cn("gap-2.5 py-2", active && "bg-accent/70")}
          render={
            <Link {...destination} aria-label={title} onClick={active ? design?.chat : undefined} />
          }
        >
          {tabDriver ? (
            <ProviderLogo driver={tabDriver} className="size-3.5 shrink-0" />
          ) : (
            <Icon aria-hidden className="shrink-0" />
          )}
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-sm leading-5 wrap-anywhere">{title}</span>
            {context && (
              <span className="mt-0.5 block truncate text-meta text-muted-foreground">
                {context}
              </span>
            )}
          </span>
          {active && <CheckIcon aria-hidden className="shrink-0 text-info-foreground" />}
        </MenuItem>
        {active && closeActive && (
          <MenuItem onClick={closeActive}>
            <XIcon aria-hidden />
            {ko ? "현재 탭 닫기" : "Close current tab"}
          </MenuItem>
        )}
      </>
    );
  return (
    <div
      ref={reveal}
      draggable
      data-pinned={pinned}
      onDragStart={(event) => {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = "move";
        actions.setDrag(tab);
      }}
      onDragEnd={() => {
        actions.setDrag(null);
      }}
      onDragOver={(event) => {
        if (actions.getDrag()) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
      }}
      onDrop={(event) => {
        const from = actions.getDrag();
        if (!from) return;
        event.preventDefault();
        event.stopPropagation();
        actions.setDrag(null);
        moveWorkspace(from, tab);
      }}
      onContextMenu={(event) => actions.openMenu(event, { target: tab, pinned }, title)}
      onKeyDown={openContextMenuFromKeyboard}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        actions.close([tab]);
      }}
      className={tabClass(active && design?.view !== "document")}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <Link
              {...destination}
              draggable={false}
              onClick={
                active && design
                  ? (event) => {
                      if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
                        design.chat();
                    }
                  : undefined
              }
              data-workspace-key={workspaceKey(tab)}
              data-workspace-link={active ? "current" : "other"}
              className={cn(
                "flex min-w-0 flex-1 items-center justify-start gap-2 self-stretch rounded-[inherit] pl-3 @max-[4.5rem]/tab:justify-center @max-[4.5rem]/tab:px-0! outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active && !pinned
                  ? "pr-8"
                  : "pr-3 group-hover/workspace-tab:pr-8 group-focus-within/workspace-tab:pr-8 pointer-coarse:pr-8",
              )}
            >
              {tabDriver ? (
                <ProviderLogo
                  driver={tabDriver}
                  className={cn(
                    "size-3.5 shrink-0",
                    !pinned && "@min-[4.5rem]/tab:@max-[28rem]/workspace-strip:hidden",
                  )}
                />
              ) : (
                <Icon
                  aria-hidden
                  className={cn(
                    "size-3.5 shrink-0",
                    !pinned && "@min-[4.5rem]/tab:@max-[28rem]/workspace-strip:hidden",
                    active ? "text-foreground" : "text-muted-foreground",
                  )}
                />
              )}
              <span className="truncate @max-[4.5rem]/tab:sr-only">{title}</span>
            </Link>
          }
        />
        <TooltipPopup className="max-w-sm">
          <span className="block wrap-anywhere text-sm">{title}</span>
          {context && <span className="mt-1 block wrap-anywhere opacity-80">{context}</span>}
        </TooltipPopup>
      </Tooltip>
      <span
        className={cn(
          "absolute right-1 hidden items-center @min-[4.5rem]/tab:flex",
          (!active || pinned) &&
            "opacity-0 group-hover/workspace-tab:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100",
        )}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={closeLabel + " " + title}
                onClick={() => actions.close([tab])}
              >
                <XIcon aria-hidden className="size-3.5" />
              </Button>
            }
          />
          <TooltipPopup>{closeLabel}</TooltipPopup>
        </Tooltip>
      </span>
    </div>
  );
}

function FixedWorkspaceTab({
  active,
  close,
  closeLabel,
  children,
}: {
  active: boolean;
  close: (() => void) | null;
  closeLabel: string;
  children: (className: string) => ReactNode;
}) {
  return (
    <div className={tabClass(active)}>
      {children(
        cn(
          "flex min-w-0 flex-1 items-center justify-start gap-2 self-stretch rounded-[inherit] pl-3 @max-[4.5rem]/tab:justify-center @max-[4.5rem]/tab:px-0! outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          !close
            ? "pr-3"
            : active
              ? "pr-8"
              : "pr-3 group-hover/workspace-tab:pr-8 group-focus-within/workspace-tab:pr-8 pointer-coarse:pr-8",
        ),
      )}
      {close && (
        <span
          className={cn(
            "absolute right-1 hidden items-center @min-[4.5rem]/tab:flex",
            !active &&
              "opacity-0 group-hover/workspace-tab:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100",
          )}
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <Button size="icon-xs" variant="ghost" aria-label={closeLabel} onClick={close}>
                  <XIcon aria-hidden className="size-3.5" />
                </Button>
              }
            />
            <TooltipPopup>{closeLabel}</TooltipPopup>
          </Tooltip>
        </span>
      )}
    </div>
  );
}

function tabClass(active: boolean) {
  return cn(
    "@container/tab group/workspace-tab relative flex w-(--workspace-tab-width) min-w-0 shrink-0 snap-start items-center justify-start gap-1.5 rounded-lg border border-transparent bg-transparent text-muted-foreground transition-colors hover:bg-accent/55 hover:text-foreground",
    active &&
      "border-border/80 bg-card text-foreground font-medium shadow-xs dark:border-foreground/20 dark:bg-accent/85",
  );
}

function TerminalWorkspaceTab({ tab, menu = false }: { tab: TerminalStripTab; menu?: boolean }) {
  const terminals = useDeviceTerminalTabs();
  const active = tab.ids.some((id) => id === terminals?.activeId);
  const ko = useResearchLocale() === "ko";
  const label = tab.ended ? tab.title + (ko ? " · 연결 종료" : " · Disconnected") : tab.title;
  const destination = terminalLocation(tab.opens);
  const closeLabel = ko ? "탭 닫기" : "Close tab";
  const close = () => terminals?.closeTab(tab);
  const Icon = tab.split ? Columns2Icon : TerminalIcon;
  const reveal = (node: HTMLDivElement | null) => {
    if (active) node?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  if (menu)
    return (
      <>
        <MenuItem render={<Link {...destination} />}>
          <Icon aria-hidden />
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {active && <CheckIcon aria-hidden />}
        </MenuItem>
        {active && (
          <MenuItem onClick={close}>
            <XIcon aria-hidden />
            {ko ? "현재 탭 닫기" : "Close current tab"}
          </MenuItem>
        )}
      </>
    );
  return (
    <div
      ref={reveal}
      className={cn(tabClass(active), tab.split && "w-[calc(var(--workspace-tab-width)*4/3)]")}
      onAuxClick={(event) => {
        if (event.button === 1) {
          event.preventDefault();
          close();
        }
      }}
      onKeyDown={openContextMenuFromKeyboard}
      onContextMenu={rowMenu(label, [{ label: closeLabel, icon: "x", run: close }]).onContextMenu}
    >
      <Link
        {...destination}
        draggable={false}
        data-workspace-key={"terminal:" + tab.key}
        data-workspace-link={active ? "current" : "other"}
        title={label}
        className="flex min-w-0 flex-1 items-center justify-start gap-2 self-stretch rounded-[inherit] pr-8 pl-3 @max-[4.5rem]/tab:justify-center @max-[4.5rem]/tab:px-0! outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate @max-[4.5rem]/tab:sr-only">{label}</span>
      </Link>
      <span
        className={cn(
          "absolute right-1 hidden items-center @min-[4.5rem]/tab:flex",
          !active &&
            "opacity-0 group-hover/workspace-tab:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100",
        )}
      >
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={closeLabel + " " + tab.title}
          onClick={close}
        >
          <XIcon aria-hidden className="size-3.5" />
        </Button>
      </span>
    </div>
  );
}
type DesignTab = Pick<DesignNavigation, "view" | "canSplit" | "chat"> & {
  show: (split?: boolean) => void;
};
export function OpenWorkspaces({
  home = false,
  review = false,
  report,
  onNew,
  design,
}: {
  home?: boolean;
  review?: boolean;
  report?: (ArchiveTab & { close: () => void }) | null;
  onNew?: () => void;
  design?: DesignTab | null;
}) {
  const { open, closed } = useOpenWorkspaces();
  const dualPane = useDualPaneSplit(open);
  const terminals = useDeviceTerminalTabs()?.strip ?? [];
  const [stored, setReports] = useAtom(archiveTabs);
  const activeId = report?.id;
  const activeTitle = report?.title;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Register the loaded report in the shared strip across route unmounts.
  useEffect(() => {
    if (!activeId || !activeTitle) return;
    setReports((previous) => {
      const found = previous.find((t) => t.id === activeId);
      if (found?.title === activeTitle) return previous;
      const tab = { id: activeId, title: activeTitle };
      return found ? previous.map((t) => (t.id === activeId ? tab : t)) : [...previous, tab];
    });
  }, [activeId, activeTitle, setReports]);
  const showReview = typeof window !== "undefined" && !!window.reviewBridge;
  const reports = showReview ? stored : [];
  const hasTabs = open.length > 0 || terminals.length > 0 || reports.length > 0;
  const hidden = useHiddenFixedTabs();
  const homeShown = home || !hidden.includes("home");
  const reviewShown = showReview && (review || !hidden.includes("review"));
  // oxlint-disable-next-line ntpo/react-effect-budget -- Keep a closed Home or Review tab once the user returns to it from outside the strip.
  useEffect(() => {
    if (home) setFixedTabHidden("home", false);
    if (review) setFixedTabHidden("review", false);
  }, [home, review]);
  const navigate = useNavigate();
  const fixed = Number(homeShown) + Number(reviewShown) + (design ? 1 : 0);
  const splits = terminals.filter((tab) => tab.split).length;
  const total =
    fixed + open.length + terminals.length + reports.length + splits * (splitTabShare - 1);
  const fitTabs = (node: HTMLDivElement | null) => fitWorkspaceTabs(node, fixed, total);
  const start = useStartChatNew();
  const newChat = onNew ?? (() => void start());
  const ko = useResearchLocale() === "ko";
  const documentLabel = ko ? "실험 설계" : "Experiment design";
  const splitLabel = ko ? "나란히 보기" : "Side by side";
  const newChatLabel = ko ? "새 대화" : "New chat";
  const nav = useRef<HTMLElement>(null);
  const dragging = useRef<HomeReturnThread | null>(null);
  const close: Actions["close"] = (targets, fallback) => {
    const links = workspaceLinks(nav.current);
    const keys = new Set(targets.map(workspaceKey));
    const index = links.findIndex((link) => link.dataset.workspaceLink === "current");
    const removed = (link: HTMLAnchorElement) => keys.has(link.dataset.workspaceKey ?? "");
    const next =
      links.find((link) => fallback && link.dataset.workspaceKey === workspaceKey(fallback)) ??
      links.slice(index + 1).find((link) => !removed(link)) ??
      links
        .slice(0, index)
        .reverse()
        .find((link) => !removed(link));
    const active = links[index];
    if (active && removed(active)) {
      if (next) next.click();
      else void navigate({ to: "/" });
    }
    closeWorkspaces(targets);
  };
  const closeFixed = (tab: FixedTab, active: boolean) => {
    if (active) {
      const links = workspaceLinks(nav.current);
      const index = links.findIndex((link) => link.dataset.workspaceLink === "current");
      const next = links[index + 1] ?? links[index - 1];
      if (next) next.click();
      else void navigate({ to: "/" });
    }
    setFixedTabHidden(tab, true);
  };
  const reopen = [
    !homeShown && {
      tab: "home" as const,
      to: "/" as const,
      label: newChatLabel,
      Icon: SquarePenIcon,
    },
    showReview &&
      !reviewShown && {
        tab: "review" as const,
        to: "/review" as const,
        label: ko ? "보고서" : "Reports",
        Icon: FileTextIcon,
      },
  ].filter((item) => !!item);
  const openMenu: Actions["openMenu"] = async (event, tab, title) => {
    event.preventDefault();
    event.stopPropagation();
    const anchor = event.currentTarget.querySelector("a");
    anchor?.focus({ preventScroll: true });
    const target = tab.target;
    const index = open.findIndex((item) => item.target === target);
    const others = open.filter((item) => item.target !== target && !item.pinned);
    const right = open.slice(index + 1).filter((item) => !item.pinned);
    const previous = open[index - 1];
    const next = open[index + 1];
    const selected = await showContextMenuFallback(
      [
        { id: "title", label: title, header: true },
        {
          id: "pin",
          label: tab.pinned ? (ko ? "탭 고정 해제" : "Unpin tab") : ko ? "탭 고정" : "Pin tab",
          icon: tab.pinned ? "pin-off" : "pin",
        },
        {
          id: "left",
          label: ko ? "왼쪽으로 이동" : "Move left",
          icon: "arrow-left",
          disabled: previous?.pinned !== tab.pinned,
        },
        {
          id: "right",
          label: ko ? "오른쪽으로 이동" : "Move right",
          icon: "arrow-right",
          disabled: next?.pinned !== tab.pinned,
        },
        { id: "close", label: ko ? "탭 닫기" : "Close tab", icon: "x", separatorBefore: true },
        {
          id: "others",
          label: ko ? "다른 탭 닫기" : "Close other tabs",
          icon: "layers",
          disabled: !others.length,
        },
        {
          id: "after",
          label: ko ? "오른쪽 탭 닫기" : "Close tabs to the right",
          icon: "chevron-right",
          disabled: !right.length,
        },
      ],
      { x: event.clientX, y: event.clientY },
      contextMenuSourceOf(event),
    );
    if (!anchor?.isConnected) return;
    if (selected === "pin") pinWorkspace(target);
    if (selected === "left" && previous) moveWorkspace(target, previous.target);
    if (selected === "right" && next) moveWorkspace(target, next.target);
    if (selected === "close") close([target]);
    if (selected === "others")
      close(
        others.map((item) => item.target),
        target,
      );
    if (selected === "after")
      close(
        right.map((item) => item.target),
        target,
      );
  };
  return (
    <nav
      ref={nav}
      onFocus={(event) => {
        if (
          review &&
          event.currentTarget.scrollWidth > event.currentTarget.clientWidth &&
          event.target.matches(":focus-visible")
        )
          event.target.scrollIntoView({ block: "nearest", inline: "nearest" });
      }}
      onKeyDown={(event) => {
        if (
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          !(event.target instanceof HTMLElement)
        )
          return;
        const links = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>("[data-workspace-link]"),
        );
        const index = links.indexOf(event.target);
        if (index < 0) return;
        const next = nextTabIndex(index, event.key, links.length);
        if (next === null) return;
        event.preventDefault();
        links[next]?.focus();
      }}
      aria-label={ko ? "열린 작업" : "Open workspaces"}
      className={cn(
        "@container/workspace-strip flex min-w-0 flex-1 items-center self-stretch py-1 text-sm",
        review && "min-w-14 overflow-x-auto [scrollbar-width:none]",
      )}
    >
      <div
        ref={fitTabs}
        className={cn(
          "flex min-w-0 gap-1 self-stretch [-webkit-app-region:no-drag]",
          review && (hasTabs ? "min-w-21" : "min-w-14"),
        )}
        style={{ width: total * tabWidth + Math.max(0, Math.ceil(total) - 1) * tabGap }}
      >
        {homeShown && (
          <FixedWorkspaceTab
            active={home}
            closeLabel={(ko ? "탭 닫기" : "Close tab") + " " + newChatLabel}
            close={reviewShown || hasTabs ? () => closeFixed("home", home) : null}
          >
            {(className) => (
              <Link
                onKeyDown={openContextMenuFromKeyboard}
                onContextMenu={(event) =>
                  rowMenu(newChatLabel, [
                    {
                      label: ko ? "고정하지 않은 탭 닫기" : "Close unpinned tabs",
                      icon: "x",
                      disabled: !open.some((tab) => !tab.pinned),
                      run: () => close(open.filter((tab) => !tab.pinned).map((tab) => tab.target)),
                    },
                  ]).onContextMenu(event)
                }
                data-workspace-link={home ? "current" : "other"}
                to="/"
                activeOptions={{ exact: true }}
                className={className}
                aria-label={newChatLabel}
              >
                <SquarePenIcon aria-hidden className="size-3.5 shrink-0" />
                <span className="hidden min-w-0 truncate @min-[6.5rem]/tab:inline">
                  {newChatLabel}
                </span>
              </Link>
            )}
          </FixedWorkspaceTab>
        )}
        {reviewShown && (
          <FixedWorkspaceTab
            active={review && !report}
            closeLabel={(ko ? "탭 닫기" : "Close tab") + " " + (ko ? "보고서" : "Reports")}
            close={report ? null : () => closeFixed("review", review)}
          >
            {(className) => (
              <Link
                to="/review"
                search={{ intent: "list" }}
                aria-label={tr("보고서 목록")}
                data-workspace-link={review && !report ? "current" : "other"}
                className={className}
              >
                <FileTextIcon aria-hidden className="size-3.5 shrink-0" />
                <span className="hidden min-w-0 truncate @min-[4.5rem]/tab:inline">
                  {tr("보고서 목록")}
                </span>
              </Link>
            )}
          </FixedWorkspaceTab>
        )}
        <div
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
          onWheel={(event) => {
            if (!event.ctrlKey && !event.deltaX) event.currentTarget.scrollLeft += event.deltaY;
          }}
        >
          {reports.map((tab) => {
            const active = report?.id === tab.id;
            return (
              <FixedWorkspaceTab
                key={tab.id}
                active={active}
                closeLabel={
                  active
                    ? ko
                      ? "보고서 닫기"
                      : "Close report"
                    : (ko ? "탭 닫기 " : "Close tab ") + tab.title
                }
                close={
                  active
                    ? report.close
                    : () => setReports((prev) => prev.filter((t) => t.id !== tab.id))
                }
              >
                {(className) => (
                  <Link
                    to="/review/$projectId"
                    params={{ projectId: tab.id }}
                    onClick={active ? (event) => event.preventDefault() : undefined}
                    data-workspace-key={"report:" + tab.id}
                    data-workspace-link={active ? "current" : "other"}
                    className={className}
                    aria-label={tab.title}
                    title={tab.title}
                  >
                    <FileTextIcon aria-hidden className="size-3.5 shrink-0" />
                    <span className="hidden min-w-0 truncate @min-[4.5rem]/tab:inline">
                      {tab.title}
                    </span>
                  </Link>
                )}
              </FixedWorkspaceTab>
            );
          })}
          {open.map(({ target, pinned }) => (
            <WorkspaceTab
              tab={target}
              pinned={pinned}
              design={design}
              actions={{
                close,
                openMenu,
                getDrag: () => dragging.current,
                setDrag: (value) => {
                  dragging.current = value;
                },
              }}
              key={workspaceKey(target)}
            />
          ))}
          {terminals.map((tab) => (
            <TerminalWorkspaceTab key={tab.key} tab={tab} />
          ))}
        </div>
        {design && (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  data-workspace-link="design"
                  className={cn(
                    tabClass(design.view === "document"),
                    "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  )}
                  aria-label={documentLabel}
                  aria-pressed={design.view === "document"}
                  onClick={() => design.show()}
                />
              }
            >
              <CompassIcon aria-hidden className="size-3.5 shrink-0" />
              <span className="hidden min-w-0 truncate @min-[4.5rem]/tab:inline">
                {documentLabel}
              </span>
            </TooltipTrigger>
            <TooltipPopup>{documentLabel}</TooltipPopup>
          </Tooltip>
        )}
      </div>
      <div className="flex shrink-0 items-center @min-[29rem]/workspace-strip:px-1 [-webkit-app-region:no-drag]">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-xs"
                aria-label={newChatLabel}
                className={design ? "@max-[10rem]/workspace-strip:hidden" : undefined}
                onClick={newChat}
              >
                <PlusIcon aria-hidden />
              </Button>
            }
          />
          <TooltipPopup>{newChatLabel}</TooltipPopup>
        </Tooltip>
        <QuickLaunchPopover />
        {(dualPane || hasTabs || closed.length > 0 || reopen.length > 0) && (
          <Menu>
            <MenuTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={ko ? "열린 작업 목록" : "List open workspaces"}
                />
              }
            >
              <ChevronDownIcon aria-hidden />
            </MenuTrigger>
            <MenuPopup align="end" className="w-80 max-w-[90vw]">
              {reopen.map(({ tab, to, label, Icon }) => (
                <MenuItem key={tab} render={<Link to={to} />}>
                  <Icon aria-hidden />
                  {label}
                </MenuItem>
              ))}
              {hasTabs && (
                <MenuGroup>
                  <MenuGroupLabel>{ko ? "열린 탭" : "Open tabs"}</MenuGroupLabel>
                  {reports.map((tab) => (
                    <MenuItem
                      key={tab.id}
                      render={<Link to="/review/$projectId" params={{ projectId: tab.id }} />}
                    >
                      <FileTextIcon aria-hidden />
                      {tab.title}
                      {tab.id === activeId && <CheckIcon aria-hidden />}
                    </MenuItem>
                  ))}
                  {open.map(({ target, pinned }) => (
                    <WorkspaceTab
                      key={workspaceKey(target)}
                      tab={target}
                      design={design}
                      pinned={pinned}
                      closeActive={() => close([target])}
                    />
                  ))}
                  {terminals.map((tab) => (
                    <TerminalWorkspaceTab key={tab.key} tab={tab} menu />
                  ))}
                </MenuGroup>
              )}
              {design && (
                <>
                  <MenuItem onClick={newChat}>
                    <PlusIcon aria-hidden />
                    {newChatLabel}
                  </MenuItem>
                  <MenuItem onClick={() => design.show()}>
                    <CompassIcon aria-hidden />
                    {documentLabel}
                  </MenuItem>
                </>
              )}
              {dualPane && (
                <MenuItem onClick={dualPane.toggle}>
                  <Columns2Icon aria-hidden />
                  {dualPane.shown
                    ? ko
                      ? "나란히 보기 끄기"
                      : "Close side by side"
                    : ko
                      ? "두 대화 나란히 보기"
                      : "Two chats side by side"}
                </MenuItem>
              )}
              {closed.length > 0 && (
                <MenuGroup>
                  <MenuGroupLabel>{ko ? "최근 닫은 탭" : "Recently closed"}</MenuGroupLabel>
                  {closed.map((target) => (
                    <WorkspaceTab key={workspaceKey(target)} tab={target} closed />
                  ))}
                </MenuGroup>
              )}
            </MenuPopup>
          </Menu>
        )}
      </div>
      {design?.canSplit && (
        <Button
          type="button"
          size="sm"
          variant={design.view === "split" ? "secondary" : "ghost-muted"}
          className="ml-auto shrink-0 [-webkit-app-region:no-drag]"
          aria-label={splitLabel}
          title={splitLabel}
          aria-pressed={design.view === "split"}
          onClick={() => design.show(design.view !== "split")}
        >
          <Columns2Icon aria-hidden />
          <span className="hidden @min-[42rem]/workspace-strip:inline">{splitLabel}</span>
        </Button>
      )}
    </nav>
  );
}
