import type { AgentSurfaceError } from "@ntpo/contracts/agentSurface/envelope";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { McpSchema } from "effect/ai";

import { McpInvocationContext, type McpInvocationScope } from "./McpInvocationContext.ts";
import { responseHandles } from "./mcpResponseHandleStore.ts";

export const MCP_RESPONSE_MAX_BYTES = 32_768;
/** Antigravity's Gemini turns carry every tool result, so its sessions get a tighter cap. */
export const MCP_COMPACT_RESPONSE_MAX_BYTES = 8_192;

/** Intermediate results stay server-side until eval or select has narrowed them. */
export const SkipMcpResponseCap = Context.Reference<boolean>("ntpo/mcp/SkipMcpResponseCap", {
  defaultValue: () => false,
});
const INTERMEDIATE_MAX_BYTES = 1_048_576;

/** Bytes of a cut result's preview once JSON-escaped, so ntpo_call can wrap the envelope too. */
const PREVIEW_MAX_BYTES = 4_096;

/** Left out of a cut result: they point past the rows the cut dropped. */
const FORWARD_PAGING_KEYS: ReadonlySet<string> = new Set([
  "nextCursor",
  "nextOffset",
  "nextPosition",
  "nextTextOffset",
]);

type ToolResult = McpSchema.CallToolResult | McpSchema.InputRequired;
type ContentBlock = McpSchema.CallToolResult["content"][number];
type TextBlock = Extract<ContentBlock, { readonly type: "text" }>;

const isText = (block: ContentBlock): block is TextBlock => block.type === "text";
const bytesOf = (text: string) => Buffer.byteLength(text, "utf8");

