import { describe, expect, it } from "vite-plus/test";
import type {
  DocumentData,
  Version,
  Workspace,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { buildVersionDiff, computeNumericCellDelta, diffTextLines } from "./VersionDiff";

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

describe("computeNumericCellDelta", () => {
  it("computes delta and percent for plain and comma-separated numbers", () => {
    const res = computeNumericCellDelta("207.95", "190.21");
    expect(res).not.toBeNull();
    expect(res!.delta).toBeCloseTo(-17.74, 5);
    expect(res!.pct).toBeCloseTo(-8.53, 1);

    const big = computeNumericCellDelta("1,000 ms", "1,250 ms");
    expect(big).toMatchObject({ beforeNum: 1000, afterNum: 1250, delta: 250, pct: 25, unit: "ms" });
  });

  it("supports percentages and rejects non-numeric or mismatched-unit values", () => {
    const pct = computeNumericCellDelta("79.5%", "81.2%");
    expect(pct?.delta).toBeCloseTo(1.7, 5);
    expect(pct?.unit).toBe("%");

    expect(computeNumericCellDelta("없음", "10")).toBeNull();
    expect(computeNumericCellDelta("model_a", "model_b")).toBeNull();
    expect(computeNumericCellDelta("10 ms", "10 s")).toBeNull();
  });

  it("reads signs, exponents and grouped digits without inventing a number or a unit match", () => {
    expect(computeNumericCellDelta("−5 ms", "+3 ms")).toMatchObject({ delta: 8, pct: 160 });
    expect(computeNumericCellDelta("1e-3", "2e-3")?.pct).toBeCloseTo(100, 6);
    expect(computeNumericCellDelta("0", "4")).toMatchObject({ delta: 4, pct: null });
    expect(computeNumericCellDelta("5 µs", "4 μs")).toMatchObject({ delta: -1 });
    expect(computeNumericCellDelta("1,5", "1,7")).toBeNull();
    expect(computeNumericCellDelta("NaN", "1")).toBeNull();
    expect(computeNumericCellDelta("5 mW", "5 MW")).toBeNull();
  });
});

describe("buildVersionDiff", () => {
  it("computes a change from the stored cells when their short forms look the same", async () => {
    const file = { name: "m.csv", size: 1, kind: "csv", encoding: "utf-8", mime: "text/csv" };
    const version = (id: string, seq: number) =>
      ({ id, seq, files: [{ ...file, sha: id }] }) as unknown as Version;
    const diff = await buildVersionDiff(
      version("v1", 1),
      version("v2", 2),
      { claims: [] } as unknown as Workspace,
      async (id) =>
        ({
          text: "",
          rows: [
            ["model", "loss"],
            ["A", id === "v1" ? "0.811234" : "0.814321"],
          ],
        }) as unknown as DocumentData,
    );
    const cell = diff.files[0]?.cells?.[0];
    expect(cell).toMatchObject({ before: "0.811234", after: "0.814321" });
    expect(cell?.numeric?.delta).toBeCloseTo(0.003087, 9);
  });
});
