import {
  ntpoBotAccent,
  ntpoBotMemberPicture,
  ntpoBotName,
  type NtpoBotAccent,
} from "@ntpo/client-runtime/ntpoBot";
import type { BotProfile } from "@ntpo/contracts";
import { createContext, useContext, type CSSProperties } from "react";

/** The member bot whose chat, task pane or work panel is open; null for the main bot. */
export const NtpoBotMemberContext = createContext<BotProfile | null>(null);

/** The main bot's profile where its route has read the bot list; null otherwise. */
export const NtpoBotMainProfileContext = createContext<BotProfile | null>(null);

export function useNtpoBotMember(): BotProfile | null {
  return useContext(NtpoBotMemberContext);
}

/** What the open chat is called: the member's name, else the main bot's, else ntpo bot. */
export function useNtpoBotName(): string {
  const member = useContext(NtpoBotMemberContext);
  const main = useContext(NtpoBotMainProfileContext);
  return ntpoBotName(member ?? main);
}

/** The main bot's name, for text about the main bot even inside a member's chat. */
export function useNtpoBotMainName(): string {
  return ntpoBotName(useContext(NtpoBotMainProfileContext));
}

/**
 * The open chat's bot as its avatar draws it: a member's emoji or initial on its colour, as in
 * the roster, else the main bot's avatar (null draws the face) with no colour.
 */
export function useNtpoBotPicture(): {
  readonly emoji: string | null;
  readonly accent: NtpoBotAccent | null;
} {
  const member = useContext(NtpoBotMemberContext);
  const main = useContext(NtpoBotMainProfileContext);
  return member === null
    ? { emoji: main?.avatar ?? null, accent: null }
    : { emoji: ntpoBotMemberPicture(member), accent: ntpoBotAccent(member) };
}

/**
 * The open member's accent as custom properties on the chat root, so its person pill and Send
 * read it. Null for the main bot and a member without a color: they keep the theme's neutral.
 */
export function useNtpoBotAccentStyle(): CSSProperties | undefined {
  const accent = ntpoBotAccent(useContext(NtpoBotMemberContext));
  return accent === null
    ? undefined
    : ({
        "--ntpo-bot-accent": accent.background,
        "--ntpo-bot-accent-foreground": accent.foreground,
      } as CSSProperties);
}

/** The /bot search that keeps a task link on the bot it belongs to. */
export function ntpoBotSearch(member: BotProfile | null): { bot?: BotProfile["botId"] } {
  return member === null ? {} : { bot: member.botId };
}

/** What useBotThreads needs to follow one member's work. */
export function memberThreadsKey(member: BotProfile | null) {
  return member === null ? null : { botId: member.botId, threadId: member.sessionThreadId };
}
