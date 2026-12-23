import type { ResearchLockRule, ResearchLockedDecision } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";

import { evaluateResearchGate, globToRegExp, tokenizeCommand } from "./researchConflictGate.ts";

type GateDecision = Pick<ResearchLockedDecision, "id" | "status" | "rules">;

const decision = (
  id: string,
  rules: ReadonlyArray<ResearchLockRule>,
  status: GateDecision["status"] = "locked",
) => ({ id, status, rules }) as GateDecision;

const raw = decision("rd_raw", [
  { kind: "protected_path", glob: "data/raw/**", forbid: ["write", "delete"] },
]);
const seed = decision("rd_seed", [{ kind: "parameter", flag: "--seed", equals: "1" }]);
const noPush = decision("rd_push", [{ kind: "command_forbid", contains: "git push --force" }]);
const statement = decision("rd_statement", []);

describe("research conflict gate", () => {
  it("finds a deterministic conflict on a protected path and stays aligned outside it", () => {
    expect(
      evaluateResearchGate([raw], {
        type: "file_change",
        path: "./data/raw/2026/train.csv",
        change: "write",
      }).verdict,
    ).toBe("conflict");
    expect(
      evaluateResearchGate([raw], {
        type: "file_change",
        path: "data/derived/a.csv",
        change: "write",
      }),
    ).toEqual({
      verdict: "aligned",
      findings: [
        {
          decisionId: "rd_raw",
          ruleIndex: 0,
          result: "aligned",
          basis: "path_glob",
          detail: "data/derived/a.csv is outside data/raw/**.",
        },
      ],
    });
  });

  it("reports unverified instead of aligned when a path cannot be compared honestly", () => {
    for (const path of ["../data/raw/a.csv", "/home/x/data/raw/a.csv", "data\\raw\\a.csv"])
      expect(
        evaluateResearchGate([raw], { type: "file_change", path, change: "delete" }).findings[0],
      ).toMatchObject({ result: "unverified", basis: "unsupported_path" });
  });

  it("never calls a shell command aligned with a protected path it cannot see", () => {
    const result = evaluateResearchGate([raw], {
      type: "command",
      command: "python clean.py --out data/raw",
    });
    expect(result.verdict).toBe("unverified");
    expect(result.findings[0]).toMatchObject({ result: "unverified", basis: "not_applicable" });
  });

  it("checks command flags exactly and leaves a missing flag unverified", () => {
    const check = (command: string) =>
      evaluateResearchGate([seed], { type: "command", command }).verdict;
    expect(check("python train.py --seed 1")).toBe("aligned");
    expect(check("python train.py --seed=1 --lr 0.01")).toBe("aligned");
    expect(check("python train.py --seed 3")).toBe("conflict");
    expect(check("python train.py --seed 1 --seed=2")).toBe("conflict");
    expect(check("python train.py")).toBe("unverified");
    expect(check("python train.py --seed '1")).toBe("unverified");
  });

  it("matches forbidden command text and treats statements and proposals as unverified", () => {
    expect(
      evaluateResearchGate([noPush], { type: "command", command: "git push --force origin x" })
        .verdict,
    ).toBe("conflict");
    expect(evaluateResearchGate([statement], { type: "command", command: "ls" }).findings).toEqual([
      {
        decisionId: "rd_statement",
        ruleIndex: null,
        result: "unverified",
        basis: "statement",
        detail: "This decision has no machine-checkable rule.",
      },
    ]);
    const proposal = evaluateResearchGate([raw, seed], {
      type: "proposal",
      cardId: "rcard_1",
      optionId: "a",
    } as never);
    expect(proposal.verdict).toBe("unverified");
    expect(proposal.findings.every((finding) => finding.basis === "free_text")).toBe(true);
  });

  it("orders verdicts conflict over unverified over aligned and ignores withdrawn decisions", () => {
    const subject = { type: "command" as const, command: "python train.py --seed 3" };
    expect(evaluateResearchGate([statement, seed], subject).verdict).toBe("conflict");
    expect(evaluateResearchGate([decision("rd_seed", seed.rules, "withdrawn")], subject)).toEqual({
      verdict: "unverified",
      findings: [],
    });
    expect(
      evaluateResearchGate([seed, statement], subject).findings.map((item) => item.decisionId),
    ).toEqual(["rd_seed", "rd_statement"]);
  });

  it("compiles globs and tokenizes quoted commands deterministically", () => {
    expect(globToRegExp("data/**/*.csv").test("data/a/b/c.csv")).toBe(true);
    expect(globToRegExp("data/**/*.csv").test("data/c.csv")).toBe(true);
    expect(globToRegExp("data/*.csv").test("data/a/c.csv")).toBe(false);
    expect(globToRegExp("a+b(1).txt").test("a+b(1).txt")).toBe(true);
    expect(tokenizeCommand(`run --name "two words" --x='y z' a\\ b`)).toEqual({
      ok: true,
      tokens: ["run", "--name", "two words", "--x=y z", "a b"],
    });
  });

  it("matches absolute file paths against relative protected globs when projectRoot is provided", () => {
    const inside = evaluateResearchGate(
      [raw],
      { type: "file_change", path: "/home/x/proj/data/raw/train.csv", change: "write" },
      { projectRoot: "/home/x/proj" },
    );
    expect(inside.verdict).toBe("conflict");
    const outside = evaluateResearchGate(
      [raw],
      { type: "file_change", path: "/home/x/other/data/raw/train.csv", change: "write" },
      { projectRoot: "/home/x/proj" },
    );
    expect(outside.verdict).toBe("aligned");
  });
});
