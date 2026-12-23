import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";

export const RESEARCH_DIRECTION_HEADER = "NTPO_DIRECTION_V1";
export const RESEARCH_DIRECTION_INSTRUCTION =
  "This direction block revision replaces earlier direction blocks. Treat locked decisions as fixed unless the user withdraws them. If you propose a choice, add one fenced ntpo-decision JSON block.";

type CanonicalValue =
  | null
  | boolean
  | number
  | string
  | ReadonlyArray<CanonicalValue>
  | { readonly [key: string]: CanonicalValue };

export function canonicalJson(value: CanonicalValue): string {
  if (value === null || typeof value === "boolean" || typeof value === "string")
    return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new RangeError("canonical JSON needs finite numbers");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const record = value as { readonly [key: string]: CanonicalValue };
  const keys = Object.keys(record).sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key] ?? null)}`).join(",")}}`;
}

export interface DirectionDecisionInput {
  readonly id: string;
  readonly question: string;
  readonly label: string;
  readonly rationale: string;
  readonly rules: ReadonlyArray<CanonicalValue>;
}

export interface DirectionContextInput {
  readonly projectId: string;
  readonly revision: number;
  readonly goal: string;
  readonly constraints: ReadonlyArray<string>;
  readonly decisions: ReadonlyArray<DirectionDecisionInput>;
}

export interface DirectionPayload {
  readonly format: "ntpo-direction-v1";
  readonly text: string;
  readonly byteLength: number;
  readonly sha256: string;
}

const byId = (left: DirectionDecisionInput, right: DirectionDecisionInput) =>
  left.id < right.id ? -1 : left.id > right.id ? 1 : 0;

export function directionContextText(input: DirectionContextInput): string {
  const body = canonicalJson({
    format: "ntpo-direction-v1",
    revision: input.revision,
    project: { id: input.projectId },
    goal: input.goal.normalize("NFC"),
    constraints: input.constraints.map((constraint) => constraint.normalize("NFC")),
    decisions: [...input.decisions].sort(byId).map((decision) => ({
      id: decision.id,
      question: decision.question.normalize("NFC"),
      choice: decision.label.normalize("NFC"),
      rationale: decision.rationale.normalize("NFC"),
      rules: decision.rules,
    })),
    instruction: RESEARCH_DIRECTION_INSTRUCTION,
  });
  return `${RESEARCH_DIRECTION_HEADER}\n${body}\n`;
}

export function directionPayload(input: DirectionContextInput): DirectionPayload {
  const text = directionContextText(input);
  const bytes = new TextEncoder().encode(text);
  return {
    format: "ntpo-direction-v1",
    text,
    byteLength: bytes.byteLength,
    sha256: bytesToHex(sha256(bytes)),
  };
}

export function sha256Hex(text: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(text)));
}
