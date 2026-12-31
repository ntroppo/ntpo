import { useState } from "react";

import { getNtpoHeroGreeting } from "./ntpoAsciiLogo";
import { NtpoAsciiLogoHero } from "./NtpoAsciiLogoHero";

export type FriendlyAgentDriver = "claudeAgent" | "codex" | null;

export interface FriendlyChatHeroProps {
  readonly driver: FriendlyAgentDriver;
  readonly ko: boolean;
  /** Optional hour override (0-23) for deterministic tests and previews. */
  readonly hour?: number | undefined;
  readonly children?: React.ReactNode;
}

export function FriendlyChatHero({ ko, hour, children }: FriendlyChatHeroProps) {
  const [currentHour] = useState(() => new Date().getHours());
  const greeting = getNtpoHeroGreeting(hour ?? currentHour, ko);
  return (
    <div
      data-friendly-chat-hero
      className="mx-auto mb-3 flex w-full max-w-(--chat-content-max-width) flex-col items-center gap-3 text-center"
    >
      <NtpoAsciiLogoHero />
      <h1 className="text-lg font-medium tracking-tight text-foreground/90 @md/chat-lane:text-xl">
        {greeting}
      </h1>
      {children ? (
        <div className="flex w-full min-w-0 flex-wrap items-center justify-center text-sm text-muted-foreground">
          {children}
        </div>
      ) : null}
    </div>
  );
}
