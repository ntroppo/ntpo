import type { OrchestrationV2AppThread } from "@ntpo/contracts";

export const parentClosed = (
  parent:
    | Pick<OrchestrationV2AppThread, "settledOverride" | "archivedAt" | "deletedAt">
    | undefined,
) =>
  parent !== undefined &&
  (parent.settledOverride === "settled" || parent.archivedAt !== null || parent.deletedAt !== null);
