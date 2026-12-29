import type { ReactNode } from "react";

type StandalonePageTone = "pairing" | "error" | "brand";

export function StandalonePage({
  tone,
  masthead,
  children,
}: {
  readonly tone: StandalonePageTone;
  readonly masthead?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    // The page owns scrolling because root cannot scroll; safe centering keeps oversized cards top-aligned.
    <div className="relative h-full overflow-hidden bg-background text-foreground">
      <div className="relative flex h-full items-center-safe justify-center overflow-y-auto scrollbar-gutter-both px-4 py-10 sm:px-6">
        <section
          className={`relative w-full max-w-xl rounded-2xl border border-border/80 shadow-xl shadow-black/15 ${tone === "brand" ? "overflow-hidden bg-card" : "bg-card"}`}
        >
          {masthead}
          <div className="p-6 sm:p-8">{children}</div>
        </section>
      </div>
    </div>
  );
}

export function StandalonePageHeader({
  eyebrow,
  title,
  description,
}: {
  readonly eyebrow: ReactNode;
  readonly title: ReactNode;
  readonly description: ReactNode;
}) {
  return (
    <>
      <p className="text-[11px] font-semibold tracking-[0.18em] text-muted-foreground uppercase">
        {eyebrow}
      </p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
    </>
  );
}
