import * as DateTime from "effect/DateTime";
import { SKILL_MENTION_PATTERN } from "@ntpo/shared/composerInlineTokens";

export function codexTimestamp(seconds: number | null | undefined): DateTime.Utc {
  return seconds === null || seconds === undefined
    ? DateTime.nowUnsafe()
    : DateTime.makeUnsafe(seconds * 1000);
}

export function codexSkillMentionText(text: string, verbatimPrefixLength = 0): string {
  return (
    text.slice(0, verbatimPrefixLength) +
    text.slice(verbatimPrefixLength).replace(SKILL_MENTION_PATTERN, "$1$$$2")
  );
}
