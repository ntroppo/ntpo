import { useNtpoHeroGreeting } from "./heroGreeting";
import { NtpoDotLogo } from "./NtpoDotLogo";

export type FriendlyAgentDriver = "claudeAgent" | "codex" | null;

export interface FriendlyChatHeroProps {
  readonly driver: FriendlyAgentDriver;
  readonly ko: boolean;
  readonly children?: React.ReactNode;
}

export function FriendlyChatHero({ ko, children }: FriendlyChatHeroProps) {
  const greeting = useNtpoHeroGreeting(ko);
  return (
    <div
      data-friendly-chat-hero
      className="mx-auto mb-3 flex w-full max-w-(--chat-content-max-width) flex-col items-center gap-3 text-center"
    >
      <NtpoDotLogo width={160} />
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
