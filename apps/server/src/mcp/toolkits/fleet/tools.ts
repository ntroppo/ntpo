import {
  NtpoNtpoclawSyncInput,
  NtpoNtpoclawSyncResult,
  PermissionProfileView,
} from "@ntpo/contracts";
import * as Profiles from "../../../ntpoclaw/PermissionProfiles.ts";
import { agentSurfaceRegistry } from "@ntpo/contracts/agentSurface";
import {
  NtpoGoalApplyInput,
  NtpoGoalApplyResult,
  NtpoGoalDeleteInput,
  NtpoGoalDeleteResult,
  NtpoGoalIdInput,
  NtpoGoalListInput,
  NtpoGoalListResult,
  NtpoGoalGetResult,
  NtpoGoalResult,
  OrchestratorMcpFailure,
} from "@ntpo/contracts";
import { Tool, Toolkit } from "effect/ai";

import * as GoalService from "../../../fleet/goals/GoalService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import { agentSurfaceAnnotations } from "../../agentSurface.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    GoalService.GoalService,
  ],
};

const PermissionProfileGetTool = Tool.make(agentSurfaceRegistry["permission_profile.read"].name, {
  ...shared,
  description: agentSurfaceRegistry["permission_profile.read"].description,
  parameters: Tool.EmptyParams,
  success: PermissionProfileView,
  dependencies: [...shared.dependencies, Profiles.PermissionProfiles],
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["permission_profile.read"]));

const NtpoclawSyncTool = Tool.make(agentSurfaceRegistry["permission_profile.sync"].name, {
  ...shared,
  description: agentSurfaceRegistry["permission_profile.sync"].description,
  parameters: NtpoNtpoclawSyncInput,
  success: NtpoNtpoclawSyncResult,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["permission_profile.sync"]));

const GoalApplyTool = Tool.make(agentSurfaceRegistry["goal.apply"].name, {
  ...shared,
  description: agentSurfaceRegistry["goal.apply"].description,
  parameters: NtpoGoalApplyInput,
  success: NtpoGoalApplyResult,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["goal.apply"]));

const GoalGetTool = Tool.make(agentSurfaceRegistry["goal.get"].name, {
  ...shared,
  description: agentSurfaceRegistry["goal.get"].description,
  parameters: NtpoGoalIdInput,
  success: NtpoGoalGetResult,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["goal.get"]));

const GoalListTool = Tool.make(agentSurfaceRegistry["goal.list"].name, {
  ...shared,
  description: agentSurfaceRegistry["goal.list"].description,
  parameters: NtpoGoalListInput,
  success: NtpoGoalListResult,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["goal.list"]));

const GoalDeleteTool = Tool.make(agentSurfaceRegistry["goal.delete"].name, {
  ...shared,
  description: agentSurfaceRegistry["goal.delete"].description,
  parameters: NtpoGoalDeleteInput,
  success: NtpoGoalDeleteResult,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["goal.delete"]));

const GoalPauseTool = Tool.make(agentSurfaceRegistry["goal.pause"].name, {
  ...shared,
  description: agentSurfaceRegistry["goal.pause"].description,
  parameters: NtpoGoalIdInput,
  success: NtpoGoalResult,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["goal.pause"]));

const GoalResumeTool = Tool.make(agentSurfaceRegistry["goal.resume"].name, {
  ...shared,
  description: agentSurfaceRegistry["goal.resume"].description,
  parameters: NtpoGoalIdInput,
  success: NtpoGoalResult,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["goal.resume"]));

export const FleetToolkit = Toolkit.make(
  PermissionProfileGetTool,
  NtpoclawSyncTool,
  GoalApplyTool,
  GoalGetTool,
  GoalListTool,
  GoalDeleteTool,
  GoalPauseTool,
  GoalResumeTool,
);
