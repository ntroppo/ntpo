import { useMessages } from "gt-react";
import type { RuntimeMode } from "@ntpo/contracts";
import { CheckIcon } from "~/components/solar";
import { cn } from "~/lib/utils";
import { SelectItem } from "../ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { runtimeModeConfig } from "./runtimeModeConfig";

export function RuntimeModeItem({
  mode,
  option,
}: {
  mode: RuntimeMode;
  option: (typeof runtimeModeConfig)[RuntimeMode];
}) {
  const m = useMessages();
  const Icon = option.icon;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <SelectItem
            value={mode}
            aria-description={m(option.description)}
            className="group/permission"
          />
        }
      >
        <span className="flex w-40 items-center gap-2 sm:text-detail">
          <Icon
            aria-hidden
            className={cn("size-4", mode === "full-access" ? "text-warning" : "text-foreground")}
          />
          <span className="min-w-0 flex-1 truncate">{m(option.label)}</span>
          <CheckIcon
            aria-hidden
            className="invisible size-3.5 text-foreground group-data-selected/permission:visible"
          />
        </span>
      </TooltipTrigger>
      <TooltipPopup side="left">{m(option.description)}</TooltipPopup>
    </Tooltip>
  );
}
