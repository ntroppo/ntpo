import { executeAtomQuery, runAtomCommand } from "@ntpo/client-runtime/state/runtime";
import {
  AuthFilesystemReadScope,
  AuthFilesystemWriteScope,
  type EnvironmentId,
} from "@ntpo/contracts";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { randomUUID } from "~/lib/utils";
import { projectEnvironment } from "~/state/projects";
import { readEnvironmentScope } from "~/state/session";
import { classify, extract, maxSources, type Source, type Intake } from "./evidence";

export type Folder = { environmentId: EnvironmentId; cwd: string };
type Category = "handovers" | "snapshots";
const directory = (kind: Category) => ".ntpo/research/" + kind;
const handoverName =
  /^\d{4}-\d{2}-\d{2}(?:-\d{6})?-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.md$/i;
async function readText(folder: Folder, relativePath: string, byteLimit: number) {
  const result = await executeAtomQuery(
    appAtomRegistry,
    projectEnvironment.readFile({
      environmentId: folder.environmentId,
      input: { cwd: folder.cwd, relativePath },
    }),
    { refresh: true, reportFailure: false, reportDefect: false },
  );
  if (
    result._tag !== "Success" ||
    result.value.exists === false ||
    result.value.truncated ||
    result.value.textFormat?.encoding === "unsupported" ||
    result.value.byteLength > byteLimit ||
    result.value.contents.includes("\0")
  ) {
    throw new Error("Cannot read file");
  }
  return result.value.contents;
}

export async function listHandovers(folder: Folder, kind: Category = "handovers") {
  const directoryPath = directory(kind);
  if (!readEnvironmentScope(folder.environmentId, AuthFilesystemReadScope))
    throw new Error("Read unavailable");
  const result = await executeAtomQuery(
    appAtomRegistry,
    projectEnvironment.listEntries({
      environmentId: folder.environmentId,
      input: { cwd: folder.cwd, directoryPath },
    }),
    { refresh: true, reportFailure: false, reportDefect: false },
  );
  if (result._tag !== "Success") throw new Error("Cannot list reports");
  return result.value.entries
    .filter((e) => e.kind === "file" && e.path.startsWith(directoryPath + "/"))
    .map((e) => e.path.slice(directoryPath.length + 1))
    .filter((name) => handoverName.test(name))
    .sort()
    .reverse();
}

export async function readHandover(folder: Folder, name: string, kind: Category = "handovers") {
  const directoryPath = directory(kind);
  if (
    !handoverName.test(name) ||
    !readEnvironmentScope(folder.environmentId, AuthFilesystemReadScope)
  )
    throw new Error("Read unavailable");
  return readText(folder, directoryPath + "/" + name, 2 * 1024 * 1024);
}

export async function readSources(folder: Folder, sources: readonly Source[], signal: AbortSignal) {
  const files = sources
    .slice(0, maxSources)
    .map((s) => classify({ kind: "file", path: s.path }))
    .filter((s): s is Source => s !== null);
  const report: Intake = { files, findings: [], skipped: [], partial: [] };
  for (const file of files) {
    if (signal.aborted || !readEnvironmentScope(folder.environmentId, AuthFilesystemReadScope))
      throw new Error("Read unavailable");
    if (!file.readable) continue;
    try {
      const contents = await readText(folder, file.path, 512 * 1024);
      const parsed = extract(file.path, contents);
      if (parsed.partial) report.partial.push(file.path);
      report.findings.push(...parsed.findings);
    } catch {
      report.skipped.push(file.path);
    }
  }
  return report;
}

export async function saveHandover(folder: Folder, contents: string, kind: Category = "handovers") {
  const directoryPath = directory(kind);
  if (!readEnvironmentScope(folder.environmentId, AuthFilesystemWriteScope)) return null;
  const now = new Date();
  const two = (x: number) => String(x).padStart(2, "0");
  const date = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join("-");
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join("");
  const relativePath = directoryPath + "/" + date + "-" + time + "-" + randomUUID() + ".md";
  const result = await runAtomCommand(
    appAtomRegistry,
    projectEnvironment.writeFile,
    {
      environmentId: folder.environmentId,
      input: { cwd: folder.cwd, relativePath, contents },
    },
    { reportFailure: false, label: "Save research handover" },
  );
  return result._tag === "Success" ? relativePath : null;
}
