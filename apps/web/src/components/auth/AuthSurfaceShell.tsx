import type { ReactNode } from "react";

import { NtpoWordmark } from "../NtpoWordmark";
import { BrandChannelPill } from "../sidebar/BrandChannelPill";
import { currentBrandChannel } from "../sidebar/brandChannel";
import { StandalonePage } from "../ui/standalone-page";

export function AuthSurfaceShell({ children }: { readonly children: ReactNode }) {
  return (
    <StandalonePage
      tone="brand"
      masthead={
        <header className="flex h-24 items-center gap-2 bg-background p-5 text-foreground sm:p-6">
          <NtpoWordmark aria-hidden className="size-6 shrink-0" />
          <span className="font-brand text-lg font-bold">ntpo</span>
          <BrandChannelPill channel={currentBrandChannel()} />
        </header>
      }
    >
      {children}
    </StandalonePage>
  );
}
