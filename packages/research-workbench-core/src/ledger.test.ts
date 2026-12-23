import { it, expect } from "vite-plus/test";
import { ledger, parseEntry } from "./ledger.ts";
import type { Workspace } from "./model.ts";
it("rejects edits, invalid authors and mixed project ledgers", () => {
  const s = {
    project: { id: "prj-a" },
    versions: [{ id: "one", hash: "a".repeat(64) }],
    claims: [],
    questions: [],
    replies: [],
    evidence: [],
    decisions: [],
    checkpoints: [
      { id: "c", version: "one", name: "v1", created: "2026-01-01", decisions: [], chart: "" },
    ],
  } as unknown as Workspace;
  const actor = { id: "c".repeat(32), name: "A", url: "" };
  const [row] = ledger(s, actor);
  const line = JSON.stringify(row);
  expect(parseEntry(line, "prj-a")).toEqual(row);
  expect(() => parseEntry(line, "prj-b")).toThrow();
  expect(() => parseEntry(line.replace("v1", "v2"), "prj-a")).toThrow();
  expect(() => ledger(s, { ...actor, url: "file:///etc" })).toThrow();
});
