import { ProjectWriteFileError } from "@ntpo/contracts";
import { Cause } from "effect";
import { AsyncResult } from "effect/reactivity";
import { expect, it } from "vite-plus/test";

import {
  computeExperimentMemoryContentHash,
  formatExperimentMemoryMarkdown,
  parseExperimentMemoryMarker,
} from "./experimentMemoryModel";
import { syncExperimentMemoryToRepo } from "./syncExperimentMemory";

it("writes the memory file and returns the path the server wrote", async () => {
  const written: unknown[] = [];
  const result = await syncExperimentMemoryToRepo({
    entries: [],
    projectName: "demo",
    writeFile: async (file) => {
      written.push(file);
      return AsyncResult.success({ relativePath: file.relativePath });
    },
  });
  expect(result).toEqual({ ok: true, path: ".ntpo/experiment-memory.md" });
  expect(written).toEqual([
    {
      relativePath: ".ntpo/experiment-memory.md",
      contents: formatExperimentMemoryMarkdown([], "demo"),
    },
  ]);
});

it("reports a refused write, whether the command resolves to a failure or rejects", async () => {
  const refused = { ok: false, error: "No write permission" };
  const error = new Error("No write permission");
  expect(
    await syncExperimentMemoryToRepo({
      entries: [],
      writeFile: async () => AsyncResult.failure<never, Error>(Cause.fail(error)),
    }),
  ).toEqual(refused);
  expect(
    await syncExperimentMemoryToRepo({ entries: [], writeFile: () => Promise.reject(error) }),
  ).toEqual(refused);
});

const relativePath = ".ntpo/experiment-memory.md";

function fileFixture(contents: string | null, version = "v1") {
  const writes: unknown[] = [];
  const input = {
    projectId: "mine",
    entries: [],
    readFile: async (request: { relativePath: string; allowMissing?: boolean | undefined }) => {
      expect(request).toEqual({ relativePath, allowMissing: true });
      return AsyncResult.success({
        relativePath,
        contents: contents ?? "",
        truncated: false,
        byteLength: contents?.length ?? 0,
        ...(contents === null ? { exists: false } : { version }),
      });
    },
    writeFile: async (file: {
      relativePath: string;
      contents: string;
      expectedVersion?: string;
    }) => {
      writes.push(file);
      return AsyncResult.success({ relativePath });
    },
  };
  return { input, writes };
}

async function marked(projectId = "mine", name?: string) {
  const body = formatExperimentMemoryMarkdown([], name);
  const sha256 = await computeExperimentMemoryContentHash(body);
  return formatExperimentMemoryMarkdown([], name, { projectId, sha256 });
}

it("creates a missing file with a marker and no expected version", async () => {
  const { input, writes } = fileFixture(null);
  expect(await syncExperimentMemoryToRepo(input)).toEqual({ status: "saved", path: relativePath });
  const contents = await marked();
  expect(parseExperimentMemoryMarker(contents)?.projectId).toBe("mine");
  expect(writes).toEqual([{ relativePath, contents }]);
});

it("updates an intact export using the version read from disk", async () => {
  const { input, writes } = fileFixture(await marked("mine", "before"));
  expect(await syncExperimentMemoryToRepo(input)).toEqual({ status: "saved", path: relativePath });
  expect(writes).toEqual([{ relativePath, contents: await marked(), expectedVersion: "v1" }]);
});

it("requires explicit review for empty, handwritten, legacy and edited exports", async () => {
  const proposedContent = await marked();
  for (const currentContent of [
    "",
    "notes",
    formatExperimentMemoryMarkdown([]),
    "edit\n" + proposedContent,
  ]) {
    const { input, writes } = fileFixture(currentContent);
    const conflict = {
      status: "conflict",
      reason: "modified_locally",
      currentContent,
      proposedContent,
      expectedVersion: "v1",
    };
    expect(await syncExperimentMemoryToRepo(input)).toEqual(conflict);
    expect(await syncExperimentMemoryToRepo({ ...input, force: true })).toEqual(conflict);
    expect(await syncExperimentMemoryToRepo({ ...input, expectedVersion: "v1" })).toEqual(conflict);
    expect(writes).toEqual([]);
    expect(
      await syncExperimentMemoryToRepo({ ...input, force: true, expectedVersion: "v1" }),
    ).toEqual({ status: "saved", path: relativePath });
    expect(writes).toEqual([{ relativePath, contents: proposedContent, expectedVersion: "v1" }]);
  }
});

it("identifies the other project before overwriting a shared path", async () => {
  const currentContent = await marked("other/project");
  const { input, writes } = fileFixture(currentContent);
  expect(await syncExperimentMemoryToRepo(input)).toEqual({
    status: "conflict",
    reason: "different_project",
    existingProjectId: "other/project",
    currentContent,
    proposedContent: await marked(),
    expectedVersion: "v1",
  });
  expect(writes).toEqual([]);
  await syncExperimentMemoryToRepo({ ...input, force: true, expectedVersion: "v1" });
  expect(writes).toEqual([{ relativePath, contents: await marked(), expectedVersion: "v1" }]);
});

it("refuses to apply a reviewed overwrite to a newer version or a deleted file", async () => {
  for (const contents of ["edited again", null]) {
    const { input, writes } = fileFixture(contents, "v2");
    expect(
      await syncExperimentMemoryToRepo({ ...input, force: true, expectedVersion: "v1" }),
    ).toEqual({ status: "conflict", reason: "changed_while_reviewing" });
    expect(writes).toEqual([]);
  }
});

it.each(["changed_on_disk", "deleted_on_disk"] as const)(
  "reports %s during a conditional write as a review conflict",
  async (failure) => {
    const { input } = fileFixture("notes");
    const error = new ProjectWriteFileError({ relativePath, cwd: "/repo", failure });
    for (const writeFile of [
      async () => AsyncResult.failure<never, Error>(Cause.fail(error)),
      async () => {
        throw error;
      },
    ]) {
      expect(
        await syncExperimentMemoryToRepo({
          ...input,
          writeFile,
          force: true,
          expectedVersion: "v1",
        }),
      ).toEqual({ status: "conflict", reason: "changed_while_reviewing" });
    }
  },
);

it("never overwrites an unreadable, truncated, or unversioned file", async () => {
  const { input, writes } = fileFixture("notes");
  const file = { relativePath, contents: await marked(), truncated: false, byteLength: 100 };
  for (const readFile of [
    async () => AsyncResult.failure<never, Error>(Cause.fail(new Error("permission denied"))),
    async () => {
      throw new Error("offline");
    },
    async () => AsyncResult.success(file),
    async () => AsyncResult.success({ ...file, truncated: true, version: "v1" }),
  ]) {
    expect(await syncExperimentMemoryToRepo({ ...input, readFile })).toMatchObject({
      status: "error",
    });
  }
  expect(writes).toEqual([]);
});

it("keeps non-version write errors distinct from review conflicts", async () => {
  const { input } = fileFixture(await marked());
  const writeFile = async () =>
    AsyncResult.failure<never, Error>(Cause.fail(new Error("permission denied")));
  expect(await syncExperimentMemoryToRepo({ ...input, writeFile })).toEqual({
    status: "error",
    error: "permission denied",
  });
});
