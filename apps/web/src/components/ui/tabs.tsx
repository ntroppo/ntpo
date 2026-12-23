import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";

import { SelectionIndicator } from "./SelectionIndicator";
import { cn } from "~/lib/utils";

/**
 * In-page tabs that switch whole panels. They carry
 * tab semantics (`tablist`, `aria-selected`, arrow keys, linked panels) for that job.
 */
function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root className={cn("flex flex-col", className)} data-slot="tabs" {...props} />
  );
}

const LIST_VARIANTS = {
  default: "flex gap-0.5 rounded-lg bg-input/40 p-0.5",
  // Bare text tabs on the surface itself.
  plain: "flex gap-1",
} as const;

function TabsList({
  className,
  children,
  variant = "default",
  ...props
}: TabsPrimitive.List.Props & { variant?: keyof typeof LIST_VARIANTS }) {
  return (
    <TabsPrimitive.List
      className={cn("selection-track", LIST_VARIANTS[variant], className)}
      data-slot="tabs-list"
      {...props}
    >
      {children}
      <SelectionIndicator kind="line" />
    </TabsPrimitive.List>
  );
}

const TAB_VARIANTS = {
  default: "h-7 gap-1.5 px-2.5 text-xs",
  // An icon over a short label, so several destinations share a narrow row without scrolling.
  stacked: "h-auto flex-col gap-0.5 px-0.5 py-1.5 text-[0.6875rem] leading-none [&_svg]:size-4",
  // Distribute short labels across a narrow inspector.
  panel: "h-8 gap-1 px-2 text-sm",
  // For a plain list: a content-sized text label.
  plain: "h-7 flex-none px-3 text-sm",
} as const;

function TabsTab({
  className,
  variant = "default",
  ...props
}: TabsPrimitive.Tab.Props & { variant?: keyof typeof TAB_VARIANTS }) {
  return (
    <TabsPrimitive.Tab
      className={cn(
        "inline-flex min-w-0 flex-1 cursor-pointer select-none items-center justify-center whitespace-nowrap rounded-md font-medium text-muted-foreground outline-none transition-colors duration-adjust not-data-active:hover:bg-background/55 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-active:text-foreground dark:not-data-active:hover:bg-input/32",
        TAB_VARIANTS[variant],
        className,
      )}
      data-slot="tabs-tab"
      {...props}
    />
  );
}

function TabsPanel({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      className={cn(
        "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        className,
      )}
      data-slot="tabs-panel"
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsPanel, TabsTab };
