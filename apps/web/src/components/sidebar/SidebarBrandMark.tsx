import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";

import ntpoMark from "../../../../../assets/prod/logo.svg?url";
import { ArrowLeftIcon } from "~/components/solar";
import { useResearchLocale } from "~/research/i18n";
import { navigateHistory, useCanNavigateHistory } from "../../navigationHistory";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

// Inline size of the mark plus its gap, so titlebar content can clear it.
export const SIDEBAR_BRAND_MARK_INLINE_SIZE = "2rem";
// Single back button ("← 돌아가기" / "← Back") after the sidebar toggle.
export const SIDEBAR_HISTORY_INLINE_SIZE = "4.75rem";

export const historyNavigationSupported = () =>
  typeof window !== "undefined" && "navigation" in window;

export function SidebarBrandMark() {
  const gt = useGT();
  const label = gt("Home");
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to="/"
            aria-label={label}
            draggable={false}
            className="pointer-events-auto mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-hidden [-webkit-app-region:no-drag]"
          >
            <img
              src={ntpoMark}
              width={20}
              height={20}
              alt=""
              draggable={false}
              className="rounded-sm"
            />
          </Link>
        }
      />
      <TooltipPopup side="bottom">{label}</TooltipPopup>
    </Tooltip>
  );
}

export function SidebarHistoryButtons() {
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const enabled = useCanNavigateHistory("back");
  const label = ko ? "돌아가기" : gt("Back");
  return (
    <span className="pointer-events-auto flex shrink-0 items-center [-webkit-app-region:no-drag]">
      <Button
        variant="ghost-muted"
        size="compact"
        aria-label={label}
        disabled={!enabled}
        onClick={() => navigateHistory("back")}
      >
        <ArrowLeftIcon aria-hidden />
        <span>{label}</span>
      </Button>
    </span>
  );
}
