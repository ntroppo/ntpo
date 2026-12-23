import * as ScopedReadMcp from "../../ScopedReadMcp.ts";
import type { NtpoHostStatusInput } from "@ntpo/contracts";
import * as Effect from "effect/Effect";

import * as HostHealthMonitor from "../../../fleet/health/HostHealthMonitor.ts";
import * as PressureNudger from "../../../fleet/pressure/PressureNudger.ts";
import * as HostStatusMcpService from "../../HostStatusMcpService.ts";
import { compactHostStatusForBudget } from "../../hostStatusBudget.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { responseCapForDriver } from "../../mcpResponseCap.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { readCaller } from "../../threadAccess.ts";
import { HostStatusToolkit } from "./tools.ts";

/** Fan-out and a named host use this machine's SSH keys. local:true does not. */
const reachesAnotherHost = (input: NtpoHostStatusInput) => input.local !== true;

export const layer = McpToolAccess.toLayer(HostStatusToolkit, {
  ntpo_host_process_history: McpToolAccess.reads((input) =>
    Effect.flatMap(McpInvocationContext.McpInvocationContext, (scope) =>
      ScopedReadMcp.processHistory(scope, input),
    ),
  ),
  ntpo_host_resource_history: McpToolAccess.reads((input) =>
    Effect.flatMap(McpInvocationContext.McpInvocationContext, (scope) =>
      ScopedReadMcp.resourceHistory(scope, input),
    ),
  ),
  ntpo_host_status: McpToolAccess.readsOrReachesHost(reachesAnotherHost, (input) =>
    Effect.gen(function* () {
      yield* readCaller();
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const status = yield* HostStatusMcpService.HostStatusMcpService;
      const result = yield* status.read(scope, input);
      // Every read is also a health sample; conditions are additive for older clients.
      const health = yield* Effect.serviceOption(HostHealthMonitor.HostHealthMonitor);
      const annotated = health._tag === "Some" ? yield* health.value.annotate(result) : result;
      const budgetForCaller = (value: typeof annotated) =>
        scope.thread === undefined
          ? value
          : compactHostStatusForBudget(value, responseCapForDriver(scope.thread.providerDriver));
      // And a pressure reading, which later launch advice and notices use.
      const pressure = yield* Effect.serviceOption(PressureNudger.PressureNudger);
      if (pressure._tag === "None") return budgetForCaller(annotated);
      yield* pressure.value.observe(annotated);
      if (input.placement === undefined) return budgetForCaller(annotated);
      return budgetForCaller({
        ...annotated,
        placement: yield* pressure.value.rank(annotated.hosts, input.placement),
      });
    }),
  ),
});
