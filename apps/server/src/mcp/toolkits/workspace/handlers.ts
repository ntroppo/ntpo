import * as Effect from "effect/Effect";
import * as Service from "../../AgentWorkspaceMcpService.ts";
import { McpInvocationContext } from "../../McpInvocationContext.ts";
import * as Access from "../../McpToolAccess.ts";
import { WorkspaceToolkit } from "./tools.ts";

export const layer = Access.toLayer(WorkspaceToolkit, {
  ntpo_workspace_write: Access.destructive(
    Access.writesWithCapability(
      (input) =>
        Effect.gen(function* () {
          return yield* (yield* Service.AgentWorkspaceMcpService).write(
            yield* McpInvocationContext,
            input,
          );
        }),
      { admission: "handler" },
    ),
  ),
  ntpo_workspace_list: Access.reads((input) =>
    Effect.gen(function* () {
      return yield* (yield* Service.AgentWorkspaceMcpService).list(
        yield* McpInvocationContext,
        input,
      );
    }),
  ),
  ntpo_workspace_read: Access.reads((input) =>
    Effect.gen(function* () {
      return yield* (yield* Service.AgentWorkspaceMcpService).read(
        yield* McpInvocationContext,
        input,
      );
    }),
  ),
  ntpo_workspace_search: Access.reads((input) =>
    Effect.gen(function* () {
      return yield* (yield* Service.AgentWorkspaceMcpService).search(
        yield* McpInvocationContext,
        input,
      );
    }),
  ),
});
