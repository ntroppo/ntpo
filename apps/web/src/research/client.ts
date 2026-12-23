import type { EnvironmentRpcInput, EnvironmentRpcSuccess } from "@ntpo/client-runtime/rpc";
import type { RESEARCH_WS_METHODS, ResearchErrorReason } from "@ntpo/contracts";

type ResearchTags = typeof RESEARCH_WS_METHODS;

export type ResearchMethod = keyof ResearchTags;
export type ResearchInput<M extends ResearchMethod> = EnvironmentRpcInput<ResearchTags[M]>;
export type ResearchOutput<M extends ResearchMethod> = EnvironmentRpcSuccess<ResearchTags[M]>;

export type ResearchFailure =
  | { readonly kind: "research"; readonly reason: ResearchErrorReason; readonly message: string }
  | { readonly kind: "authorization"; readonly message: string; readonly scope: string | null }
  | { readonly kind: "unavailable"; readonly message: string }
  | { readonly kind: "interrupted" };

export type ResearchResult<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly failure: ResearchFailure };

export type ResearchClient = {
  readonly [M in ResearchMethod]: (
    input: ResearchInput<M>,
  ) => Promise<ResearchResult<ResearchOutput<M>>>;
};

export type ResearchPermissions = Readonly<Record<ResearchMethod, boolean>>;

const RESEARCH_REASONS: ReadonlySet<string> = new Set<ResearchErrorReason>([
  "not_found",
  "invalid",
  "too_large",
  "revision_conflict",
  "state_conflict",
  "confirmation_required",
  "worker_failed",
  "storage",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

function* causeChain(error: unknown): Generator<Record<string, unknown>> {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (isRecord(current) && !seen.has(current) && seen.size < 16) {
    seen.add(current);
    yield current;
    current = current["cause"];
  }
}

export function findResearchReason(error: unknown): ResearchErrorReason | null {
  for (const link of causeChain(error)) {
    const reason = link["reason"];
    if (link["_tag"] === "ResearchError" && typeof reason === "string") {
      if (RESEARCH_REASONS.has(reason)) return reason as ResearchErrorReason;
    }
  }
  return null;
}

export function classifyResearchFailure(error: unknown): ResearchFailure {
  for (const link of causeChain(error)) {
    if (link["_tag"] === "EnvironmentAuthorizationError") {
      const scope = link["requiredScope"];
      return {
        kind: "authorization",
        message: textOf(link["message"]),
        scope: typeof scope === "string" ? scope : null,
      };
    }
    const reason = link["reason"];
    if (link["_tag"] === "ResearchError" && typeof reason === "string") {
      if (RESEARCH_REASONS.has(reason)) {
        return {
          kind: "research",
          reason: reason as ResearchErrorReason,
          message: textOf(link["message"]),
        };
      }
    }
  }
  if (error instanceof Error) return { kind: "unavailable", message: error.message };
  return { kind: "unavailable", message: isRecord(error) ? textOf(error["message"]) : "" };
}

export const isResearchReason = (
  failure: ResearchFailure | null,
  reason: ResearchErrorReason,
): boolean => failure?.kind === "research" && failure.reason === reason;
