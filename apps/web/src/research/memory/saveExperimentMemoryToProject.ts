import { executeAtomQuery, runAtomCommand } from "@ntpo/client-runtime/state/runtime";
import {
  AuthFilesystemReadScope,
  AuthFilesystemWriteScope,
  EnvironmentId,
  ProjectId,
} from "@ntpo/contracts";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readProject } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { readEnvironmentScope } from "~/state/session";
import { getResearchLocale } from "../i18n";
import type { ExperimentMemoryEntry } from "./experimentMemoryModel";
import {
  type ExperimentMemorySaveResult,
  syncExperimentMemoryToRepo,
} from "./syncExperimentMemory";

/**
 * Writes the memory file into the project folder on the machine that owns the project.
 * A file that holds anything but this project's own last export comes back as a conflict.
 */
export async function saveExperimentMemoryToProject(
  target: { readonly environmentId: string; readonly projectId: ProjectId },
  entries: ReadonlyArray<ExperimentMemoryEntry>,
  reviewedVersion?: string,
): Promise<ExperimentMemorySaveResult> {
  const ko = getResearchLocale() === "ko";
  const environmentId = EnvironmentId.make(target.environmentId);
  const project = readProject({ environmentId, projectId: target.projectId });
  if (!project)
    return {
      status: "error",
      error: ko ? "프로젝트 폴더를 찾지 못했어요." : "The project folder is unavailable.",
    };
  if (
    !readEnvironmentScope(environmentId, AuthFilesystemReadScope) ||
    !readEnvironmentScope(environmentId, AuthFilesystemWriteScope)
  )
    return {
      status: "error",
      error: ko
        ? "이 연결에는 파일을 읽고 저장할 권한이 없어요."
        : "This connection is not allowed to read and write files.",
    };
  const cwd = project.workspaceRoot;
  const result = await syncExperimentMemoryToRepo({
    entries,
    projectId: target.projectId,
    projectName: project.title,
    readFile: (file) =>
      executeAtomQuery(
        appAtomRegistry,
        projectEnvironment.readFile({ environmentId, input: { cwd, ...file } }),
        { refresh: true, reportFailure: false, reportDefect: false },
      ),
    writeFile: (file) =>
      runAtomCommand(
        appAtomRegistry,
        projectEnvironment.writeFile,
        { environmentId, input: { cwd, ...file } },
        { reportFailure: false, label: "Save experiment memory" },
      ),
    ...(reviewedVersion === undefined ? {} : { force: true, expectedVersion: reviewedVersion }),
  });
  if (result.status !== "conflict") return result;
  if (result.reason === "changed_while_reviewing")
    return { status: "conflict", reason: result.reason };
  const { expectedVersion } = result;
  return {
    status: "conflict",
    reason: result.reason,
    ...(result.reason === "different_project" && {
      otherProjectTitle: readProject({
        environmentId,
        projectId: ProjectId.make(result.existingProjectId),
      })?.title,
    }),
    overwrite: () => saveExperimentMemoryToProject(target, entries, expectedVersion),
  };
}
