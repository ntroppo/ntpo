import * as Profiles from "../../../ntpoclaw/PermissionProfiles.ts";
import * as FleetSync from "../../../ntpoclaw/FleetSync.ts";
import { readCaller } from "../../threadAccess.ts";
import * as Effect from "effect/Effect";
import { OrchestratorMcpFailure } from "@ntpo/contracts";

import * as GoalService from "../../../fleet/goals/GoalService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { FleetToolkit } from "./tools.ts";

const withGoals = <A, E>(
  use: (
    goals: GoalService.GoalService["Service"],
    scope: McpInvocationContext.McpInvocationScope,
  ) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const goals = yield* GoalService.GoalService;
    const scope = yield* McpInvocationContext.McpInvocationContext;
    return yield* use(goals, scope);
  });

export const layer = McpToolAccess.toLayer(FleetToolkit, {
  ntpo_permission_profile_read: McpToolAccess.reads(() =>
    Effect.gen(function* () {
      const { scope, limits } = yield* readCaller();
      const profiles = yield* Profiles.PermissionProfiles;
      return yield* profiles.resolve(scope, limits.runtimeMode);
    }),
  ),
  ntpo_permission_profile_sync: McpToolAccess.writesWithCapability(({ policy }) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const deny = () =>
        new OrchestratorMcpFailure({
          code: "capability_denied",
          message:
            "Only a connected NTPO allowed to change this machine's settings syncs ntpoclaw policy.",
        });
      // Another machine's dispatch session, never an agent: it changes what every agent here may do.
      if (
        scope.thread !== undefined ||
        scope.client === undefined ||
        !scope.grantedScopes?.includes("settings:write") ||
        !scope.reauthorize
      )
        return yield* deny();
      yield* scope.reauthorize(["settings:write"]).pipe(Effect.mapError(deny));
      const sync = yield* Effect.serviceOption(FleetSync.NtpoclawFleetSync);
      if (sync._tag === "None")
        return yield* new OrchestratorMcpFailure({
          code: "orchestration_error",
          message: "ntpoclaw fleet sync is unavailable on this machine.",
        });
      return { policy: yield* sync.value.receive(policy) };
    }),
  ),
  // A goal acts as its owner, a ntpo thread or an outside client; GoalService keeps each owner's
  // goals to that owner, and `writes` holds a write to the caller's approved access.
  ntpo_goal_apply: McpToolAccess.writes((input) =>
    withGoals((goals, scope) => goals.apply(scope, input)),
  ),
  ntpo_goal_get: McpToolAccess.reads(({ id }) => withGoals((goals, scope) => goals.get(scope, id))),
  ntpo_goal_list: McpToolAccess.reads((input) =>
    withGoals((goals, scope) => goals.list(scope, input)),
  ),
  ntpo_goal_pause: McpToolAccess.writes(({ id }) =>
    withGoals((goals, scope) => goals.setPaused(scope, id, true)).pipe(
      Effect.map((goal) => ({ goal })),
    ),
  ),
  ntpo_goal_resume: McpToolAccess.writes(({ id }) =>
    withGoals((goals, scope) => goals.setPaused(scope, id, false)).pipe(
      Effect.map((goal) => ({ goal })),
    ),
  ),
  ntpo_goal_delete: McpToolAccess.destructive(
    McpToolAccess.writes((input) => withGoals((goals, scope) => goals.remove(scope, input))),
  ),
});
