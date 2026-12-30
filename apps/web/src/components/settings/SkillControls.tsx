import type { ReactNode } from "react";

/** The right side of every skill row, so sources, switches and delete buttons line up. */
export function SkillControls({
  source,
  children,
  action,
}: {
  readonly source: ReactNode;
  readonly children: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <div className="flex w-full min-w-0 items-center gap-3 @min-[32rem]/settings-row:w-auto">
      <div className="mr-auto flex min-w-0 items-center gap-3 text-xs text-muted-foreground">
        {source}
      </div>
      {children}
      <div className="flex w-7 shrink-0 justify-center">{action}</div>
    </div>
  );
}
