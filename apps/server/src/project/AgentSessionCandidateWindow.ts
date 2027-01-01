import type { AgentSessionSource } from "@ntpo/contracts";

import { codexThreadIdFromRolloutPath } from "./CodexStateDatabase.ts";
import type { CodexHistoryThreadRef } from "./CodexThreadHistory.ts";

export interface AgentSessionCandidateTranscript {
  readonly filePath: string;
  readonly mtimeMs: number | null;
  readonly historyThread?: CodexHistoryThreadRef;
}

export function countCandidateThreadsInWindow(
  candidate: {
    readonly source: AgentSessionSource;
    readonly transcripts: ReadonlyArray<AgentSessionCandidateTranscript>;
  },
  cutoffMs: number,
  nowMs: number,
): number {
  const ids = new Set<string>();
  for (const transcript of candidate.transcripts) {
    if (
      transcript.mtimeMs === null ||
      transcript.mtimeMs < cutoffMs ||
      transcript.mtimeMs > nowMs
    ) {
      continue;
    }
    ids.add(
      transcript.historyThread?.id ??
        (candidate.source === "codex"
          ? codexThreadIdFromRolloutPath(transcript.filePath)
          : undefined) ??
        transcript.filePath,
    );
  }
  return ids.size;
}

/** Latest first, folders without activity last, and equal times by path. */
export function byLatestActivity(
  left: { readonly lastActiveAt: string | null; readonly path: string },
  right: { readonly lastActiveAt: string | null; readonly path: string },
): number {
  if (left.lastActiveAt === right.lastActiveAt) return left.path.localeCompare(right.path);
  if (left.lastActiveAt === null) return 1;
  if (right.lastActiveAt === null) return -1;
  return right.lastActiveAt.localeCompare(left.lastActiveAt);
}
