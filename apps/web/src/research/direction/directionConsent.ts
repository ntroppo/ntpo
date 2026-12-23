import type {
  OrchestrationMessageContext,
  ProjectId,
  ResearchDirectionPreview,
} from "@ntpo/contracts";

import { findResearchReason, type ResearchClient, type ResearchFailure } from "../client";

export type DirectionConsentMode = "confirm" | "stale";

export type DirectionConfirm = (
  preview: ResearchDirectionPreview,
  mode: DirectionConsentMode,
) => Promise<boolean>;

type ContextDraft = Partial<OrchestrationMessageContext> | null | undefined;

export function withDirectionProof(
  context: ContextDraft,
  sha256: string | null,
): OrchestrationMessageContext {
  const base: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context ?? {})) {
    if (key !== "expectedDirectionSha256" && value !== undefined) base[key] = value;
  }
  return {
    ...(base as Partial<OrchestrationMessageContext>),
    version: 1,
    records: context?.records ?? [],
    ...(sha256 === null ? {} : { expectedDirectionSha256: sha256 }),
  };
}

export type DispatchResult<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly error: unknown };

export type DirectionSendOutcome<A> =
  | { readonly status: "sent"; readonly value: A; readonly directionSha256: string | null }
  | { readonly status: "cancelled" }
  | { readonly status: "preview_failed"; readonly failure: ResearchFailure }
  | { readonly status: "dispatch_failed"; readonly error: unknown };

export const DIRECTION_SEND_MAX_ATTEMPTS = 3;

export async function sendWithDirection<A>(input: {
  readonly calls: Pick<ResearchClient, "directionContextPreview">;
  readonly projectId: ProjectId;
  readonly context: ContextDraft;
  readonly confirm: DirectionConfirm;
  readonly dispatch: (context: OrchestrationMessageContext) => Promise<DispatchResult<A>>;
}): Promise<DirectionSendOutcome<A>> {
  let mode: DirectionConsentMode = "confirm";
  let lastError: unknown = null;
  for (let attempt = 0; attempt < DIRECTION_SEND_MAX_ATTEMPTS; attempt++) {
    const preview = await input.calls.directionContextPreview({ projectId: input.projectId });
    if (!preview.ok) return { status: "preview_failed", failure: preview.failure };
    let sha256: string | null = null;
    if (preview.value.enabled) {
      const accepted = await input.confirm(preview.value, mode);
      if (!accepted) return { status: "cancelled" };
      sha256 = preview.value.payload.sha256;
    }
    const sent = await input.dispatch(withDirectionProof(input.context, sha256));
    if (sent.ok) return { status: "sent", value: sent.value, directionSha256: sha256 };
    lastError = sent.error;
    const reason = findResearchReason(sent.error);
    if (reason === "revision_conflict") mode = "stale";
    else if (reason === "confirmation_required") mode = "confirm";
    else return { status: "dispatch_failed", error: sent.error };
  }
  return { status: "dispatch_failed", error: lastError };
}
