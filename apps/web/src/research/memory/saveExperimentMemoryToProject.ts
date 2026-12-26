import { runAtomCommand } from "@ntpo/client-runtime/state/runtime";
import { AuthFilesystemWriteScope, EnvironmentId, type ProjectId } from "@ntpo/contracts";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readProject } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { readEnvironmentScope } from "~/state/session";
import { getResearchLocale } from "../i18n";
import type { ExperimentMemoryEntry } from "./experimentMemoryModel";
import {
  type ExperimentMemorySyncResult,
  syncExperimentMemoryToRepo,
} from "./syncExperimentMemory";

/** Writes the memory file into the project folder on the machine that owns the project. */
export async function saveExperimentMemoryToProject(
  target: { readonly environmentId: string; readonly projectId: ProjectId },
  entries: ReadonlyArray<ExperimentMemoryEntry>,
): Promise<ExperimentMemorySyncResult> {
  const ko = getResearchLocale() === "ko";
  const environmentId = EnvironmentId.make(target.environmentId);
  const project = readProject({ environmentId, projectId: target.projectId });
  if (!project)
    return {
      ok: false,
      error: ko ? "프로젝트 폴더를 찾지 못했어요." : "The project folder is unavailable.",
    };
  if (!readEnvironmentScope(environmentId, AuthFilesystemWriteScope))
    return {
      ok: false,
      error: ko
        ? "이 연결에는 파일을 저장할 권한이 없어요."
        : "This connection is not allowed to write files.",
    };
  return syncExperimentMemoryToRepo({
    entries,
    projectName: project.title,
    writeFile: (file) =>
      runAtomCommand(
        appAtomRegistry,
        projectEnvironment.writeFile,
        { environmentId, input: { cwd: project.workspaceRoot, ...file } },
        { reportFailure: false, label: "Save experiment memory" },
      ),
  });
}
