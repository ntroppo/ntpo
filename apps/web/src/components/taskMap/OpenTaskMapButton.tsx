import type { ScopedThreadRef } from "@ntpo/contracts";
import { useGT } from "gt-react";

import { WorkflowIcon } from "~/components/solar";
import { useRightPanelStore } from "~/rightPanelStore";
import { ThreadDetailsControl } from "../chat/ThreadDetailsControl";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/** Opens the task tab from the thread details, where the same tasks are listed. */
export function OpenTaskMapButton({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const label = gt("See tasks as a map");
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ThreadDetailsControl
            size="icon-xs"
            variant="ghost"
            part="icon"
            aria-label={label}
            onClick={() => useRightPanelStore.getState().open(threadRef, "tasks")}
          />
        }
      >
        <WorkflowIcon className="size-3.5" />
      </TooltipTrigger>
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}
