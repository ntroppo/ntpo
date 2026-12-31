import {
  AlarmClockIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleDotIcon,
  MessageCircleQuestionIcon,
  ShieldQuestionIcon,
} from "~/components/solar";

import { observeVisibleAnimation } from "../../lib/visibleAnimation";
import { synchronizeSidebarSpinner } from "./sidebarSpinner";

export type ThreadMark =
  | "working"
  | "waiting"
  | "approval"
  | "input"
  | "request"
  | "failed"
  | "limited"
  | "done"
  | "snoozed"
  | "settled";

export function SidebarWorkingSpinner() {
  return (
    <svg
      ref={observeVisibleAnimation}
      aria-hidden
      viewBox="0 0 16 16"
      className="size-3.5 shrink-0 text-info-foreground motion-safe:visible-animate-sidebar-spin motion-reduce:animate-none"
      onAnimationStart={synchronizeSidebarSpinner}
      fill="none"
    >
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.25" />
      <path d="M8 2a6 6 0 0 1 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export const SidebarUnreadDot = () => (
  <span aria-hidden className="size-2 shrink-0 rounded-full bg-info" />
);

function MarkIcon({ mark }: { readonly mark: ThreadMark }) {
  switch (mark) {
    case "working":
      return <SidebarWorkingSpinner />;
    case "waiting":
      return <CircleDotIcon className="size-3.5 text-muted-foreground" />;
    case "approval":
      return <ShieldQuestionIcon className="size-3.5 text-warning-foreground" />;
    case "input":
    case "request":
      return <MessageCircleQuestionIcon className="size-3.5 text-warning-foreground" />;
    case "failed":
      return <CircleAlertIcon className="size-3.5 text-error-foreground" />;
    case "limited":
      return <CircleAlertIcon className="size-3.5 text-warning-foreground" />;
    case "done":
      return <SidebarUnreadDot />;
    case "snoozed":
      return <AlarmClockIcon className="size-3.5 text-muted-foreground" />;
    case "settled":
      return <CheckIcon className="size-3.5 text-muted-foreground" />;
  }
}

/** The leading slot of a conversation row. It keeps its width when empty, so titles line up. */
export function SidebarThreadMark({ mark }: { readonly mark: ThreadMark | null }) {
  return (
    <span aria-hidden className="flex size-3.5 shrink-0 items-center justify-center">
      {mark === null ? null : <MarkIcon mark={mark} />}
    </span>
  );
}
