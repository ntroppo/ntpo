import type { OrchestrationMessageContext } from "@ntpo/contracts";

import { withDirectionProof } from "./directionConsent";

export async function directedFollowUpContext(
  context: OrchestrationMessageContext | undefined,
  proof: Promise<string | null | false>,
): Promise<OrchestrationMessageContext | undefined | false> {
  const sha256 = await proof;
  if (sha256 === false) return false;
  return sha256 === null ? context : withDirectionProof(context, sha256);
}
