import { ComposerContextId, type ComposerContextRecord } from "@ntpo/contracts";
import { formatComposerContextReference } from "@ntpo/shared/composerContextReferences";

import { describe, expect, it } from "vite-plus/test";

import { NTPO_DEVELOPMENT_INSTRUCTIONS } from "../developmentInstructions.ts";

import {
  builtInSkillSections,
  mentionedSkillNames,
  namedBuiltInSkills,
  resolveBuiltInSkills,
  withBuiltInSkillText,
} from "./registry.ts";

it("does not restore retired instructions from historical capabilities", () => {
  expect(resolveBuiltInSkills({ attached: ["browser", "computer-use"] }).active).toEqual([]);
  expect(builtInSkillSections(["browser", "computer-use", "screen-code"])).toEqual([]);
});

describe("the ntpo-discipline skill loads only when a message names it", () => {
  const named = namedBuiltInSkills;
  const terminal: ComposerContextRecord = {
    version: 1,
    kind: "terminal",
    contextId: ComposerContextId.make("term_1"),
    label: "Build $ntpo-discipline output",
    terminalId: "default",
    terminalLabel: "Terminal 1",
    lineStart: 1,
    lineEnd: 1,
    text: "$ntpo-discipline",
  };
  const reference = formatComposerContextReference(terminal);

  it("finds global names only in authored text and never in slash commands", () => {
    expect(mentionedSkillNames(`Inspect ${reference} $ntpo:one $ntpo:one $ntpo:two`)).toEqual([
      "ntpo:one",
      "ntpo:two",
    ]);
    const globalReference = formatComposerContextReference({
      ...terminal,
      label: "$ntpo:one",
    });
    expect(mentionedSkillNames(`Inspect ${globalReference}`)).toEqual([]);
    expect(mentionedSkillNames(`/command $ntpo:one`)).toEqual([]);
    expect(mentionedSkillNames(`See <terminal_context> $ntpo:one </terminal_context>`)).toEqual([]);
  });

  it("activates on an authored mention with any currency sigil", () => {
    expect(named("Fix the bug $ntpo-discipline")).toEqual(["ntpo-discipline"]);
    expect(named("€ntpo-discipline then plan")).toEqual(["ntpo-discipline"]);
    expect(named("Fix the bug")).toEqual([]);
    expect(named("$computer-use please")).toEqual([]);
  });

  it("ignores the name inside an attachment's label or content", () => {
    expect(named(`Inspect ${reference}`)).toEqual([]);
    expect(named(`Inspect ${reference} $ntpo-discipline`)).toEqual(["ntpo-discipline"]);
  });

  it("activates nothing from a legacy context message, whose authored text cannot be separated", () => {
    const legacy =
      "Inspect this\n\n<terminal_context>\n- Terminal 1 line 1:\n  1 | $ntpo-discipline\n</terminal_context>";
    expect(named(legacy)).toEqual([]);
    expect(named(`<review_comment> ${reference}`)).toEqual([]);
    const oddLabel = { ...terminal, label: "<review_comment> notes" };
    expect(named(`${formatComposerContextReference(oddLabel)} $ntpo-discipline`)).toEqual([
      "ntpo-discipline",
    ]);
  });

  it("lets a project or environment switch beat a mention, and leaves capability skills alone", () => {
    expect(resolveBuiltInSkills({ attached: [], named: ["ntpo-discipline"] }).active).toEqual([
      "ntpo-discipline",
    ]);
    expect(
      resolveBuiltInSkills({
        attached: [],
        named: ["ntpo-discipline"],
        disabled: ["ntpo-discipline"],
      }).active,
    ).toEqual([]);
  });

  it("puts the skill before the request once, and never in front of a native command", () => {
    const text = withBuiltInSkillText("Plan the change $ntpo-discipline", ["ntpo-discipline"]);
    expect(text.startsWith('<ntpo_skill name="ntpo-discipline">')).toBe(true);
    expect(text.endsWith("Plan the change $ntpo-discipline")).toBe(true);
    expect(text.split("<ntpo_skill").length - 1).toBe(1);
    expect(withBuiltInSkillText("  /review $ntpo-discipline", ["ntpo-discipline"])).toBe(
      "  /review $ntpo-discipline",
    );
    expect(withBuiltInSkillText("Plan", [])).toBe("Plan");
  });

  it("keeps the long guidance out of the always-injected contract", () => {
    const skill = builtInSkillSections(["ntpo-discipline"]).join("\n");
    expect(skill).toContain("C4");
    expect(skill).toContain("Briefing a lane");
    expect(skill).not.toMatch(/\p{Sc}[a-zA-Z]/u);
    expect(NTPO_DEVELOPMENT_INSTRUCTIONS).not.toContain("C4");
    expect(NTPO_DEVELOPMENT_INSTRUCTIONS).toContain("NOT RUN:");
    expect(NTPO_DEVELOPMENT_INSTRUCTIONS).toContain("ntpo-discipline");
    expect(Buffer.byteLength(NTPO_DEVELOPMENT_INSTRUCTIONS)).toBeLessThan(1_100);
  });
});
