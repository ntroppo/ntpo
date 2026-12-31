import {
  type OrchestrationGetFullThreadDiffInput,
  type OrchestrationGetTurnDiffInput,
  OrchestratorMcpFailure,
  type OrchestrationGetTurnDiffResult as ThreadTurnDiff,
} from "@ntpo/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as CheckpointDiffQuery from "../checkpointing/CheckpointDiffQuery.ts";
import type { McpInvocationScope } from "./McpInvocationContext.ts";
import * as OrchestratorMcpService from "./OrchestratorMcpService.ts";
import { SkipMcpResponseCap } from "./mcpResponseCap.ts";
import {
  type FileStat,
  selectDiff,
  summarizeDiff,
  textWindow,
} from "./toolkits/pullRequests/diffSlice.ts";
import { bytesOf, effectiveReadBudget } from "./toolkits/pullRequests/readBudget.ts";

interface DiffOptions {
  readonly summaryOnly?: boolean;
  readonly path?: string;
  readonly offset?: number;
  readonly maxBytes?: number;
}

/** A checkpoint diff as agents get it: cut at the read budget, saying when. */
export type ThreadDiffRead = ThreadTurnDiff & {
  readonly truncated: boolean;
  readonly totalBytes?: number;
  readonly nextOffset?: number;
  readonly files?: ReadonlyArray<FileStat>;
};

export class ThreadDiffMcpService extends Context.Service<
  ThreadDiffMcpService,
  {
    readonly turnDiff: (
      scope: McpInvocationScope,
      input: OrchestrationGetTurnDiffInput & DiffOptions,
    ) => Effect.Effect<ThreadDiffRead, OrchestratorMcpFailure>;
    readonly fullDiff: (
      scope: McpInvocationScope,
      input: OrchestrationGetFullThreadDiffInput & DiffOptions,
    ) => Effect.Effect<ThreadDiffRead, OrchestratorMcpFailure>;
  }
>()("ntpo/mcp/ThreadDiffMcpService") {}

const make = Effect.gen(function* () {
  const orchestrator = yield* OrchestratorMcpService.OrchestratorMcpService;
  const diffs = yield* CheckpointDiffQuery.CheckpointDiffQuery;
  const unavailable = (error: { readonly message: string }) =>
    new OrchestratorMcpFailure({
      code: "orchestration_error",
      message: `Unable to read the thread's diff: ${error.message}`,
    });
  const clipped = Effect.fn("ThreadDiffMcpService.slice")(function* (
    scope: McpInvocationScope,
    { path, summaryOnly, offset = 0, maxBytes }: DiffOptions,
    result: ThreadTurnDiff,
  ) {
    const budget = effectiveReadBudget(scope.thread?.providerDriver, yield* SkipMcpResponseCap);
    const diff = selectDiff(result.diff, path);
    const window = textWindow(diff, offset);
    const shell = { ...result, diff: "", totalBytes: window.totalBytes };
    const available =
      budget -
      bytesOf({
        ...shell,
        truncated: false,
        nextOffset: shell.totalBytes,
        ...(summaryOnly ? { files: [] } : {}),
      });
    const limit = Math.min(maxBytes ?? available, available);
    const tooSmall = () =>
      new OrchestratorMcpFailure({
        code: "invalid_request",
        message:
          "Cannot fit a complete character or file summary. Increase maxBytes or narrow the path.",
      });
    if (limit < 0) return yield* tooSmall();
    if (summaryOnly) {
      const page = summarizeDiff(diff, offset, limit);
      if (page.truncated && page.files.length === 0) return yield* tooSmall();
      return { ...shell, ...page };
    }
    const page = window.read(limit, available);
    if (page.truncated && !page.bytes) return yield* tooSmall();
    return {
      ...shell,
      diff: page.text,
      truncated: page.truncated,
      ...(page.truncated ? { nextOffset: page.end } : {}),
    };
  });
  // Visibility is checked first, so an empty range never answers for a thread the caller cannot read.
  return ThreadDiffMcpService.of({
    turnDiff: Effect.fn("ThreadDiffMcpService.turnDiff")(function* (scope, input) {
      yield* orchestrator.assertReadableThread(scope, input.threadId);
      if (input.fromTurnCount > input.toTurnCount)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "fromTurnCount must be at most toTurnCount.",
        });
      return yield* clipped(
        scope,
        input,
        yield* diffs.getTurnDiff(input).pipe(Effect.mapError(unavailable)),
      );
    }),
    fullDiff: Effect.fn("ThreadDiffMcpService.fullDiff")(function* (scope, input) {
      yield* orchestrator.assertReadableThread(scope, input.threadId);
      return yield* clipped(
        scope,
        input,
        yield* diffs.getFullThreadDiff(input).pipe(Effect.mapError(unavailable)),
      );
    }),
  });
});

export const layer: Layer.Layer<
  ThreadDiffMcpService,
  never,
  OrchestratorMcpService.OrchestratorMcpService | CheckpointDiffQuery.CheckpointDiffQuery
> = Layer.effect(ThreadDiffMcpService, make);
