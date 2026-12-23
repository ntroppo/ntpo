import type { ReactNode } from "react";

export function DraftHeroProjectHeading({
  title,
  children,
}: {
  title: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto mb-2 flex w-full max-w-(--chat-content-max-width) flex-col items-center gap-3">
      <h1 className="w-full text-center text-xl font-semibold tracking-tight text-foreground @md/chat-lane:text-2xl">
        {title}
      </h1>
      {children && (
        <div className="flex w-full min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-sm">
          {children}
        </div>
      )}
    </div>
  );
}
