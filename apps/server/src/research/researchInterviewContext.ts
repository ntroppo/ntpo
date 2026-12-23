// @effect-diagnostics nodeBuiltinImport:off - Bounded synchronous read-only inspection of top-level project manifests.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { ResearchMemoryHit } from "@ntpo/contracts";

const MAX_PROJECT_CHARS = 1800;
const MAX_MEMORY_CHARS = 800;
const MAX_ENTRIES = 25;
const MAX_FILE_BYTES = 256_000;

const SECRET_ENTRY =
  /^(?:\.env.*|.*\.(?:env|pem|key|p12|pfx|jks|keystore|kdbx|ppk)|id_(?:rsa|dsa|ecdsa|ed25519).*|.*credential.*|.*secret.*|service[_-]?account.*|\.(?:npmrc|pypirc|netrc|pgpass|htpasswd|ssh|aws|gnupg|kube|docker|git)|node_modules)$/iu;

const ASSIGNED_SECRET =
  /([\w-]{0,40}(?:token|secret|passw(?:or)?d|(?:api|access|private)[_-]?key)(?![a-z])[\w-]{0,40}["']?\s*[=:]\s*|--[\w-]{0,40}(?:token|secret|passw(?:or)?d|key)\s+)("[^"\n]*"|'[^'\n]*'|[^\s"',;]+)/giu;

// Manifests and READMEs carry inline credentials too. Readings such as ms_per_token=12 stay.
const redact = (text: string) =>
  text
    .replace(ASSIGNED_SECRET, (whole: string, name: string, value: string) =>
      /token/iu.test(name) && /^\d+(?:\.\d+)?$/u.test(value) ? whole : name + "[redacted]",
    )
    .replace(/(:\/\/)[^\s/@]+@/gu, "$1[redacted]@")
    .replace(
      /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abprs]-[\w-]{10,}|hf_\w{20,}|npm_\w{20,}|AKIA[A-Z0-9]{16}|Bearer\s+[\w.~+/=-]{16,})/gu,
      "[redacted]",
    );

// Bounded before matching, so one huge line cannot stall the server.
const oneLine = (text: string) =>
  redact(
    text
      .slice(0, 2_000)
      .replace(/[\s\p{Cc}\p{Cf}]+/gu, " ")
      .trim(),
  );

const truncate = (text: string, max: number) =>
  text.length <= max ? text : text.slice(0, max - 1) + "…";

const safeReadFile = (root: string, name: string, maxBytes: number): string | null => {
  try {
    const realRoot = NodeFS.realpathSync(root);
    const fullPath = NodeFS.realpathSync(NodePath.join(root, name));
    // A linked README must not pull in a key or a file from outside the project.
    const inside = NodePath.relative(realRoot, fullPath);
    if (NodePath.isAbsolute(inside)) return null;
    if (inside.split(NodePath.sep).some((part) => part === ".." || SECRET_ENTRY.test(part)))
      return null;
    const stat = NodeFS.statSync(fullPath);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null;
    const fd = NodeFS.openSync(fullPath, "r");
    try {
      const buf = Buffer.alloc(Math.min(stat.size, maxBytes));
      const read = NodeFS.readSync(fd, buf, 0, buf.length, 0);
      return buf.subarray(0, read).toString("utf8");
    } finally {
      NodeFS.closeSync(fd);
    }
  } catch {
    return null;
  }
};

/**
 * Extracts bounded, non-secret repository metadata to ground the hypothesis interview.
 * Returns null on any missing or unreadable path.
 */
export function gatherProjectContext(projectCwd: string): string | null {
  if (!projectCwd.trim()) return null;
  let entries: string[];
  try {
    const stat = NodeFS.statSync(projectCwd);
    if (!stat.isDirectory()) return null;
    entries = NodeFS.readdirSync(projectCwd)
      .filter((name) => !SECRET_ENTRY.test(name))
      .sort()
      .slice(0, MAX_ENTRIES)
      .map((name) => oneLine(name).slice(0, 80));
  } catch {
    return null;
  }
  const parts: string[] = [];
  if (entries.length > 0) {
    parts.push(`Top-level entries: ${entries.join(", ")}`);
  }

  const pkgText = safeReadFile(projectCwd, "package.json", MAX_FILE_BYTES);
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText) as { name?: unknown; scripts?: unknown };
      if (typeof pkg.name === "string" && pkg.name.trim()) {
        parts.push(`package.json name: ${oneLine(pkg.name).slice(0, 80)}`);
      }
      if (pkg.scripts && typeof pkg.scripts === "object" && !Array.isArray(pkg.scripts)) {
        const scripts = Object.entries(pkg.scripts as Record<string, unknown>)
          .slice(0, 12)
          .filter(([, v]) => typeof v === "string")
          .map(([k, v]) => `${oneLine(k).slice(0, 40)}: ${oneLine(String(v)).slice(0, 60)}`);
        if (scripts.length > 0) {
          parts.push(`package.json scripts: ${scripts.join(" | ")}`);
        }
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  const pyprojectText = safeReadFile(projectCwd, "pyproject.toml", 8_000);
  if (pyprojectText) {
    const nameMatch = /^name\s*=\s*["']([^"']{1,80})["']/mu.exec(pyprojectText);
    if (nameMatch?.[1]) parts.push(`pyproject.toml name: ${oneLine(nameMatch[1])}`);
    const scriptLines = pyprojectText
      .match(/^\[project\.scripts\]([\s\S]*?)(?=^\[|(?![\s\S]))/mu)?.[1]
      ?.split("\n")
      .map((line) => oneLine(line).slice(0, 80))
      .filter((line) => line && !line.startsWith("#"))
      .slice(0, 8);
    if (scriptLines?.length) parts.push(`pyproject scripts: ${scriptLines.join(" | ")}`);
  }

  const makefileText = safeReadFile(projectCwd, "Makefile", 8_000);
  if (makefileText) {
    const targets = [...makefileText.matchAll(/^([A-Za-z][A-Za-z0-9_.-]{0,40}):/gmu)]
      .map((m) => m[1])
      .filter((t): t is string => Boolean(t) && t !== "PHONY")
      .slice(0, 10);
    if (targets.length > 0) parts.push(`Makefile targets: ${targets.join(", ")}`);
  }

  const readmeText = safeReadFile(projectCwd, "README.md", 2_000);
  if (readmeText) {
    const excerpt = oneLine(readmeText).slice(0, 400);
    if (excerpt) parts.push(`README excerpt: ${excerpt}`);
  }

  if (parts.length === 0) return null;
  return truncate(parts.join("\n"), MAX_PROJECT_CHARS);
}

/** Formats up to 3 relevant past research memory hits into a compact read-only summary. */
export function formatMemoryContext(hits: ReadonlyArray<ResearchMemoryHit>): string | null {
  if (hits.length === 0) return null;
  const lines = hits.slice(0, 3).map((hit) => {
    const snippet = oneLine(hit.text).slice(0, 180);
    return `- [${hit.kind}] ${oneLine(hit.projectTitle).slice(0, 80)} (${hit.id}): ${snippet}`;
  });
  return truncate(lines.join("\n"), MAX_MEMORY_CHARS);
}
