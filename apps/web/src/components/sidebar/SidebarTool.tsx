import type { ComponentProps } from "react";
import { Button } from "../ui/button";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";

export function SidebarTool({
  label,
  ...props
}: ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost-muted" size="icon-xs" aria-label={label} {...props} />}
      />
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}
