// @effect-diagnostics nodeBuiltinImport:off globalDate:off - Dedicated offline worker uses SQLite's native online backup.
import * as NodeSqlite from "node:sqlite";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import { blob, copyBytes, sha } from "./importWorker.ts";
import { kinds } from "../../../../../packages/research-workbench-core/src/ledger.ts";
import { schema, tables } from "./schema.ts";
import { checkedPath } from "./localPath.ts";
import type { FileMeta } from "../../../../../packages/research-workbench-core/src/model.ts";

function validate(db: NodeSqlite.DatabaseSync, root: string) {
  if (db.prepare("PRAGMA user_version").get()?.user_version !== 215)
    throw Error("SCHEMA_NEWER_THAN_APP");
  if (
    db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
    db.prepare("PRAGMA foreign_key_check").get()
  )
    throw Error("INVALID_BACKUP");
  for (const f of db.prepare("SELECT sha256 AS sha,bytes AS size FROM rw_artifacts").all())
    copyBytes(root, f as unknown as FileMeta);
}
function digest(file: string) {
  if (NodeFS.lstatSync(file).isSymbolicLink() || !NodeFS.statSync(file).isFile())
    throw Error("INVALID_PATH");
  return sha(NodeFS.readFileSync(file));
}
export function open(root: string) {
  NodeFS.mkdirSync(root, { recursive: true, mode: 0o700 });
  checkedPath(root);
  const file = NodePath.join(root, "review.sqlite");
  if (NodeFS.existsSync(file) && NodeFS.lstatSync(file).isSymbolicLink())
    throw Error("INVALID_PATH");
  const db = new NodeSqlite.DatabaseSync(file);
  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) > 215) {
    db.close();
    throw Error("SCHEMA_NEWER_THAN_APP");
  }
  db.exec(
    "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; BEGIN IMMEDIATE",
  );
  for (const sql of schema) db.exec(sql);
  // Local navigation belongs to the desktop profile, outside the shared research schema.
  db.exec(`CREATE TABLE IF NOT EXISTS rw_last_open (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1),
    project_id TEXT NOT NULL REFERENCES rw_projects(project_id) ON DELETE CASCADE
  ) STRICT`);
  db.exec("PRAGMA user_version=215;COMMIT");
  for (const name of NodeFS.readdirSync(root))
    if (name.startsWith("stage-"))
      NodeFS.renameSync(
        NodePath.join(root, name),
        NodePath.join(root, "orphan-" + NodeCrypto.randomUUID()),
      );
  return db;
}
export function cleanup(root: string, db: NodeSqlite.DatabaseSync, quarantine: boolean) {
  const files = NodePath.join(root, "blobs", "sha256");
  if (!NodeFS.existsSync(files)) return;
  const live = new Set(
    db
      .prepare("SELECT sha256 FROM rw_artifacts")
      .all()
      .map((x) => x.sha256),
  );
  for (const folder of NodeFS.readdirSync(files, { withFileTypes: true })) {
    if (!folder.isDirectory() || !/^[a-f0-9]{2}$/u.test(folder.name)) continue;
    for (const item of NodeFS.readdirSync(NodePath.join(files, folder.name), {
      withFileTypes: true,
    })) {
      if (!item.isFile() || live.has(item.name) || !item.name.startsWith(folder.name)) continue;
      const source = blob(root, item.name);
      if (quarantine)
        NodeFS.renameSync(source, NodePath.join(root, "orphan-" + NodeCrypto.randomUUID()));
      else NodeFS.unlinkSync(source);
    }
  }
}
export async function saveBackup(db: NodeSqlite.DatabaseSync, parent: string, root: string) {
  const out = NodeFS.mkdtempSync(NodePath.join(parent, "ntpo-backup-"));
  try {
    const file = NodePath.join(out, "review.sqlite");
    await NodeSqlite.backup(db, file);
    const blobs: Record<string, string> = {};
    const snap = new NodeSqlite.DatabaseSync(file);
    try {
      // Preserve the portable v215 schema for older desktop readers. Only edit the new copy.
      snap.exec("PRAGMA journal_mode=DELETE; DROP TABLE IF EXISTS rw_last_open");
      for (const row of snap
        .prepare("SELECT sha256 AS sha, bytes AS size FROM rw_artifacts")
        .all()) {
        const meta = row as unknown as FileMeta;
        const data = copyBytes(root, meta);
        NodeFS.writeFileSync(blob(out, meta.sha, true), data, { flag: "wx", flush: true });
        blobs[meta.sha] = sha(data);
      }
      validate(snap, out);
    } finally {
      snap.close();
    }
    NodeFS.writeFileSync(
      NodePath.join(out, "manifest.json"),
      JSON.stringify({ schemaVersion: 215, db: digest(file), blobs }),
      { flag: "wx", flush: true },
    );
    return out;
  } catch (error) {
    NodeFS.rmSync(out, { recursive: true, force: true });
    throw error;
  }
}
export function restoreBackup(db: NodeSqlite.DatabaseSync, source: string, root: string) {
  checkedPath(source);
  const manifest = NodePath.join(source, "manifest.json");
  if (NodeFS.lstatSync(manifest).isSymbolicLink() || NodeFS.statSync(manifest).size > 10000000)
    throw Error("INVALID_BACKUP");
  const spec = JSON.parse(NodeFS.readFileSync(manifest, "utf8")) as {
    schemaVersion: number;
    db: string;
    blobs: Record<string, string>;
  };
  if (spec.schemaVersion !== 215) throw Error("SCHEMA_NEWER_THAN_APP");
  const file = NodePath.join(source, "review.sqlite");
  const tmp = NodeFS.mkdtempSync(NodePath.join(root, "restore-"));
  try {
    const target = NodePath.join(tmp, "review.sqlite");
    if (digest(file) !== spec.db) throw Error("INVALID_BACKUP");
    NodeFS.copyFileSync(file, target);
    if (digest(target) !== spec.db) throw Error("INVALID_BACKUP");
    const snapshot = new NodeSqlite.DatabaseSync(target, { readOnly: true });
    let legacy = false;
    try {
      snapshot.exec("PRAGMA trusted_schema=OFF");
      const actual = snapshot
        .prepare("SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name")
        .all();
      const expected = db
        .prepare("SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name")
        .all()
        .filter((row) => row.name !== "rw_last_open");
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        legacy =
          JSON.stringify(actual) ===
          JSON.stringify(expected.filter((r) => r.name !== "rw_team_events"));
        if (!legacy) throw Error("INVALID_BACKUP");
      }
      for (const row of snapshot
        .prepare("SELECT sha256 AS sha,bytes AS size FROM rw_artifacts")
        .all()) {
        const meta = row as unknown as FileMeta;
        if (spec.blobs[meta.sha] !== meta.sha) throw Error("INVALID_BACKUP");
        NodeFS.writeFileSync(blob(tmp, meta.sha, true), copyBytes(source, meta), { flag: "wx" });
      }
      validate(snapshot, tmp);
      for (const row of snapshot.prepare("SELECT sha256 FROM rw_artifacts").all()) {
        const key = String(row.sha256),
          dest = blob(root, key, true);
        if (!NodeFS.existsSync(dest) || digest(dest) !== key)
          NodeFS.renameSync(blob(tmp, key), dest);
      }
    } finally {
      snapshot.close();
    }
    db.prepare("ATTACH DATABASE ? AS restored").run(target);
    try {
      db.exec("BEGIN IMMEDIATE;PRAGMA defer_foreign_keys=ON");
      const names = db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type='table' AND name GLOB 'rw_*' AND name NOT GLOB 'rw_search_*'",
        )
        .all()
        .map((row) => String(row.name));
      db.exec("UPDATE rw_projects SET deleting=1");
      for (const name of names.toReversed()) db.exec("DELETE FROM main." + name);
      for (const name of names) {
        if (name === "rw_last_open" || (legacy && name === "rw_team_events")) continue;
        const columns = db
          .prepare("PRAGMA main.table_info(" + name + ")")
          .all()
          .map((row) => row.name)
          .join(",");
        db.exec(
          "INSERT INTO main." +
            name +
            " (" +
            columns +
            ") SELECT " +
            columns +
            " FROM restored." +
            name +
            " ORDER BY rowid",
        );
      }
      // Folder grants belong to this device and cannot be imported from a backup.
      db.exec("UPDATE main.rw_projects SET body=json_remove(body,'$.localWatch')");
      // A restore never grants authorship of the source device's historical records.
      const baseline = kinds
        .map((kind) => "SELECT project_id,'" + kind + ":'||id AS ref FROM main." + tables[kind])
        .join(" UNION ALL ");
      db.exec(
        "UPDATE main.rw_projects SET body=json_set(body,'$.restoredRecords',(SELECT json_group_array(ref) FROM (" +
          baseline +
          ") WHERE project_id=rw_projects.project_id))",
      );
      validate(db, root);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    } finally {
      db.exec("DETACH DATABASE restored");
    }
  } finally {
    NodeFS.rmSync(tmp, { recursive: true, force: true });
  }
}
