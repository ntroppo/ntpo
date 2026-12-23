import type { ReactNode } from "react";
export function Section({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} data-pull-request-summary-section>
      <div className="sticky top-0 z-10 flex w-full items-center bg-background pr-4">
        <h3 className="min-w-0 flex-1 px-4 py-3 text-xs font-medium text-muted-foreground">
          {title}
        </h3>
        {actions}
      </div>
      <div className="px-4 pb-4">{children}</div>
    </section>
  );
}
export function MetaRow({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-h-7 min-w-0 grid-cols-[6rem_minmax(0,1fr)] items-center gap-2 text-xs sm:min-h-6">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        {icon}
        {label}
      </span>
      <span className="min-w-0 text-foreground">{children}</span>
    </div>
  );
}
