import type { ProviderAdapterV2TurnInput } from "@ntpo/provider-core/server/ProviderAdapter";
import { providerMessageTextWithAttachmentPaths } from "@ntpo/provider-core/server/attachmentPrompt";
import * as Effect from "effect/Effect";
import { resolveAttachmentPath } from "../attachmentStore.ts";

type TurnContext = Pick<ProviderAdapterV2TurnInput, "appContext" | "inlineContextLength"> & {
  readonly message?: Pick<ProviderAdapterV2TurnInput["message"], "text" | "attachments">;
};

// Only count generated skill blocks, leaving sender notes and user-authored tags in the prompt.
export function providerSkillBytes(expanded: string, original: string) {
  if (expanded === original) return 0;
  const prefix = expanded.slice(0, Math.max(0, expanded.length - original.length));
  const start = prefix.indexOf("<ntpo_skill ");
  const closing = "</ntpo_skill>\n\n";
  const end = prefix.lastIndexOf(closing);
  return start >= 0 && end > start
    ? Buffer.byteLength(prefix.slice(start, end + closing.length))
    : 0;
}

export const providerTurnContextReceipt = Effect.fn("ProviderTurn.contextReceipt")(function* (
  input: TurnContext,
  attachmentsDir: string,
  sizes: {
    readonly memoryBytes?: number;
    readonly historyBytes?: number;
    readonly skillBytes?: number;
  } = {},
) {
  const { memoryBytes = 0, historyBytes = 0 } = sizes;
  const text = input.message?.text ?? "";
  const inline = input.inlineContextLength ?? 0;
  const messageBytes = Buffer.byteLength(text.slice(inline));
  const skillBytes = Math.min(messageBytes, sizes.skillBytes ?? 0);
  const promptBytes = messageBytes - skillBytes;
  const handoffBytes = historyBytes + Buffer.byteLength(text.slice(0, inline));
  const appContextBytes = (input.appContext ?? []).reduce(
    (sum, entry) => sum + Buffer.byteLength(entry.text),
    0,
  );
  const attachments = input.message?.attachments ?? [];
  let attachmentTextBytes = 0;
  if (attachments.length) {
    const rendered = yield* providerMessageTextWithAttachmentPaths({
      text,
      attachments,
      resolveAttachmentPath: (attachment) => resolveAttachmentPath({ attachmentsDir, attachment }),
    });
    attachmentTextBytes = Buffer.byteLength(rendered.slice(text.length));
  }
  const totalInjectedBytes =
    promptBytes + memoryBytes + skillBytes + appContextBytes + handoffBytes + attachmentTextBytes;
  return {
    promptBytes,
    memoryBytes,
    skillBytes,
    appContextBytes,
    handoffBytes,
    attachmentTextBytes,
    totalInjectedBytes,
    estimatedTokens: Math.ceil(totalInjectedBytes / 4),
  };
});
