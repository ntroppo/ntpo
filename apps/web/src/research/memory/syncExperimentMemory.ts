import {
  type AtomCommandResult,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import type { ProjectWriteFileInput, ProjectWriteFileResult } from "@ntpo/contracts";

import {
  EXPERIMENT_MEMORY_REPO_PATH,
  type ExperimentMemoryEntry,
  formatExperimentMemoryMarkdown,
} from "./experimentMemoryModel";

export type ExperimentMemorySyncResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string };

/**
 * Replaces the project's memory file. `writeFile` is the `projects.writeFile`
 * command with the environment and `cwd` already bound. The command resolves to
 * a Failure instead of rejecting, so its result has to be passed through.
 */
export async function syncExperimentMemoryToRepo(input: {
  readonly writeFile: (
    file: Pick<ProjectWriteFileInput, "relativePath" | "contents">,
  ) => Promise<AtomCommandResult<ProjectWriteFileResult, unknown>>;
  /** One project's entries. */
  readonly entries: ReadonlyArray<ExperimentMemoryEntry>;
  readonly projectName?: string | undefined;
}): Promise<ExperimentMemorySyncResult> {
  const failed = (error: unknown): ExperimentMemorySyncResult => ({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  });
  try {
    const written = await input.writeFile({
      relativePath: EXPERIMENT_MEMORY_REPO_PATH,
      contents: formatExperimentMemoryMarkdown(input.entries, input.projectName),
    });
    return written._tag === "Failure"
      ? failed(squashAtomCommandFailure(written))
      : { ok: true, path: written.value.relativePath };
  } catch (error) {
    return failed(error);
  }
}
