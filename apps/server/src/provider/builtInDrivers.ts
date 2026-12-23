import { AntigravityDriver, type AntigravityDriverEnv } from "./Drivers/AntigravityDriver.ts";
import { ClaudeDriver, type ClaudeDriverEnv } from "./Drivers/ClaudeDriver.ts";
import { ClaudeCloudDriver, type ClaudeCloudDriverEnv } from "./Drivers/ClaudeCloudDriver.ts";
import { CodexDriver, type CodexDriverEnv } from "./Drivers/CodexDriver.ts";
import {
  CursorDriver,
  type CursorDriverEnv,
  CursorCloudDriver,
  type CursorCloudDriverEnv,
} from "@ntpo/provider-cursor/server";
import { GrokDriver, type GrokDriverEnv } from "@ntpo/provider-grok/server";
import { OpenCodeDriver, type OpenCodeDriverEnv } from "@ntpo/provider-opencode/server";
import { PiDriver, type PiDriverEnv } from "@ntpo/provider-pi/server";
import type { AnyProviderDriver, ProviderUsageReaderEnv } from "@ntpo/provider-core/server/driver";

export type BuiltInDriversEnv =
  | AntigravityDriverEnv
  | ClaudeDriverEnv
  | ClaudeCloudDriverEnv
  | CodexDriverEnv
  | CursorDriverEnv
  | CursorCloudDriverEnv
  | GrokDriverEnv
  | OpenCodeDriverEnv
  | PiDriverEnv;

export const BUILT_IN_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [
  CodexDriver,
  ClaudeDriver,
  ClaudeCloudDriver,
  CursorDriver,
  CursorCloudDriver,
  GrokDriver,
  OpenCodeDriver,
  AntigravityDriver,
  PiDriver,
];

export type BuiltInUsageReadersEnv =
  | ProviderUsageReaderEnv<typeof ClaudeDriver>
  | ProviderUsageReaderEnv<typeof CodexDriver>
  | ProviderUsageReaderEnv<typeof GrokDriver>
  | ProviderUsageReaderEnv<typeof OpenCodeDriver>
  | ProviderUsageReaderEnv<typeof AntigravityDriver>
  | ProviderUsageReaderEnv<typeof CursorDriver>
  | ProviderUsageReaderEnv<typeof PiDriver>;

/** Order matters: aggregation keeps the first duplicate record. */
export const BUILT_IN_USAGE_DRIVERS: ReadonlyArray<
  AnyProviderDriver<BuiltInDriversEnv, BuiltInUsageReadersEnv>
> = [
  ClaudeDriver,
  CodexDriver,
  GrokDriver,
  PiDriver,
  OpenCodeDriver,
  AntigravityDriver,
  CursorDriver,
];
