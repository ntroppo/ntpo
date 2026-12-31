import { type ReactNode, useState } from "react";

import { observeIntersection } from "~/lib/observeIntersection";
import { SidebarConversationRow, type SidebarConversationRowProps } from "./SidebarConversationRow";

const SIDEBAR_LAZY_ROW_OVERSCAN_PX = 480;
const SIDEBAR_SCROLLER = '[data-slot="scroll-area-viewport"]';

function isNearScroller(node: HTMLElement, scroller: Element | null): boolean {
  const bounds = scroller?.getBoundingClientRect() ?? {
    top: 0,
    bottom: window.innerHeight,
    height: window.innerHeight,
  };
  // A hidden sidebar has no box yet; the observer mounts rows once it shows.
  if (bounds.height === 0) return false;
  const rect = node.getBoundingClientRect();
  return (
    rect.bottom >= bounds.top - SIDEBAR_LAZY_ROW_OVERSCAN_PX &&
    rect.top <= bounds.bottom + SIDEBAR_LAZY_ROW_OVERSCAN_PX
  );
}

/**
 * Stands in for a sidebar row until it nears the sidebar's scroll viewport, then renders the row
 * and keeps it. The placeholder keeps the row's list key and keyboard target so pointer
 * hit-testing and arrow-key navigation still see every row.
 */
export function SidebarLazyRow(props: {
  rowKey: string;
  label: string;
  navigationParent?: string | undefined;
  eager: boolean;
  children: ReactNode;
}) {
  const [revealed, setRevealed] = useState(false);
  if (props.eager && !revealed) setRevealed(true);
  if (revealed || props.eager) return props.children;
  return (
    <SidebarRowPlaceholder
      rowKey={props.rowKey}
      label={props.label}
      navigationParent={props.navigationParent}
      onReveal={() => setRevealed(true)}
    />
  );
}

function SidebarRowPlaceholder(props: {
  rowKey: string;
  label: string;
  navigationParent: string | undefined;
  onReveal: () => void;
}) {
  const { onReveal } = props;
  // Measured during commit so rows already in view mount before the first paint.
  const attach = (node: HTMLLIElement | null) => {
    if (node === null) return undefined;
    const scroller = node.closest(SIDEBAR_SCROLLER);
    if (isNearScroller(node, scroller)) {
      onReveal();
      return undefined;
    }
    return observeIntersection(
      node,
      (entry) => {
        if (entry.isIntersecting) onReveal();
      },
      { root: scroller, rootMargin: `${SIDEBAR_LAZY_ROW_OVERSCAN_PX}px 0px` },
    );
  };
  return (
    <li ref={attach} data-thread-item={props.rowKey} data-sidebar-lazy-row="" className="list-none">
      <div
        role="button"
        tabIndex={0}
        data-sidebar-row={props.rowKey}
        data-sidebar-parent={props.navigationParent}
        aria-label={props.label}
        className="h-8"
        onFocus={onReveal}
      />
    </li>
  );
}

export function LazyConversationRow(props: SidebarConversationRowProps) {
  return (
    <SidebarLazyRow
      rowKey={props.threadKey}
      label={props.thread.title}
      navigationParent={props.navigationParent}
      // These rows act on their own DOM at once: the route reveal scrolls, rename focuses its
      // input, folded children have their own height, and sweeps paint badges.
      eager={
        props.isActive ||
        props.isRenaming ||
        props.launchGroup !== undefined ||
        props.openSubagent !== null ||
        props.sweepAction !== null
      }
    >
      <SidebarConversationRow {...props} />
    </SidebarLazyRow>
  );
}
