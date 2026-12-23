import type {
  ResearchGateFinding,
  ResearchGateResult,
  ResearchGateSubject,
  ResearchLockRule,
  ResearchLockedDecision,
} from "@ntpo/contracts";

type GateDecision = Pick<ResearchLockedDecision, "id" | "status" | "rules">;
type Finding = Omit<ResearchGateFinding, "decisionId" | "ruleIndex">;

export interface ResearchGateEvaluation {
  readonly verdict: ResearchGateResult;
  readonly findings: ReadonlyArray<ResearchGateFinding>;
}

export interface ResearchGateOptions {
  readonly projectRoot?: string;
}

const escapeRegex = (value: string) => value.replace(/[.+^${}()|[\]\\]/g, "\\$&");

export function globToRegExp(glob: string): RegExp {
  let pattern = "";
  for (let index = 0; index < glob.length; index++) {
    const character = glob[index] ?? "";
    if (character === "*" && glob[index + 1] === "*") {
      const slash = glob[index + 2] === "/";
      pattern += slash ? "(?:.*/)?" : ".*";
      index += slash ? 2 : 1;
    } else if (character === "*") pattern += "[^/]*";
    else if (character === "?") pattern += "[^/]";
    else pattern += escapeRegex(character);
  }
  return new RegExp(`^${pattern}$`, "u");
}

type NormalizedPath = { readonly ok: true; readonly path: string } | { readonly ok: false };

function normalizePath(value: string): NormalizedPath {
  if (value.includes("\\") || value.includes("\0")) return { ok: false };
  const absolute = value.startsWith("/");
  const segments: Array<string> = [];
  for (const segment of value.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") return { ok: false };
    segments.push(segment);
  }
  if (segments.length === 0) return { ok: false };
  return { ok: true, path: (absolute ? "/" : "") + segments.join("/") };
}

type Tokens =
  | { readonly ok: true; readonly tokens: ReadonlyArray<string> }
  | { readonly ok: false };

export function tokenizeCommand(command: string): Tokens {
  const tokens: Array<string> = [];
  let current = "";
  let started = false;
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < command.length; index++) {
    const character = command[index] ?? "";
    if (quote !== null) {
      if (character === quote) quote = null;
      else if (character === "\\" && quote === '"' && index + 1 < command.length) {
        current += command[index + 1] ?? "";
        index++;
      } else current += character;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      started = true;
    } else if (character === "\\" && index + 1 < command.length) {
      current += command[index + 1] ?? "";
      started = true;
      index++;
    } else if (/\s/u.test(character)) {
      if (started) tokens.push(current);
      current = "";
      started = false;
    } else {
      current += character;
      started = true;
    }
  }
  if (quote !== null) return { ok: false };
  if (started) tokens.push(current);
  return { ok: true, tokens };
}

function flagValues(tokens: ReadonlyArray<string>, flag: string): ReadonlyArray<string | null> {
  const values: Array<string | null> = [];
  tokens.forEach((token, index) => {
    if (token === flag) values.push(tokens[index + 1] ?? null);
    else if (token.startsWith(`${flag}=`)) values.push(token.slice(flag.length + 1));
  });
  return values;
}

function pathFinding(
  rule: Extract<ResearchLockRule, { kind: "protected_path" }>,
  path: string,
  change: "write" | "delete",
  projectRoot?: string,
): Finding {
  const target = normalizePath(path);
  const glob = normalizePath(rule.glob);
  if (!target.ok || !glob.ok)
    return {
      result: "unverified",
      basis: "unsupported_path",
      detail: `Cannot compare ${path} with protected glob ${rule.glob} without guessing the project root.`,
    };
  let comparablePath = target.path;
  let comparableGlob = glob.path;
  if (comparablePath.startsWith("/") !== comparableGlob.startsWith("/")) {
    const root = projectRoot ? normalizePath(projectRoot) : { ok: false as const };
    if (!root.ok || !root.path.startsWith("/"))
      return {
        result: "unverified",
        basis: "unsupported_path",
        detail: `Cannot compare ${path} with protected glob ${rule.glob} without guessing the project root.`,
      };
    if (comparablePath.startsWith("/")) {
      const prefix = `${root.path}/`;
      if (!comparablePath.startsWith(prefix))
        return {
          result: "aligned",
          basis: "path_glob",
          detail: `${target.path} is outside ${rule.glob}.`,
        };
      comparablePath = comparablePath.slice(prefix.length);
    } else {
      comparablePath = `${root.path}/${comparablePath}`;
    }
  }
  if (!globToRegExp(comparableGlob).test(comparablePath))
    return {
      result: "aligned",
      basis: "path_glob",
      detail: `${target.path} is outside ${rule.glob}.`,
    };
  return rule.forbid.includes(change)
    ? {
        result: "conflict",
        basis: "path_glob",
        detail: `${change} of ${target.path} is forbidden by ${rule.glob}.`,
      }
    : {
        result: "aligned",
        basis: "path_glob",
        detail: `${rule.glob} does not forbid ${change}.`,
      };
}

