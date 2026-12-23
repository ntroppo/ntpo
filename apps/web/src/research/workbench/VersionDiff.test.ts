import { describe, expect, it } from "vite-plus/test";
import { diffTextLines } from "./VersionDiff";

describe("diffTextLines", () => {
  it("reports an inserted line as one change instead of shifting every later line", () => {
    const before = ["# Report", "alpha", "beta", "gamma"].join("\n");
    const after = ["# Report", "intro", "alpha", "beta", "gamma!"].join("\n");
    expect(diffTextLines(before, after)).toEqual([
      { line: 2, before: "", after: "intro" },
      { line: 5, before: "gamma", after: "gamma!" },
    ]);
  });

  it("keeps an oversized rewrite to one bounded replacement between the unchanged edges", () => {
    const left = Array.from({ length: 600 }, (_, i) => "old " + i);
    const right = Array.from({ length: 600 }, (_, i) => "new " + i);
    const lines = diffTextLines(
      ["head", ...left, "tail"].join("\n"),
      ["head", ...right, "tail"].join("\n"),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ line: 2, before: left.join("\n"), after: right.join("\n") });
  });
});
