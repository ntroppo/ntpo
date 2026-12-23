import {
  RESEARCH_MAX_CONSTRAINTS,
  type ResearchCompass,
  type ResearchDirectionPreview,
  type ResearchLockedDecision,
} from "@ntpo/contracts";

export const GOAL_MAX_LENGTH = 2000;
export const CONSTRAINT_MAX_LENGTH = 500;

export type ConstraintsParse =
  | { readonly ok: true; readonly constraints: ReadonlyArray<string> }
  | { readonly ok: false; readonly problem: "too_many" | "too_long" };

export function parseConstraints(text: string): ConstraintsParse {
  const constraints = text
    .split(/\r\n|\r|\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (constraints.length > RESEARCH_MAX_CONSTRAINTS) return { ok: false, problem: "too_many" };
  if (constraints.some((line) => line.length > CONSTRAINT_MAX_LENGTH)) {
    return { ok: false, problem: "too_long" };
  }
  return { ok: true, constraints };
}

export function constraintsText(compass: Pick<ResearchCompass, "constraints">): string {
  return compass.constraints.join("\n");
}

export function activeDecisions(
  decisions: ReadonlyArray<ResearchLockedDecision>,
): ReadonlyArray<ResearchLockedDecision> {
  return decisions.filter((decision) => decision.status === "locked");
}

export function pinnedDecisions(
  decisions: ReadonlyArray<ResearchLockedDecision>,
  room: number,
): { readonly shown: ReadonlyArray<ResearchLockedDecision>; readonly hidden: number } {
  const active = activeDecisions(decisions);
  if (active.length <= room) return { shown: active, hidden: 0 };
  const shown = active.slice(active.length - Math.max(room - 1, 1));
  return { shown, hidden: active.length - shown.length };
}

export function previewMatchesCompass(
  preview: Pick<ResearchDirectionPreview, "compassRevision"> | null,
  compass: Pick<ResearchCompass, "revision"> | null,
): boolean {
  return preview !== null && compass !== null && preview.compassRevision === compass.revision;
}

export function canEnableDirection(input: {
  readonly compass: Pick<ResearchCompass, "revision" | "directionContextEnabled"> | null;
  readonly preview: Pick<ResearchDirectionPreview, "compassRevision"> | null;
  readonly previewSeen: boolean;
}): boolean {
  if (input.compass === null) return false;
  if (input.compass.directionContextEnabled) return true;
  return input.previewSeen && previewMatchesCompass(input.preview, input.compass);
}
