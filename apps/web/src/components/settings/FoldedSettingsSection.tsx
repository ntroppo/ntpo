import { SettingsGroup } from "./SettingsGroup";
import { type ReactNode } from "react";

import { useSettingsSearchTarget } from "./settingsLayout";

export function FoldedSettingsSection({
  id,
  title,
  summary,
  control,
  headerPlacement = "inside",
  children,
}: {
  readonly id: string;
  readonly title: ReactNode;
  readonly summary?: string | null;
  readonly control?: ReactNode;
  readonly headerPlacement?: "inside" | "outside";
  readonly children: ReactNode;
}) {
  const targetRef = useSettingsSearchTarget<HTMLElement>(id);
  const header = (
    <div
      data-settings-scroll-target
      className="flex min-h-10 flex-wrap items-center gap-2 px-3 py-2 sm:px-4"
    >
      <h2 className="text-sm font-medium">{title}</h2>
      {summary && <span className="min-w-0 truncate text-xs text-muted-foreground">{summary}</span>}
      {control && <div className="ms-auto flex max-w-full">{control}</div>}
    </div>
  );
  return (
    <section id={id} ref={targetRef} tabIndex={-1} className="outline-none">
      {headerPlacement === "outside" ? (
        <>
          {header}
          <SettingsGroup>{children}</SettingsGroup>
        </>
      ) : (
        <SettingsGroup divided={false}>
          {header}
          <div className="border-t border-border/50 *:not-first:border-t *:not-first:border-border/50">
            {children}
          </div>
        </SettingsGroup>
      )}
    </section>
  );
}
