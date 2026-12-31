import { OrchestratorMcpFailure, type NodeId, type OrchestrationV2Subagent } from "@ntpo/contracts";
import * as Effect from "effect/Effect";

/** The named earlier tasks as fields for a command, or a refusal naming the ones this thread lacks. */
export const resolveTaskBuildsOn = Effect.fn("OrchestratorMcpService.resolveTaskBuildsOn")(
  function* (
    requested: ReadonlyArray<NodeId> | undefined,
    load: (
      ids: ReadonlyArray<NodeId>,
    ) => Effect.Effect<ReadonlyArray<OrchestrationV2Subagent>, OrchestratorMcpFailure>,
  ) {
    const buildsOn = [...new Set(requested)];
    if (buildsOn.length === 0) return {};
    const known = new Set((yield* load(buildsOn)).map((task) => task.id));
    const unknown = buildsOn.filter((id) => !known.has(id));
    if (unknown.length > 0)
      return yield* new OrchestratorMcpFailure({
        code: "invalid_request",
        message: `buildsOn takes taskIds this thread delegated. Not found here: ${unknown.join(", ")}.`,
      });
    return { buildsOn };
  },
);
