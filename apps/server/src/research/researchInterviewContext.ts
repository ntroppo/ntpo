// @effect-diagnostics nodeBuiltinImport:off - Bounded synchronous read-only inspection of top-level project manifests.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { ResearchMemoryHit } from "@ntpo/contracts";

const MAX_PROJECT_CHARS = 1800;
const MAX_MEMORY_CHARS = 800;
const MAX_ENTRIES = 25;

const SECRET_ENTRY =
  /^(?:\.env(?:\..+)?|.*\.pem|.*\.key|id_rsa.*|credentials.*|secrets?.*|\.npmrc|\.pypirc|\.git|node_modules)$/iu;

const truncate = (text: string, max: number) =>
  text.length <= max ? text : text.slice(0, max - 1) + "…";

const safeReadFile = (fullPath: string, maxBytes: number): string | null => {
  try {
    const stat = NodeFS.statSync(fullPath);
    if (!stat.isFile() || stat.size > 256_000) return null;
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
      .slice(0, MAX_ENTRIES);
  } catch {
    return null;
  }
  const parts: string[] = [];
  if (entries.length > 0) {
    parts.push(`Top-level entries: ${entries.join(", ")}`);
  }

  const pkgText = safeReadFile(NodePath.join(projectCwd, "package.json"), 16_000);
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText) as { name?: unknown; scripts?: unknown };
      if (typeof pkg.name === "string" && pkg.name.trim()) {
        parts.push(`package.json name: ${pkg.name.trim().slice(0, 80)}`);
      }
      if (pkg.scripts && typeof pkg.scripts === "object" && !Array.isArray(pkg.scripts)) {
        const scripts = Object.entries(pkg.scripts as Record<string, unknown>)
          .slice(0, 12)
          .filter(([, v]) => typeof v === "string")
          .map(([k, v]) => `${k}: ${String(v).replace(/\s+/gu, " ").trim().slice(0, 60)}`);
        if (scripts.length > 0) {
          parts.push(`package.json scripts: ${scripts.join(" | ")}`);
        }
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  const pyprojectText = safeReadFile(NodePath.join(projectCwd, "pyproject.toml"), 8_000);
  if (pyprojectText) {
    const nameMatch = /^name\s*=\s*["']([^"']{1,80})["']/mu.exec(pyprojectText);
    if (nameMatch?.[1]) parts.push(`pyproject.toml name: ${nameMatch[1]}`);
    const scriptLines = pyprojectText
      .match(/^\[project\.scripts\]([\s\S]*?)(?=^\[|$)/mu)?.[1]
      ?.split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .slice(0, 8);
    if (scriptLines?.length) parts.push(`pyproject scripts: ${scriptLines.join(" | ")}`);
  }

  const makefileText = safeReadFile(NodePath.join(projectCwd, "Makefile"), 8_000);
  if (makefileText) {
    const targets = [...makefileText.matchAll(/^([A-Za-z][A-Za-z0-9_.-]{0,40}):/gmu)]
      .map((m) => m[1])
      .filter((t): t is string => Boolean(t) && t !== "PHONY")
      .slice(0, 10);
    if (targets.length > 0) parts.push(`Makefile targets: ${targets.join(", ")}`);
  }

  const readmeText = safeReadFile(NodePath.join(projectCwd, "README.md"), 2_000);
  if (readmeText) {
    const excerpt = readmeText.replace(/\s+/gu, " ").trim().slice(0, 400);
    if (excerpt) parts.push(`README excerpt: ${excerpt}`);
  }

  if (parts.length === 0) return null;
  return truncate(parts.join("\n"), MAX_PROJECT_CHARS);
}

/** Formats up to 3 relevant past research memory hits into a compact read-only summary. */
export function formatMemoryContext(hits: ReadonlyArray<ResearchMemoryHit>): string | null {
  if (hits.length === 0) return null;
  const lines = hits.slice(0, 3).map((hit) => {
    const snippet = hit.text.replace(/\s+/gu, " ").trim().slice(0, 180);
    return `- [${hit.kind}] ${hit.projectTitle} (${hit.id}): ${snippet}`;
  });
  return truncate(lines.join("\n"), MAX_MEMORY_CHARS);
}
