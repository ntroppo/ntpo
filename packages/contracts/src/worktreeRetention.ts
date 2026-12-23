import * as Schema from "effect/Schema";

import { ThreadId } from "./baseSchemas.ts";

export const WorktreeSnapshot = Schema.Struct({
  threadId: ThreadId,
  worktreePath: Schema.String,
  branch: Schema.NullOr(Schema.String),

  baseRef: Schema.NullOr(Schema.String),
  headSha: Schema.String,

  snapshotRef: Schema.String,
  snapshotSha: Schema.String,
  createdAt: Schema.String,

  reason: Schema.String,
});
export type WorktreeSnapshot = typeof WorktreeSnapshot.Type;

export const ThreadWorkspaceState = Schema.Literals(["present", "cleaned", "missing", "none"]);
export type ThreadWorkspaceState = typeof ThreadWorkspaceState.Type;

export const ThreadWorkspaceStatus = Schema.Struct({
  threadId: ThreadId,
  state: ThreadWorkspaceState,
  worktreePath: Schema.NullOr(Schema.String),
  branch: Schema.NullOr(Schema.String),
  snapshot: Schema.NullOr(WorktreeSnapshot),

  setupIncomplete: Schema.optionalKey(Schema.Boolean),

  recreatable: Schema.optionalKey(Schema.Boolean),
});
export type ThreadWorkspaceStatus = typeof ThreadWorkspaceStatus.Type;

export function describeThreadWorkspaceRecovery(
  status: Pick<ThreadWorkspaceStatus, "worktreePath" | "branch" | "recreatable"> & {
    readonly state: "missing" | "cleaned";
  },
): { readonly body: string; readonly inPlace: boolean } {
  if (status.recreatable === false) {
    const back =
      status.worktreePath === null
        ? "Put the folder back"
        : `Put the folder back at ${status.worktreePath}`;
    const verb = status.state === "cleaned" ? "restore" : "recreate";

    return {
      body: `ntpo can't ${verb} it here. ${back}, or start in a new worktree.`,
      inPlace: false,
    };
  }
  return {
    body:
      status.state === "cleaned"
        ? "Restore brings back its files from the snapshot taken before cleanup. Sending a message restores it too."
        : `Recreate rebuilds it from ${status.branch ?? "its branch"}. Sending a message does the same.`,
    inPlace: true,
  };
}

export const ThreadWorkspaceStatusInput = Schema.Struct({ threadId: ThreadId });
export type ThreadWorkspaceStatusInput = typeof ThreadWorkspaceStatusInput.Type;

export const ThreadWorkspaceRestoreInput = Schema.Struct({
  threadId: ThreadId,
  mode: Schema.Literals(["restore", "fresh"]),
});
export type ThreadWorkspaceRestoreInput = typeof ThreadWorkspaceRestoreInput.Type;

export const ThreadWorkspaceRestoreResult = Schema.Struct({
  threadId: ThreadId,
  worktreePath: Schema.String,
  branch: Schema.String,
  headSha: Schema.String,
  restoredFrom: Schema.Literals([
    "present",
    "snapshot",
    "branch",
    "remote-branch",
    "base",
    "fresh",
  ]),
  setupScript: Schema.Literals(["started", "none", "failed"]),

  startedFrom: Schema.optionalKey(Schema.Literals(["branch", "remote-branch", "base"])),
});
export type ThreadWorkspaceRestoreResult = typeof ThreadWorkspaceRestoreResult.Type;

export function describeThreadWorkspaceRestore(input: {
  readonly restoredFrom: ThreadWorkspaceRestoreResult["restoredFrom"];
  readonly startedFrom?: ThreadWorkspaceRestoreResult["startedFrom"];
  readonly branch: string;
  readonly previousBranch?: string;
  readonly setupScript: ThreadWorkspaceRestoreResult["setupScript"];
}): { readonly summary: string; readonly lost: string | null } {
  const setup = input.setupScript === "started" ? " The setup script is running." : "";
  const previous = input.previousBranch ?? input.branch;
  const [summary, lost] = ((): readonly [string, string | null] => {
    switch (input.restoredFrom) {
      case "present":
        return ["The worktree was already in place.", null];
      case "snapshot":
        return [
          `Restored the worktree on ${input.branch} from the snapshot saved when it was cleaned up.`,
          "Ignored files such as .env and node_modules were not saved, so they are not back.",
        ];
      case "branch":
        return [
          `Recreated the worktree from branch ${input.branch}.`,
          "Changes that were never committed are not in it.",
        ];
      case "remote-branch":
        return [
          `Recreated the worktree from ${input.branch} as it was last pushed.`,
          "Commits that were never pushed and changes that were never committed are not in it.",
        ];
      case "base":
        return [
          `Branch ${input.branch} no longer existed, so ntpo started it again from the project's base.`,
          "Its earlier commits and changes are not in this worktree.",
        ];
      case "fresh":
        return input.startedFrom === "branch" || input.startedFrom === "remote-branch"
          ? [
              `Now working in a new worktree on ${input.branch}, started from ${previous}${input.startedFrom === "remote-branch" ? " as it was last pushed" : ""}.`,
              "Changes that were never committed are not in it.",
            ]
          : [
              `Now working in a new worktree on ${input.branch}, started from the project's base.`,
              `Commits and changes on ${previous} are not in it.`,
            ];
    }
  })();
  return { summary: summary + setup, lost };
}

export const ThreadWorkspaceRestoreFailure = Schema.Literals([
  "busy",
  "not-a-worktree-thread",
  "project-unavailable",
  "git-failed",
  "snapshot-conflict",
  "setup-failed",
  "verify-failed",
]);
export type ThreadWorkspaceRestoreFailure = typeof ThreadWorkspaceRestoreFailure.Type;

export class ThreadWorkspaceRestoreError extends Schema.TaggedError<ThreadWorkspaceRestoreError>()(
  "ThreadWorkspaceRestoreError",
  {
    threadId: ThreadId,
    reason: ThreadWorkspaceRestoreFailure,
    detail: Schema.String,
  },
) {
  override get message(): string {
    return `Couldn't restore the thread's workspace (${this.reason}): ${this.detail}`;
  }
}
