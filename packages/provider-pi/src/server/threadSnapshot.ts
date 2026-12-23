import type { OrchestrationV2ProviderThread } from "@ntpo/contracts";
import type * as ProviderAdapter from "@ntpo/provider-core/server/ProviderAdapter";

export function piThreadSnapshot(
  providerThread: OrchestrationV2ProviderThread,
): ProviderAdapter.ProviderAdapterV2ThreadSnapshot {
  return { providerThread, messages: [], runtimeRequests: [] };
}
