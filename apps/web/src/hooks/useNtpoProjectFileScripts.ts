import {
  NTPO_PROJECT_FILE_NAME,
  type EnvironmentId,
  type NtpoProjectFile,
  type NtpoProjectFileScript,
} from "@ntpo/contracts";
import { parseNtpoProjectFile } from "@ntpo/shared/ntpoProjectFile";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";

const NO_SCRIPTS: ReadonlyArray<NtpoProjectFileScript> = [];

export interface NtpoProjectFileState {
  status: "loading" | "missing" | "invalid" | "valid";
  file: NtpoProjectFile | null;
  scripts: ReadonlyArray<NtpoProjectFileScript>;
  relativePath: string;
}

export function useNtpoProjectFileState(
  environmentId: EnvironmentId,
  cwd: string | null,
): NtpoProjectFileState {
  const relativePath = NTPO_PROJECT_FILE_NAME;
  const query = useProjectFileQuery(environmentId, cwd ?? "", relativePath, cwd !== null);
  const contents = query.data && !query.data.truncated ? query.data.contents : null;
  const isPending = query.isPending;
  if (contents === null) {
    return {
      status:
        query.data?.truncated || query.isNotFile ? "invalid" : isPending ? "loading" : "missing",
      file: null,
      scripts: NO_SCRIPTS,
      relativePath,
    } as const;
  }
  const file = parseNtpoProjectFile(contents);
  if (file === null) {
    return { status: "invalid", file: null, scripts: NO_SCRIPTS, relativePath } as const;
  }
  return { status: "valid", file, scripts: file.scripts ?? NO_SCRIPTS, relativePath } as const;
}
