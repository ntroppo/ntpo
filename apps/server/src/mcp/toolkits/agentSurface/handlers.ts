import {
  deprecatedReplacement,
  listedToolName,
  resolveAgentSurfaceEntry,
} from "@ntpo/contracts/agentSurface/resolve";
import type { AgentSurfaceResult } from "@ntpo/contracts/agentSurface/envelope";
import * as Effect from "effect/Effect";

import { makeHostConditions } from "../../hostConditions.ts";
import { McpInvocationContext } from "../../McpInvocationContext.ts";
import {
  responseCapForDriver,
  responseTruncation,
  SkipMcpResponseCap,
} from "../../mcpResponseCap.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as ToolAdmission from "../../ToolAdmission.ts";
import * as Profiles from "../../../ntpoclaw/PermissionProfiles.ts";
import * as Handoffs from "../../../handoffs/Handoffs.ts";
import { makeHandoffReader } from "../../operations/handoffReads.ts";
import { makeOperationTokens } from "../../operations/OperationTokens.ts";
import { ToolDispatch } from "../../ToolDispatch.ts";
import { dispatchEnvelope, envelopeError } from "./dispatchEnvelope.ts";
import { makeEvalRunner } from "./evalRunner.ts";
import { makeOperations } from "./operations.ts";
import { makeDescribe } from "./describe.ts";
import { makeHostDescribe } from "./hostDescribe.ts";
import { projectValue } from "./projection.ts";
import { readResult, grepResult } from "./results.ts";
import { AgentSurfaceToolkit } from "./tools.ts";

const NOT_CALLABLE: ReadonlySet<string> = new Set(["surface.call", "surface.eval"]);

export const layer = McpToolAccess.toLayer(
  AgentSurfaceToolkit,
  Effect.gen(function* () {
    const dispatch = yield* ToolDispatch;
    const readHandoff = makeHandoffReader(yield* Effect.serviceOption(Handoffs.Handoffs));
    const operations = makeOperations(dispatch, yield* makeOperationTokens, readHandoff);

    const permissions = yield* Profiles.PermissionProfiles;
    const hostConditions = yield* makeHostConditions;
    const describe = makeDescribe(dispatch, permissions, hostConditions);
    const describeOnHost = makeHostDescribe(dispatch, permissions);

    const call = Effect.fn("AgentSurface.call")(function* (input: {
      readonly path: string;
      readonly select?: ReadonlyArray<string> | undefined;
      readonly args?: Readonly<Record<string, unknown>> | undefined;
    }) {
      const entry = resolveAgentSurfaceEntry(input.path);
      if (entry === undefined)
        return envelopeError(
          "not_found",
          "unknown_path",
          `No NTPO path or tool is named ${input.path}. Search with ntpo_describe { query }.`,
        );
      const name = listedToolName(entry);
      if (NOT_CALLABLE.has(entry.path))
        return envelopeError(
          "invalid_request",
          "not_callable",
          `${name} cannot run inside ntpo_call. Call it directly.`,
        );
      if (dispatch.served(name) === undefined)
        return envelopeError("not_found", "not_served", `This NTPO server does not serve ${name}.`);
      const args = input.args ?? {};
      const host = entry.hostRoutable && typeof args.host === "string" ? args.host : undefined;
      // Work that runs on needs a handle; without one, starting it would strand the caller (D1).
      if (yield* operations.unready(entry))
        return {
          status: "error",
          error: {
            code: "unavailable",
            reason: "operation_unavailable",
            message: `NTPO could not prepare a handle for this work, so ${name} did not run. Try again.`,
            retryable: true,
          },
        } satisfies AgentSurfaceResult;
      const target = dispatchEnvelope(dispatch, name, args, entry.effect, host);
      const result = yield* input.select === undefined
        ? target
        : target.pipe(Effect.provideService(SkipMcpResponseCap, true));
      const finished = yield* operations.withOperation(entry, result);
      // The envelope names paths, so a deprecated name or path points at the current path.
      const answer =
        deprecatedReplacement(input.path) === undefined
          ? finished
          : { ...finished, meta: { ...finished.meta, deprecated: entry.path } };
      if (input.select === undefined) return answer;
      const projected =
        answer.status === "ok"
          ? { ...answer, value: projectValue(answer.value, input.select) }
          : answer;
      const scope = yield* McpInvocationContext;
      if (!scope.thread) return projected;
      const error = responseTruncation(
        projected,
        responseCapForDriver(scope.thread.providerDriver),
        scope,
      );
      return error === undefined
        ? projected
        : ({
            status: "error",
            error,
            ...(answer.meta ? { meta: answer.meta } : {}),
          } satisfies AgentSurfaceResult);
    });

    const evaluate = makeEvalRunner({
      invoke: (path, args) => call({ path, args }),
      dispatch,
      permissions,
      admission: yield* ToolAdmission.makeEvalAdmission(),
      readHandoff,
      hostConditions,
      withOperation: operations.withOperation,
    });

    return {
      // Another machine is reached with this machine's credentials, under the host-reading gate.
      ntpo_describe: McpToolAccess.readsOrReachesHost(
        (input) => input.host !== undefined,
        ({ host, ...input }) =>
          Effect.gen(function* () {
            if (host === undefined) return yield* describe(input);
            return yield* describeOnHost({ ...input, host });
          }),
      ),
      // Destructive so clients that prompt on destructive tools still prompt for the targets that are.
      ntpo_call: McpToolAccess.destructive(McpToolAccess.dispatches(call)),
      ntpo_eval: McpToolAccess.destructive(McpToolAccess.dispatches(evaluate.run)),
      ntpo_result_read: McpToolAccess.reads(readResult),
      ntpo_result_grep: McpToolAccess.reads(grepResult),
      ntpo_operation_read: McpToolAccess.reads(operations.read),
      ntpo_operation_wait: McpToolAccess.reads(operations.wait),
      ntpo_operation_cancel: McpToolAccess.destructive(McpToolAccess.dispatches(operations.cancel)),
    };
  }),
);
