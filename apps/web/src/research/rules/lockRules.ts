import { RESEARCH_MAX_RULES, type ResearchLockRule } from "@ntpo/contracts";

export type RuleDraftKind = ResearchLockRule["kind"];

export interface RuleDraft {
  readonly key: number;
  readonly kind: RuleDraftKind;
  readonly text: string;
  readonly glob: string;
  readonly forbidWrite: boolean;
  readonly forbidDelete: boolean;
  readonly contains: string;
  readonly flag: string;
  readonly equals: string;
}

export const RULE_FLAG_PATTERN = /^--?[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/u;

let nextRuleKey = 1;

export function emptyRuleDraft(kind: RuleDraftKind = "statement"): RuleDraft {
  nextRuleKey += 1;
  return {
    key: nextRuleKey,
    kind,
    text: "",
    glob: "",
    forbidWrite: true,
    forbidDelete: true,
    contains: "",
    flag: "",
    equals: "",
  };
}

export function ruleFromDraft(draft: RuleDraft): ResearchLockRule | null {
  switch (draft.kind) {
    case "statement":
      return draft.text.trim() && draft.text.trim().length <= 500
        ? { kind: "statement", text: draft.text.trim() }
        : null;
    case "protected_path": {
      const glob = draft.glob.trim();
      const forbid = [
        ...(draft.forbidWrite ? (["write"] as const) : []),
        ...(draft.forbidDelete ? (["delete"] as const) : []),
      ];
      if (glob.length === 0 || glob.length > 256 || forbid.length === 0) return null;
      return { kind: "protected_path", glob, forbid };
    }
    case "command_forbid": {
      const contains = draft.contains.trim();
      if (contains.length === 0 || contains.length > 200) return null;
      return { kind: "command_forbid", contains };
    }
    case "parameter": {
      const flag = draft.flag.trim();
      const equals = draft.equals.trim();
      if (!RULE_FLAG_PATTERN.test(flag) || equals.length === 0 || equals.length > 200) return null;
      return { kind: "parameter", flag, equals };
    }
  }
}

export type RulesParse =
  | { readonly ok: true; readonly rules: ReadonlyArray<ResearchLockRule> }
  | { readonly ok: false; readonly problem: "incomplete" | "too_many" };

export function rulesFromDrafts(drafts: ReadonlyArray<RuleDraft>): RulesParse {
  if (drafts.length > RESEARCH_MAX_RULES) return { ok: false, problem: "too_many" };
  const rules: ResearchLockRule[] = [];
  for (const draft of drafts) {
    const rule = ruleFromDraft(draft);
    if (rule === null) return { ok: false, problem: "incomplete" };
    rules.push(rule);
  }
  return { ok: true, rules };
}

export function describeRule(rule: ResearchLockRule): string {
  switch (rule.kind) {
    case "statement":
      return rule.text ?? "";
    case "protected_path":
      return `${rule.glob} (${rule.forbid.join(", ")})`;
    case "command_forbid":
      return rule.contains;
    case "parameter":
      return `${rule.flag} ${rule.equals}`;
  }
}
