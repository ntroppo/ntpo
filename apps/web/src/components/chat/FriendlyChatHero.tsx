import { MessageSquareIcon } from "~/components/solar";
import { ProviderLogo } from "./ProviderLogo";

export type FriendlyAgentDriver = "claudeAgent" | "codex" | null;

export interface FriendlyChatHeroProps {
  readonly driver: FriendlyAgentDriver;
  readonly ko: boolean;
  readonly children?: React.ReactNode;
}

export function FriendlyChatHero({ driver, ko, children }: FriendlyChatHeroProps) {
  return (
    <div
      data-friendly-chat-hero
      className="mx-auto mb-2 flex w-full max-w-(--chat-content-max-width) flex-col items-center gap-3 text-center"
    >
      {driver ? (
        <ProviderLogo driver={driver} className="size-6" />
      ) : (
        <MessageSquareIcon aria-hidden className="size-6 text-foreground/85" />
      )}
      <h1 className="text-xl font-semibold tracking-tight text-foreground @md/chat-lane:text-2xl">
        {ko ? "무엇을 해볼까요?" : "What can we work on?"}
      </h1>
      {children ? (
        <div className="flex w-full min-w-0 flex-wrap items-center justify-center text-sm text-muted-foreground">
          {children}
        </div>
      ) : null}
    </div>
  );
}
