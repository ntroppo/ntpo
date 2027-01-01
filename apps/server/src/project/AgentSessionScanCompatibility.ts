import type {
  AgentSessionImportSource,
  AgentSessionScanError,
  AgentSessionScanInput,
  AgentSessionScanResult,
  AgentSessionSource,
} from "@ntpo/contracts";
import type * as Effect from "effect/Effect";
import type * as Stream from "effect/Stream";

import type { PaneAgent } from "./AgentSessionPane.ts";

export type ScanAgentSessions = (
  input: AgentSessionScanInput,
) => Effect.Effect<AgentSessionScanResult, AgentSessionScanError>;

export function filterCandidates<A extends { readonly source: AgentSessionSource }>(
  input: AgentSessionScanInput,
  candidates: ReadonlyArray<A>,
): ReadonlyArray<A> {
  return input.includePi === true ? candidates : candidates.filter(({ source }) => source !== "pi");
}

export interface RecentAgentSessionsInput extends AgentSessionScanInput {
  /** Reads the session folders again instead of reusing the last scan. */
  readonly rescan?: boolean;
  /** Keeps only the conversations this running agent can have open, however old they are. */
  readonly paneAgent?: PaneAgent;
}

export type RecentAgentSessions<A> = (
  workspaceRoot: string,
  completedSources?: ReadonlyArray<AgentSessionImportSource>,
  input?: RecentAgentSessionsInput,
) => Stream.Stream<A, AgentSessionScanError>;