function commandFinding(rule: ResearchLockRule, command: string): Finding {
  switch (rule.kind) {
    case "statement":
      return {
        result: "unverified",
        basis: "statement",
        detail: "A statement rule cannot be checked deterministically.",
      };
    case "protected_path":
      return {
        result: "unverified",
        basis: "not_applicable",
        detail: `Which files a shell command writes is not visible, so ${rule.glob} is not checked.`,
      };
    case "command_forbid":
      return command.includes(rule.contains)
        ? {
            result: "conflict",
            basis: "command_text",
            detail: `The command contains ${JSON.stringify(rule.contains)}.`,
          }
        : {
            result: "aligned",
            basis: "command_text",
            detail: `The command text does not contain ${JSON.stringify(rule.contains)}; scripts it runs are not inspected.`,
          };
    case "parameter": {
      const tokens = tokenizeCommand(command);
      if (!tokens.ok)
        return {
          result: "unverified",
          basis: "command_flag",
          detail: "The command has unbalanced quotes.",
        };
      const values = flagValues(tokens.tokens, rule.flag);
      if (values.length === 0)
        return {
          result: "unverified",
          basis: "command_flag",
          detail: `${rule.flag} is not given, so its default value is unknown.`,
        };
      return values.every((value) => value === rule.equals)
        ? {
            result: "aligned",
            basis: "command_flag",
            detail: `${rule.flag} is ${rule.equals}.`,
          }
        : {
            result: "conflict",
            basis: "command_flag",
            detail: `${rule.flag} must be ${rule.equals}, got ${values.map((value) => value ?? "(missing)").join(", ")}.`,
          };
    }
  }
}

function fileChangeFinding(
  rule: ResearchLockRule,
  subject: Extract<ResearchGateSubject, { type: "file_change" }>,
  options?: ResearchGateOptions,
): Finding {
  switch (rule.kind) {
    case "statement":
      return {
        result: "unverified",
        basis: "statement",
        detail: "A statement rule cannot be checked deterministically.",
      };
    case "protected_path":
      return pathFinding(rule, subject.path, subject.change, options?.projectRoot);
    case "command_forbid":
    case "parameter":
      return {
        result: "aligned",
        basis: "not_applicable",
        detail: "A file change runs no command, so this command rule cannot be broken by it.",
      };
  }
}

function ruleFinding(
  rule: ResearchLockRule,
  subject: ResearchGateSubject,
  options?: ResearchGateOptions,
): Finding {
  switch (subject.type) {
    case "command":
      return commandFinding(rule, subject.command);
    case "file_change":
      return fileChangeFinding(rule, subject, options);
    case "unchecked":
      return {
        result: "unverified",
        basis: "not_applicable",
        detail: "The provider supplied no checkable operation.",
      };
    case "approval": {
      const findings = subject.operations.map((operation) => ruleFinding(rule, operation, options));
      return (
        findings.find((finding) => finding.result === "conflict") ??
        findings.find((finding) => finding.result === "unverified") ??
        findings[0] ?? {
          result: "unverified",
          basis: "not_applicable",
          detail: "No operation was supplied.",
        }
      );
    }
    case "proposal":
      return {
        result: "unverified",
        basis: "free_text",
        detail: "A proposal is free text; it is not checked against locked rules.",
      };
  }
}

export function evaluateResearchGate(
  decisions: ReadonlyArray<GateDecision>,
  subject: ResearchGateSubject,
  options?: ResearchGateOptions,
): ResearchGateEvaluation {
  const findings: Array<ResearchGateFinding> = [];
  const locked = decisions
    .filter((decision) => decision.status === "locked")
    .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  for (const decision of locked) {
    if (decision.rules.length === 0) {
      findings.push({
        decisionId: decision.id,
        ruleIndex: null,
        result: "unverified",
        basis: "statement",
        detail: "This decision has no machine-checkable rule.",
      });
      continue;
    }
    decision.rules.forEach((rule, ruleIndex) =>
      findings.push({ decisionId: decision.id, ruleIndex, ...ruleFinding(rule, subject, options) }),
    );
  }
  const verdict: ResearchGateResult = findings.some((finding) => finding.result === "conflict")
    ? "conflict"
    : findings.length === 0 || findings.some((finding) => finding.result === "unverified")
      ? "unverified"
      : "aligned";
  return { verdict, findings };
}
