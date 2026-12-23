import { randomUUID } from "~/lib/utils";
import type { Home, Preview } from "../../../../../packages/research-workbench-core/src/model";
import { invoke } from "./client";
import type { Staged } from "./Import";

export function reportGroups(files: readonly { path: string; kind: string }[]) {
  const paths = [
    ...new Set(
      files
        .filter((f) => !/^(?:d|deleted?|removed?)$/iu.test(f.kind))
        .map((f) => f.path.replaceAll("\\", "/"))
        .filter(
          (p) =>
            !/[:\u0000-\u001f]/u.test(p) && p.split("/").every((s) => s && s !== "." && s !== ".."),
        ),
    ),
  ];
  const dir = (p: string) => p.slice(0, p.lastIndexOf("/") + 1);
  return paths
    .filter((p) => /\.md$/iu.test(p))
    .map((report) => [
      report,
      ...paths.filter((p) => dir(p) === dir(report) && /\.(?:csv|json|png|jpe?g)$/iu.test(p)),
    ]);
}
type Transfer = { id: string; revision: number; staged: Staged };
let next: Transfer | undefined;
export function takeChatPreview(token: string) {
  if (!next || next.staged.preview.id !== token) return;
  const value = next;
  next = undefined;
  return value;
}
export async function prepareChatPreview(
  paths: string[],
  linkedProjectId: string,
  linkedEnvironmentId: string,
  threadId: string,
  read: (path: string) => Promise<ArrayBuffer>,
) {
  if (!paths.length || paths.length > 21) throw Error("FILE_COUNT");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([threadId, paths[0]])),
  );
  const linkedReportId =
    "chat-" + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  const link = { linkedProjectId, linkedEnvironmentId, linkedReportId };
  const home = await invoke<Home[]>("home", 0, "projects.home");
  if (!home.ok) throw Error(home.code);
  const existing = home.data.find(
    ({ project: p }) =>
      p.linkedEnvironmentId === linkedEnvironmentId &&
      p.linkedProjectId === linkedProjectId &&
      p.linkedReportId === linkedReportId,
  )?.project;
  if (existing?.archived) throw Error("ARCHIVED");
  const id = existing?.id ?? "prj-" + randomUUID(),
    revision = existing?.revision ?? 0;
  const chatFiles = [];
  let size = 0;
  for (const path of paths) {
    const data = await read(path);
    size += data.byteLength;
    if (size > 50 * 1024 * 1024) throw Error("TOTAL_LIMIT");
    chatFiles.push({ name: path.slice(path.lastIndexOf("/") + 1), data });
  }
  const result = await invoke<Preview>(id, revision, "imports.preview", { chatFiles });
  if (!result.ok) throw Error(result.code);
  const preview = result.data;
  next = { id, revision, staged: { preview, picked: null, link } };
  return preview.id;
}
