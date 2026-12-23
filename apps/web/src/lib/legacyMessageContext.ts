import type { OrchestrationMessageContext } from "@ntpo/contracts";
import { serializeLegacyContextMessage } from "@ntpo/shared/composerContextLegacySend";

export function legacyMessageContext(
  text: string,
  context: OrchestrationMessageContext,
): { readonly text: string; readonly context?: OrchestrationMessageContext } {
  const legacyText = serializeLegacyContextMessage({ text, records: context.records });
  const proof = context.expectedDirectionSha256;
  if (!proof) return { text: legacyText };
  return { text: legacyText, context: { version: 1, records: [], expectedDirectionSha256: proof } };
}
