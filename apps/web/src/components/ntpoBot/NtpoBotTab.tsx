import { useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useResearchLocale } from "~/research/i18n";
import { rowMenu } from "~/workspaceContextMenu";
import { useHomeRailDestination } from "../sidebar/homeReturnThread";
import { XIcon } from "../solar";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export function NtpoBotTab({ title, children }: { title: string; children: ReactNode }) {
  const navigate = useNavigate();
  const destination = useHomeRailDestination();
  const label = useResearchLocale() === "ko" ? "탭 닫기" : "Close tab";
  // Bot chats live outside the workspace shelf. Closing one only leaves its route.
  const close = () => {
    if (destination.kind === "thread") {
      const { environmentId, threadId } = destination;
      return navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId, threadId },
        replace: true,
      });
    }
    if (destination.kind === "draft") {
      return navigate({
        to: "/draft/$draftId",
        params: { draftId: destination.draftId },
        replace: true,
      });
    }
    return navigate({ to: "/", replace: true });
  };

  return (
    <div
      className="flex min-w-0 max-w-[48%] items-center self-stretch my-1 rounded-md bg-sidebar-row-active pr-1 text-foreground [-webkit-app-region:no-drag]"
      {...rowMenu(title, [{ label, icon: "x", run: close }])}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        void close();
      }}
    >
      <div className="flex min-w-0 items-center gap-2">{children}</div>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={label + " " + title}
              onClick={() => void close()}
            >
              <XIcon aria-hidden className="size-3.5" />
            </Button>
          }
        />
        <TooltipPopup>{label}</TooltipPopup>
      </Tooltip>
    </div>
  );
}
