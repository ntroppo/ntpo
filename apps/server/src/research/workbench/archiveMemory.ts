// @effect-diagnostics nodeBuiltinImport:off - Read the offline desktop worker's SQLite archive without opening a writable store.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { ProjectId, type ResearchMemoryHit } from "@ntpo/contracts";
import {
  STABLE_DESKTOP_HOME_DIR_NAME,
  PREVIEW_DESKTOP_HOME_DIR_NAME,
} from "@ntpo/shared/desktopAppServer";
import { NTPO_HOME_DIR_NAME } from "@ntpo/shared/ntpoHome";
import { outline } from "./reportPreview.ts";

// DesktopStatePaths gives each packaged channel a server subdirectory.
// The offline worker in desktop/review.ts always uses the parent ntpo home.
export function desktopArchiveRoot(baseDir: string, dev: boolean) {
  const parent = NodePath.dirname(baseDir);
  const channel =
    !dev &&
    NodePath.basename(parent) === NTPO_HOME_DIR_NAME &&
    [STABLE_DESKTOP_HOME_DIR_NAME, PREVIEW_DESKTOP_HOME_DIR_NAME].includes(
      NodePath.basename(baseDir),
    );
  return NodePath.join(channel ? parent : baseDir, dev ? "review-dev" : "review");
}

// Imports index the project name, then each markdown file in manifest order.
// Use indexed text, never a path supplied by an imported report.
export function archiveSummaries(root: string, add: (hit: ResearchMemoryHit) => void) {
  const path = NodePath.join(root, "review.sqlite");
  try {
    const resolved = NodePath.resolve(path);
    if (
      !NodeFS.existsSync(resolved) ||
      NodeFS.lstatSync(resolved).isSymbolicLink() ||
      NodeFS.realpathSync.native(resolved) !==
        NodePath.join(
          NodeFS.realpathSync.native(NodePath.dirname(resolved)),
          NodePath.basename(resolved),
        ) ||
      !NodeFS.statSync(resolved).isFile()
    )
      return;
    const db = new NodeSqlite.DatabaseSync(path, { readOnly: true });
    try {
      const records =
        db.prepare(`SELECT v.id,v.seq,p.project_id,p.name,v.body ->> '$.created' AS stamp,
        (SELECT count(*) FROM json_each(v.body,'$.files') m WHERE m.value ->> '$.kind'='markdown'
          AND m.key < coalesce((SELECT f.key FROM json_each(v.body,'$.files') f
           WHERE f.value ->> '$.kind'='markdown' AND lower(f.value ->> '$.name')='report.md' LIMIT 1),0)) AS ordinal
        FROM rw_report_versions v JOIN rw_projects p ON p.project_id=v.project_id
        WHERE p.is_sample=0 AND p.deleting=0 AND NOT coalesce(p.body ->> '$.archived',0)`);
      // One read transaction covers both manifest order and its indexed text.
      db.exec("BEGIN");
      const manifests = new Map(
        [...records.iterate()].map((row) => [
          JSON.stringify([row.project_id, row.id]),
          { row, skip: 1 + Number(row.ordinal) },
        ]),
      );
      const markdown = db.prepare(`SELECT project_id, version_id, substr(body,1,65536) AS text
        FROM rw_search WHERE version_id=target_id ORDER BY rowid`);
      for (const item of markdown.iterate()) {
        const manifest = manifests.get(JSON.stringify([item.project_id, item.version_id]));
        if (!manifest || manifest.skip-- !== 0) continue;
        const { row } = manifest;
        const text = item.text;
        if (typeof text !== "string") continue;
        const { summary, headings } = outline(text);
        add({
          kind: "report",
          store: "archive",
          visibility: "personal",
          id: String(row.id),
          projectId: ProjectId.make(String(row.project_id)),
          projectTitle: String(row.name),
          threadId: null,
          runId: null,
          studyId: null,
          reportId: String(row.id),
          version: Number(row.seq),
          recordedAt: String(row.stamp),
          text: [summary, ...headings].filter(Boolean).join(" · ").slice(0, 3000),
        });
      }
    } finally {
      db.close();
    }
  } catch {
    // Unavailable or incompatible archive must not break research ledger reads.
    return;
  }
}
