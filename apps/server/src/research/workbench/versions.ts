import { csvRows, resolve } from "../../../../../packages/research-workbench-core/src/locators.ts";
import type {
  Version,
  Workspace,
  FileMeta,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { excerpt, sourceFile, sourceText } from "./review.ts";
import { sha } from "./importWorker.ts";

// Match immutable CSV references by unique first-column IDs. Never guess when IDs collide.
// Changes to any measurement condition in the referenced row require a fresh review.
function changedRows(root: string, before: FileMeta, after: FileMeta) {
  const previous = csvRows(sourceText(root, before)),
    next = csvRows(sourceText(root, after));
  const header = previous.next().value as string[];
  if (
    !header.length ||
    new Set(header).size !== header.length ||
    JSON.stringify(header) !== JSON.stringify(next.next().value)
  )
    throw Error("KEY_REQUIRED");
  const byId = new Map<string, string>();
  for (const row of next) {
    const key = row[0];
    if (!key || byId.has(key)) throw Error("KEY_REQUIRED");
    byId.set(key, sha(JSON.stringify(row)));
  }
  const seen = new Set<string>(),
    changed = new Set<number>();
  let record = 1;
  for (const row of previous) {
    record++;
    const key = row[0];
    if (!key || seen.has(key)) throw Error("KEY_REQUIRED");
    seen.add(key);
    if (byId.get(key) !== sha(JSON.stringify(row))) changed.add(record);
  }
  return changed;
}
export function affected(root: string, state: Workspace, previous: Version, version: Version) {
  const changed = new Set<string>(),
    tables = new Map<string, Set<number>>();
  for (const c of state.claims.filter((c) => c.version === previous.id)) {
    try {
      if (excerpt(root, version, c.source) !== c.quote) changed.add(c.id);
    } catch {
      changed.add(c.id);
    }
  }
  for (const e of state.evidence.filter((e) => e.version === previous.id)) {
    try {
      const before = sourceFile(previous, e.file),
        after = sourceFile(version, e.file);
      if (before.sha === after.sha && before.encoding === after.encoding) continue;
      if (e.locator.kind === "csv_cell" || e.locator.kind === "csv_rows") {
        const rows = tables.get(e.file) ?? changedRows(root, before, after);
        tables.set(e.file, rows);
        for (let i = e.locator.record; i <= (e.locator.endRecord ?? e.locator.record); i++) {
          if (rows.has(i) || i === 1) {
            changed.add(e.claim);
            break;
          }
        }
      } else if (after.kind === "image" || sha(excerpt(root, version, e)) !== e.digest)
        changed.add(e.claim);
    } catch {
      changed.add(e.claim);
    }
  }
  return [...changed];
}

export function readManifest(root: string, version: Version) {
  const manifest = version.files.find((f) => f.name === "manifest.json");
  if (!manifest) return null;
  const data = JSON.parse(sourceText(root, manifest)) as {
    requestId: string;
    schemaVersion: number;
    conditions?: unknown;
    revision?: number;
    report?: string | { file: string; sha256?: string };
    artifacts?: Array<string | { file: string; sha256?: string }>;
    metrics?: { source: { file: string; record: number; column: number }; value?: number }[];
  };
  if (
    !data ||
    data.schemaVersion !== 1 ||
    typeof data.requestId !== "string" ||
    !data.requestId ||
    (data.artifacts !== undefined && !Array.isArray(data.artifacts)) ||
    (data.metrics !== undefined && !Array.isArray(data.metrics))
  )
    throw Error("INVALID_MANIFEST");
  for (const entry of [...(data.artifacts ?? []), ...(data.report ? [data.report] : [])]) {
    const file = sourceFile(version, typeof entry === "string" ? entry : entry.file);
    if (typeof entry !== "string" && entry.sha256 !== undefined && entry.sha256 !== file.sha)
      throw Error("SOURCE_CHANGED");
  }
  for (const metric of data.metrics ?? []) {
    const { file, record, column } = metric.source;
    const meta = sourceFile(version, file);
    if (meta.kind !== "csv" || record < 2) throw Error("INVALID_MANIFEST");
    const raw = resolve(sourceText(root, meta), { kind: "csv_cell", record, column });
    if (metric.value !== undefined && (!raw.trim() || Number(raw) !== metric.value))
      throw Error("SOURCE_CHANGED");
  }
  return data;
}
