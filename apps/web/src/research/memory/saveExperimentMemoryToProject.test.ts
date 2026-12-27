import { ProjectId } from "@ntpo/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

const disk = vi.hoisted(() => ({ contents: "", version: "", writes: [] as unknown[] }));

vi.mock("~/state/entities", () => ({
  readProject: ({ projectId }: { projectId: string }) => ({
    title: projectId === "mine" ? "내 프로젝트" : "비전 모델",
    workspaceRoot: "/repo",
  }),
}));
vi.mock("~/state/session", () => ({ readEnvironmentScope: () => true }));
vi.mock("~/state/projects", () => ({
  projectEnvironment: {
    readFile: () =>
      Atom.make(() =>
        AsyncResult.success({
          relativePath: ".ntpo/experiment-memory.md",
          contents: disk.contents,
          version: disk.version,
          byteLength: disk.contents.length,
          truncated: false,
        }),
      ),
    writeFile: {
      label: "write",
      run: async (_registry: unknown, { input }: { input: { contents: string } }) => {
        disk.writes.push(input);
        disk.contents = input.contents;
        return AsyncResult.success({ relativePath: ".ntpo/experiment-memory.md" });
      },
    },
  },
}));

import { saveExperimentMemoryToProject } from "./saveExperimentMemoryToProject";

function setup(contents: string) {
  Object.assign(disk, { contents, version: "v1", writes: [] });
}
const save = (projectId = "mine") =>
  saveExperimentMemoryToProject({ environmentId: "lab", projectId: ProjectId.make(projectId) }, []);

it("overwrites a hand-edited file only through the reviewed version", async () => {
  setup("직접 쓴 메모");
  const first = await save();
  expect(first).toMatchObject({ status: "conflict", reason: "modified_locally" });
  expect(disk.writes).toEqual([]);

  disk.version = "v2";
  const stale = first.status === "conflict" ? await first.overwrite?.() : null;
  expect(stale).toEqual({ status: "conflict", reason: "changed_while_reviewing" });
  expect(disk.writes).toEqual([]);

  const second = await save();
  const saved = second.status === "conflict" ? await second.overwrite?.() : null;
  expect(saved).toEqual({ status: "saved", path: ".ntpo/experiment-memory.md" });
  expect(disk.writes).toMatchObject([{ cwd: "/repo", expectedVersion: "v2" }]);
});

it("names the project whose export is already in the file", async () => {
  setup("");
  const other = await save("vision");
  if (other.status === "conflict") await other.overwrite?.();
  expect(await save()).toMatchObject({
    status: "conflict",
    reason: "different_project",
    otherProjectTitle: "비전 모델",
  });
});
