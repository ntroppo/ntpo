import { createContext, type ReactNode } from "react";
import { cn } from "~/lib/utils";
import { RelativeTimeLabel } from "../RelativeTimeLabel";

// The combined sidebar shares its height with projects. The Bots view keeps previews.
export const CompactBotList = createContext(false);

export function botPreviewTooltip(name: string, preview: string | undefined) {
  return {
    hidden: false,
    className: "text-sm",
    children: (
      <>
        <span className="block font-medium">{name}</span>
        {preview && <span className="mt-0.5 line-clamp-4 text-muted-foreground">{preview}</span>}
      </>
    ),
  };
}

// Keep both kinds of bot aligned. The menu occupies the timestamp's corner on
// hover or keyboard focus. The preview can always use the full second line.
export function NtpoBotSidebarLabel({
  compact,
  name,
  at,
  unread = false,
  signals,
  badges,
  preview,
}: {
  compact: boolean;
  name: string;
  at: string | null;
  unread?: boolean;
  signals: ReactNode;
  badges?: ReactNode;
  preview: string | null;
}) {
  return (
    <span className="@container/bot-line flex min-w-0 flex-1 flex-col gap-0.5 group-data-[collapsible=icon]:hidden">
      <span className="group/bot-title flex h-5 min-w-0 items-center gap-1.5 group-hover/menu-item:mr-6 group-focus-within/menu-item:mr-6 group-has-data-popup-open/menu-item:mr-6 pointer-coarse:mr-6">
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-sm text-sidebar-foreground",
            unread ? "font-semibold" : "font-normal",
          )}
        >
          {name}
          {unread && <span className="sr-only">, unread</span>}
        </span>
        {signals}
        {compact && badges}
        {at && (
          <span
            data-slot="ntpo-bot-relative-time"
            className="shrink-0 text-xs font-normal tabular-nums text-sidebar-muted-foreground @max-[8rem]/bot-line:sr-only group-has-[[data-slot=ntpo-bot-waiting-mark]]/bot-title:@max-[12rem]/bot-line:sr-only group-has-[[data-slot=badge]]/bot-title:@max-[12rem]/bot-line:sr-only group-hover/menu-item:sr-only group-focus-within/menu-item:sr-only group-has-data-popup-open/menu-item:sr-only pointer-coarse:sr-only"
          >
            <RelativeTimeLabel timestamp={at} />
          </span>
        )}
      </span>
      {!compact && (badges || preview) && (
        <span className="flex min-w-0 items-center gap-1.5">
          {badges}
          {preview && (
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-xs leading-4",
                unread
                  ? "font-medium text-sidebar-foreground"
                  : "font-normal text-sidebar-muted-foreground",
              )}
            >
              {preview}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
