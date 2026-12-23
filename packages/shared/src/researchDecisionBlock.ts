import {
  RESEARCH_DECISION_BLOCK_MAX_BYTES,
  ResearchDecisionBlockBody,
  type ResearchDecisionBlockParse,
} from "@ntpo/contracts";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

const fence = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*ntpo-decision[ \t]*\r?$/gmu;
const decodeBody = Schema.decodeUnknownExit(ResearchDecisionBlockBody);

function closingFence(
  text: string,
  from: number,
  marker: string,
): { start: number; end: number } | null {
  const closing = new RegExp(
    `^[ \\t]{0,3}${marker[0] === "`" ? "`" : "~"}{${marker.length},}[ \\t]*\\r?$`,
    "gmu",
  );
  closing.lastIndex = from;
  const match = closing.exec(text);
  return match === null ? null : { start: match.index, end: match.index + match[0].length };
}

export function parseResearchDecisionBlock(text: string): ResearchDecisionBlockParse {
  const plain = (reason: Extract<ResearchDecisionBlockParse, { type: "plain_text" }>["reason"]) =>
    ({ type: "plain_text", text, reason }) as const;
  const openings = [...text.matchAll(fence)];
  if (openings.length === 0) return plain("no_block");
  if (openings.length > 1) return plain("multiple_blocks");
  const opening = openings[0];
  if (opening === undefined || opening[1] === undefined) return plain("no_block");
  const bodyStart = opening.index + opening[0].length + 1;
  const closing = closingFence(text, bodyStart, opening[1]);
  if (closing === null) return plain("invalid");
  const json = text.slice(bodyStart, closing.start);
  if (new TextEncoder().encode(json).byteLength > RESEARCH_DECISION_BLOCK_MAX_BYTES)
    return plain("too_large");
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return plain("invalid_json");
  }
  const decoded = decodeBody(parsed, { onExcessProperty: "error" });
  if (Exit.isFailure(decoded)) return plain("invalid");
  return {
    type: "decision",
    body: decoded.value,
    blockText: text.slice(opening.index, closing.end),
  };
}