/** The longest prefix of text that fits in maxBytes of UTF-8, never splitting a character. */
const utf8Prefix = (text: string, maxBytes: number) => {
  let bytes = 0;
  let end = 0;
  for (const character of text) {
    bytes += bytesOf(character);
    if (bytes > maxBytes) break;
    end += character.length;
  }
  return text.slice(0, end);
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const summarize = (value: unknown, payload: string) => {
  const sizeBytes = bytesOf(payload);
  if (Array.isArray(value)) return { type: "array", count: value.length, sizeBytes };
  if (typeof value === "object" && value !== null) {
    const keys = Object.keys(value);
    return {
      type: "object",
      count: keys.length,
      keys: keys
        .slice(0, 12)
        .filter((key) => !FORWARD_PAGING_KEYS.has(key) && bytesOf(JSON.stringify(key)) <= 64),
      sizeBytes,
    };
  }
  let lines = 1;
  for (let i = payload.indexOf("\n"); i !== -1; i = payload.indexOf("\n", i + 1)) lines++;
  return { type: "text", lines, sizeBytes };
};

const truncationEnvelope = (
  sizeBytes: number,
  maxBytes: number,
  payload: string,
  value: unknown,
  scope?: McpInvocationScope,
) => {
  const resultHandle = scope && responseHandles.put(scope, payload);
  const base = {
    truncated: true,
    sizeBytes,
    maxBytes,
    ...(resultHandle ? { resultHandle, summary: summarize(value, payload) } : {}),
    hint: resultHandle
      ? `The call completed. Use ntpo_call {"path":"result.read","args":{"handle":"${resultHandle}"}} or result.grep with handle and pattern within 10 minutes.`
      : `The call completed, but its ${sizeBytes}-byte response is over the ${maxBytes}-byte limit, so only a preview is shown. Repeat it with a smaller limit or a narrower filter.`,
  };
  const source =
    typeof value === "object" && value !== null
      ? JSON.stringify(value, (key, field) => (FORWARD_PAGING_KEYS.has(key) ? undefined : field))
      : payload;
  let preview = utf8Prefix(source, PREVIEW_MAX_BYTES);
  // MCP sends both representations. The outer JSON escapes the text representation again.
  for (;;) {
    const envelope = { ...base, preview };
    const text = JSON.stringify(envelope);
    const wire = { isError: true, content: [{ type: "text", text }], structuredContent: envelope };
    const over = Math.max(
      bytesOf(JSON.stringify(preview)) - 2 - PREVIEW_MAX_BYTES,
      bytesOf(JSON.stringify(wire)) - maxBytes + 1,
    );
    if (!preview || over <= 0) return envelope;
    const length = bytesOf(preview);
    preview = utf8Prefix(preview, Math.max(length - over, Math.floor(length / 2)));
  }
};

/** Dispatchers return typed envelopes, even when the final JSON exceeds the caller's budget. */
export const responseTruncation = (
  result: unknown,
  maxBytes: number,
  scope?: McpInvocationScope,
) => {
  const encoded = JSON.stringify(result);
  const sizeBytes = bytesOf(encoded);
  if (sizeBytes <= maxBytes) return undefined;
  const details = truncationEnvelope(
    sizeBytes,
    maxBytes,
    typeof result === "string" ? result : encoded,
    result,
    scope,
  );
  return {
    code: "resource_exhausted",
    reason: "response_truncated",
    message: `The ${sizeBytes}-byte response exceeds the ${maxBytes}-byte limit. Check for completed writes before retrying. ${details.hint}`,
    retryable: false,
    details,
  } satisfies AgentSurfaceError;
};

/**
 * The result itself when its text fits in maxBytes, otherwise a truncation envelope that does.
 * The envelope is an error result: a client validating structured results against the tool's
 * output schema skips error results, and the hint says the call itself completed.
 */
export const capToolResult = (
  result: McpSchema.CallToolResult,
  maxBytes: number,
  scope?: McpInvocationScope,
): McpSchema.CallToolResult => {
  const text = result.content
    .filter(isText)
    .map((block) => block.text)
    .join("\n");
  const structured =
    result.structuredContent === undefined ? undefined : JSON.stringify(result.structuredContent);
  // Clients show one form or the other, usually the same JSON twice; judge the larger.
  const textSize = bytesOf(text);
  const structuredSize = structured === undefined ? 0 : bytesOf(structured);
  const sizeBytes = Math.max(textSize, structuredSize);
  if (sizeBytes <= maxBytes) return result;
  const envelope =
    structured !== undefined && structuredSize >= textSize
      ? truncationEnvelope(sizeBytes, maxBytes, structured, result.structuredContent, scope)
      : truncationEnvelope(sizeBytes, maxBytes, text, parseJson(text), scope);
  return new McpSchema.CallToolResult({
    ...(result._meta === undefined ? {} : { _meta: result._meta }),
    isError: true,
    content: [
      { type: "text", text: JSON.stringify(envelope) },
      ...result.content.filter((block) => !isText(block)),
    ],
    structuredContent: envelope,
  });
};

/** The byte cap for a provider driver: tighter for Antigravity. */
export const responseCapForDriver = (providerDriver: string | undefined): number =>
  providerDriver === "antigravity" ? MCP_COMPACT_RESPONSE_MAX_BYTES : MCP_RESPONSE_MAX_BYTES;

/**
 * The byte cap for an agent thread session: tighter for Antigravity.
 * Non-thread callers (such as server-to-server remote host RPCs) decode typed results directly
 * and rely on the calling server's thread boundary to cap what reaches an agent.
 */
const responseCapFor = (
  scope: Option.Option<McpInvocationContext["Service"]>,
): number | undefined =>
  Option.isSome(scope) && scope.value.thread !== undefined
    ? responseCapForDriver(scope.value.thread.providerDriver)
    : undefined;

/**
 * Read-only tools that enforce their own caller-aware byte budget, pagination cursors, and
 * child-result acknowledgement semantics. Wrapping them post-hoc could truncate a response after
 * delivery was already acknowledged or drop nested per-item cursors.
 */
const SELF_BUDGETED_READ_TOOLS = new Set(["ntpo_thread_read", "ntpo_host_status"]);

/** A read-only registration whose call results are capped for agent threads by responseCapFor. */
export const cappedResponseRegistration = <
  P,
  E,
  R,
  Registration extends {
    readonly tool: McpSchema.Tool;
    readonly handle: (payload: P) => Effect.Effect<ToolResult, E, R>;
  },
>(
  registration: Registration,
): Registration =>
  registration.tool.annotations?.readOnlyHint !== true ||
  SELF_BUDGETED_READ_TOOLS.has(registration.tool.name)
    ? registration
    : {
        ...registration,
        // The tool's own span already covers the call, so this wrapper adds none.
        handle: Effect.fnUntraced(function* (payload: P) {
          const result = yield* registration.handle(payload);
          if (result instanceof McpSchema.InputRequired) return result;
          const scope = yield* Effect.serviceOption(McpInvocationContext);
          const cap = (yield* SkipMcpResponseCap) ? INTERMEDIATE_MAX_BYTES : responseCapFor(scope);
          return cap === undefined
            ? result
            : capToolResult(result, cap, Option.getOrUndefined(scope));
        }),
      };
