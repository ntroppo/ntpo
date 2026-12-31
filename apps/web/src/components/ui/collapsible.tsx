import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { useState, type ComponentProps, type ReactNode } from "react";

import { ChevronDownIcon, ChevronRightIcon } from "~/components/solar";
import { cn } from "~/lib/utils";

function Collapsible({ ...props }: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

function CollapsibleTrigger({ className, ...props }: CollapsiblePrimitive.Trigger.Props) {
  return (
    <CollapsiblePrimitive.Trigger
      className={cn("cursor-pointer", className)}
      data-slot="collapsible-trigger"
      {...props}
    />
  );
}

function CollapsiblePanel({
  className,
  animate = true,
  ...props
}: CollapsiblePrimitive.Panel.Props & { animate?: boolean }) {
  return (
    <CollapsiblePrimitive.Panel
      className={cn(
        "overflow-hidden",
        animate &&
          "h-(--collapsible-panel-height) transition-[height,opacity] duration-enter ease-legato motion-reduce:transition-none data-starting-style:h-0 data-starting-style:opacity-0 data-ending-style:h-0 data-ending-style:opacity-0 data-ending-style:duration-exit data-open:data-ending-style:[height:var(--collapsible-panel-height)] data-open:data-ending-style:opacity-100",
        className,
      )}
      data-slot="collapsible-panel"
      {...props}
    />
  );
}

/** For a region whose trigger lives elsewhere. Keeps its last open content while closing. */
function CollapsibleRegion({
  open,
  children,
  ...props
}: Omit<ComponentProps<typeof CollapsiblePanel>, "children"> & {
  open: boolean;
  children: ReactNode;
}) {
  const [kept, setKept] = useState(children);
  if (open && kept !== children) setKept(children);
  return (
    <Collapsible open={open} className="contents">
      <CollapsiblePanel inert={!open} {...props}>
        {open ? children : kept}
      </CollapsiblePanel>
    </Collapsible>
  );
}

function DisclosureChevron({
  open,
  placement = "leading",
  tone = "inherit",
  className,
}: {
  open: boolean;
  placement?: "leading" | "trailing";
  tone?: "inherit" | "muted" | "secondary";
  className?: string;
}) {
  const Icon = placement === "leading" ? ChevronRightIcon : ChevronDownIcon;
  return (
    <Icon
      aria-hidden
      className={cn(
        "size-3.5 shrink-0 transition-transform ease-legato motion-reduce:transition-none",
        tone === "muted" && "text-muted-foreground",
        tone === "secondary" && "text-secondary-ink",
        open ? "duration-enter" : "duration-exit",
        open && (placement === "leading" ? "rotate-90" : "rotate-180"),
        className,
      )}
    />
  );
}

export {
  Collapsible,
  CollapsibleTrigger,
  CollapsiblePanel,
  CollapsiblePanel as CollapsibleContent,
  CollapsibleRegion,
  DisclosureChevron,
};
