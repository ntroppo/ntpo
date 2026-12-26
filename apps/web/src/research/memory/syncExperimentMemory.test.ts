import { Cause } from "effect";
import { AsyncResult } from "effect/reactivity";
import { expect, it } from "vite-plus/test";

import { formatExperimentMemoryMarkdown } from "./experimentMemoryModel";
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
      writeFile: async () => AsyncResult.failure(Cause.fail(error)),
    }),
  ).toEqual(refused);
  expect(
    await syncExperimentMemoryToRepo({ entries: [], writeFile: () => Promise.reject(error) }),
  ).toEqual(refused);
});
