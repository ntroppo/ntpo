import { describe, expect, it } from "vite-plus/test";

import { emptyRuleDraft, rulesFromDrafts } from "./lockRules";

describe("lock rule drafts", () => {
  it("builds each rule kind the gate can check", () => {
    const path = { ...emptyRuleDraft("protected_path"), glob: " data/v2/** ", forbidDelete: false };
    const command = { ...emptyRuleDraft("command_forbid"), contains: "rm -rf runs/" };
    const flag = { ...emptyRuleDraft("parameter"), flag: "--dataset", equals: "v2" };
    const statement = { ...emptyRuleDraft(), text: " Keep the same sample " };
    expect(rulesFromDrafts([path, command, flag, statement])).toEqual({
      ok: true,
      rules: [
        { kind: "protected_path", glob: "data/v2/**", forbid: ["write"] },
        { kind: "command_forbid", contains: "rm -rf runs/" },
        { kind: "parameter", flag: "--dataset", equals: "v2" },
        { kind: "statement", text: "Keep the same sample" },
      ],
    });
  });

  it("refuses incomplete rules instead of sending a half rule", () => {
    expect(
      rulesFromDrafts([{ ...emptyRuleDraft("parameter"), flag: "dataset", equals: "v2" }]),
    ).toEqual({
      ok: false,
      problem: "incomplete",
    });
    expect(
      rulesFromDrafts([
        { ...emptyRuleDraft("protected_path"), glob: "x", forbidWrite: false, forbidDelete: false },
      ]),
    ).toEqual({ ok: false, problem: "incomplete" });
    expect(rulesFromDrafts(Array.from({ length: 17 }, () => emptyRuleDraft("statement")))).toEqual({
      ok: false,
      problem: "too_many",
    });
  });
});
