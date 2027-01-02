import { agentSurfaceRegistry } from "@ntpo/contracts/agentSurface";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Tool } from "effect/ai";

import { agentSurfaceAnnotations } from "../../agentSurface.ts";
import { McpInvocationContext } from "../../McpInvocationContext.ts";
import { responseCapForDriver } from "../../mcpResponseCap.ts";
import { responseHandles } from "../../mcpResponseHandleStore.ts";

class ResultError extends Schema.TaggedError<ResultError>()("ResultError", {
  reason: Schema.Literals(["not_found", "invalid_request"]),
  message: Schema.String,
}) {}

const common = {
  handle: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)).annotate({
    description: "The resultHandle from a truncated response.",
  }),
  maxBytes: Schema.optional(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(4)).annotate({
      description: "Maximum text bytes, at least 4. The caller's response limit also applies.",
    }),
  ),
};
const ReadInput = Schema.Struct({
  ...common,
  path: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)).annotate({
      description: "Dot-separated JSON keys and array indexes, such as rows.0.title.",
    }),
  ),
  offset: Schema.optional(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({
      description: "UTF-8 byte position in the selected value. Defaults to 0.",
    }),
  ),
});
const GrepInput = Schema.Struct({
  ...common,
  pattern: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)).annotate({
    description: "Case-sensitive literal text to find.",
  }),
  maxMatches: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })).annotate({
      description: "Return at most this many matches, 1 to 100. Defaults to 20.",
    }),
  ),
});

const read = agentSurfaceRegistry["result.read"];
const grep = agentSurfaceRegistry["result.grep"];
export const ResultReadTool = Tool.make(read.name, {
  description: read.description,
  parameters: ReadInput,
  success: Schema.Struct({
    text: Schema.String,
    sizeBytes: Schema.Int,
    nextOffset: Schema.optionalKey(Schema.Int),
  }),
  failure: ResultError,
  dependencies: [McpInvocationContext],
}).annotateMerge(agentSurfaceAnnotations(read));

export const ResultGrepTool = Tool.make(grep.name, {
  description: grep.description,
  parameters: GrepInput,
  success: Schema.Struct({
    matches: Schema.Array(Schema.Struct({ offset: Schema.Int, text: Schema.String })),
    truncated: Schema.Boolean,
  }),
  failure: ResultError,
  dependencies: [McpInvocationContext],
}).annotateMerge(agentSurfaceAnnotations(grep));

const resolve = Effect.fn("Result.resolve")(function* (handle: string) {
  const scope = yield* McpInvocationContext;
  const bytes = responseHandles.get(scope, handle);
  if (bytes === undefined)
    return yield* new ResultError({
      reason: "not_found",
      message:
        "Result unavailable in this session. It may have expired, been evicted or belong to another thread or session.",
    });
  return { bytes, cap: responseCapForDriver(scope.thread?.providerDriver) };
});

const select = (payload: Buffer, path: string) => {
  let value: unknown;
  try {
    value = JSON.parse(payload.toString());
  } catch {
    return undefined;
  }
  for (const key of path.split(".")) {
    if (typeof value !== "object" || value === null || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return Buffer.from(typeof value === "string" ? value : JSON.stringify(value));
};

const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const continuation = (bytes: Buffer, at: number) => ((bytes[at] ?? 0) & 0xc0) === 0x80;
const excerpt = (bytes: Buffer, offset: number, length: number) => {
  let end = Math.min(bytes.length, offset + length);
  while (continuation(bytes, end)) end--;
  return bytes.toString("utf8", offset, end);
};

export const readResult = Effect.fn("Result.read")(function* ({
  handle,
  path,
  offset = 0,
  maxBytes,
}: typeof ReadInput.Type) {
  const { bytes, cap } = yield* resolve(handle);
  const data = path === undefined ? bytes : select(bytes, path);
  if (!data)
    return yield* new ResultError({
      reason: "invalid_request",
      message:
        "Path not found. Use a dot path in a JSON result or omit path for the original text.",
    });
  if (offset > data.length || continuation(data, offset))
    return yield* new ResultError({
      reason: "invalid_request",
      message:
        "Offset must be a UTF-8 boundary within this result. Use nextOffset from the previous page.",
    });
  // Allow for JSON escaping plus the outer ntpo_call envelope.
  let length = Math.min(maxBytes ?? cap, cap - 128);
  let text = excerpt(data, offset, length);
  while (jsonBytes(text) > cap - 128) {
    length = Math.floor(length / 2);
    text = excerpt(data, offset, length);
  }
  const nextOffset = offset + Buffer.byteLength(text);
  return { text, sizeBytes: data.length, ...(nextOffset < data.length ? { nextOffset } : {}) };
});

export const grepResult = Effect.fn("Result.grep")(function* ({
  handle,
  pattern,
  maxMatches = 20,
  maxBytes,
}: typeof GrepInput.Type) {
  const { bytes, cap } = yield* resolve(handle);
  const needle = Buffer.from(pattern);
  let remaining = maxBytes ?? cap;
  let budget = cap - 128;
  const matches: Array<{ offset: number; text: string }> = [];
  for (
    let offset = bytes.indexOf(needle);
    offset !== -1;
    offset = bytes.indexOf(needle, offset + needle.length)
  ) {
    if (matches.length === maxMatches || remaining < needle.length)
      return { matches, truncated: true };
    const text = excerpt(bytes, offset, Math.min(remaining, needle.length + 128));
    const match = { offset, text };
    budget -= jsonBytes(match) + 1;
    if (budget < 0) return { matches, truncated: true };
    matches.push(match);
    remaining -= Buffer.byteLength(text);
  }
  return { matches, truncated: false };
});
