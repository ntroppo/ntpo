import { expect, it } from "vite-plus/test";
import { restoreSnapshot } from "./snapshots";

it("imports legacy v1 measurements without restoring any executable commands", () => {
  const legacy = {
    version: 1,
    question: "Does caching help?",
    hypothesis: "The second request is faster",
    metric: "p95",
    metricUnit: "ms",
    metricDirection: "lower_is_better",
    baselineCommand: "node old.js",
    experimentCommand: "node new.js",
    followUpCommand: "node follow.js",
    samples: 7,
    workspaceMode: "worktree",
  };
  const file = (fields: object) =>
    "# NTPO · Research snapshot\n\n```json\n" + JSON.stringify(fields) + "\n```\n";
  expect(restoreSnapshot(file(legacy))).toMatchObject({
    question: legacy.question,
    hypothesis: legacy.hypothesis,
    samples: "7",
    workspaceMode: "worktree",
    baselineCommand: "",
    experimentCommand: "",
    followUpCommand: "",
    allowSsh: false,
  });
  expect(() => restoreSnapshot(file({ ...legacy, allowSsh: true }))).toThrow();
});
