import {
  type AtomCommandResult,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import type {
  ProjectReadFileInput,
  ProjectReadFileResult,
  ProjectWriteFileInput,
  ProjectWriteFileResult,
} from "@ntpo/contracts";

import {
  appendExperimentMemoryMarker,
  computeExperimentMemoryContentHash,
  EXPERIMENT_MEMORY_REPO_PATH,
  type ExperimentMemoryEntry,
  formatExperimentMemoryMarkdown,
  parseExperimentMemoryMarker,
} from "./experimentMemoryModel";

export type ExperimentMemorySyncResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string };

type Review = {
  readonly status: "conflict";
  readonly currentContent: string;
  readonly proposedContent: string;
  readonly expectedVersion: string;
};

export type ExperimentMemoryExportResult =
  | { readonly status: "saved"; readonly path: string }
  | { readonly status: "error"; readonly error: string }
  | (Review & { readonly reason: "modified_locally" })
  | (Review & { readonly reason: "different_project"; readonly existingProjectId: string })
  | { readonly status: "conflict"; readonly reason: "changed_while_reviewing" };

export type ExperimentMemorySaveResult =
  | Extract<ExperimentMemoryExportResult, { status: "saved" | "error" }>
  | {
      readonly status: "conflict";
      readonly reason: Extract<ExperimentMemoryExportResult, { status: "conflict" }>["reason"];
      /** For `different_project`, when this app knows that project's name. */
      readonly otherProjectTitle?: string | undefined;
      /**
       * Replaces exactly the version that was reviewed. Left out when that version is already gone,
       * and the file has to be read again first.
       */
      readonly overwrite?: (() => Promise<ExperimentMemorySaveResult>) | undefined;
    };

interface SyncInput {
  readonly writeFile: (
    file: Pick<ProjectWriteFileInput, "relativePath" | "contents" | "expectedVersion">,
  ) => Promise<AtomCommandResult<ProjectWriteFileResult, unknown>>;
  readonly entries: ReadonlyArray<ExperimentMemoryEntry>;
  readonly projectName?: string | undefined;
}

interface CheckedInput extends SyncInput {
  readonly projectId: string;
  readonly readFile: (
    file: Pick<ProjectReadFileInput, "relativePath" | "allowMissing">,
  ) => Promise<AtomCommandResult<ProjectReadFileResult, unknown>>;
  readonly force?: boolean;
  readonly expectedVersion?: string;
}

type LegacyInput = SyncInput & {
  readonly projectId?: never;
  readonly readFile?: never;
  readonly force?: never;
  readonly expectedVersion?: never;
};

const changed = { status: "conflict", reason: "changed_while_reviewing" } as const;
const relativePath = EXPERIMENT_MEMORY_REPO_PATH;

async function write(input: SyncInput, contents: string, expectedVersion?: string) {
  const written = await input.writeFile({
    relativePath,
    contents,
    ...(expectedVersion ? { expectedVersion } : {}),
  });
  if (written._tag === "Failure") throw squashAtomCommandFailure(written);
  return written.value.relativePath;
}

async function checkedExport(
  input: CheckedInput,
  body: string,
): Promise<ExperimentMemoryExportResult> {
  const read = await input.readFile({ relativePath, allowMissing: true });
  if (read._tag === "Failure") throw squashAtomCommandFailure(read);
  const { contents: currentContent, version, exists, truncated } = read.value;
  if (
    input.expectedVersion !== undefined &&
    (exists === false || input.expectedVersion !== version)
  ) {
    return changed;
  }
  if (exists !== false && (truncated || !version)) {
    return {
      status: "error",
      error: "A complete, versioned file is required to update experiment memory.",
    };
  }

  const proposedContent = appendExperimentMemoryMarker(body, {
    projectId: input.projectId,
    sha256: await computeExperimentMemoryContentHash(body),
  });
  const expectedVersion = exists === false ? undefined : version;
  if (expectedVersion && !(input.force && input.expectedVersion === expectedVersion)) {
    const review = {
      status: "conflict",
      currentContent,
      proposedContent,
      expectedVersion,
    } as const;
    const marker = parseExperimentMemoryMarker(currentContent);
    if (!marker) return { ...review, reason: "modified_locally" };
    if (marker.projectId !== input.projectId) {
      return { ...review, reason: "different_project", existingProjectId: marker.projectId };
    }
    const currentBody = currentContent.slice(0, currentContent.lastIndexOf("<!--"));
    if ((await computeExperimentMemoryContentHash(currentBody)) !== marker.sha256) {
      return { ...review, reason: "modified_locally" };
    }
  }

  try {
    return { status: "saved", path: await write(input, proposedContent, expectedVersion) };
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "failure" in error &&
      (error.failure === "changed_on_disk" || error.failure === "deleted_on_disk")
    ) {
      return changed;
    }
    throw error;
  }
}

/** `force` only applies together with the reviewed `expectedVersion`. */
export function syncExperimentMemoryToRepo(
  input: CheckedInput,
): Promise<ExperimentMemoryExportResult>;
export function syncExperimentMemoryToRepo(input: LegacyInput): Promise<ExperimentMemorySyncResult>;
export async function syncExperimentMemoryToRepo(
  input: LegacyInput | CheckedInput,
): Promise<ExperimentMemorySyncResult | ExperimentMemoryExportResult> {
  try {
    const body = formatExperimentMemoryMarkdown(input.entries, input.projectName);
    if (input.readFile) return await checkedExport(input, body);
    return { ok: true, path: await write(input, body) };
  } catch (cause) {
    const error = cause instanceof Error ? cause.message : String(cause);
    return input.readFile ? { status: "error", error } : { ok: false, error };
  }
}
