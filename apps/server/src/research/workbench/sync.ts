// @effect-diagnostics nodeBuiltinImport:off globalDate:off - User-selected local exchange only, inside the SQLite worker.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import type { open } from "./storage.ts";
import {
  check,
  ledger,
  parseEntry,
  profile,
  claimKey,
  type Profile,
  type Entry,
} from "../../../../../packages/research-workbench-core/src/ledger.ts";
import type { Workspace, Peer } from "../../../../../packages/research-workbench-core/src/model.ts";
import { regularRead } from "./importWorker.ts";
type DB = ReturnType<typeof open>;
export function author(root: string, input?: Record<string, unknown>) {
  const file = NodePath.join(root, "review-author.json");
  const prior: Profile = NodeFS.existsSync(file)
    ? profile(JSON.parse(regularRead(file).toString("utf8")))
    : { id: NodeCrypto.randomBytes(16).toString("hex"), name: "연구자", url: "" };
  if (input || !NodeFS.existsSync(file)) {
    const next = input
      ? profile({
          id: prior.id,
          name: String(input.name ?? "").trim(),
          url: String(input.url ?? "").trim(),
        })
      : prior;
    const tmp = file + "." + NodeCrypto.randomUUID();
    NodeFS.writeFileSync(tmp, JSON.stringify(next), { mode: 0o600, flag: "wx", flush: true });
    NodeFS.renameSync(tmp, file);
    return next;
  }
  return prior;
}
function folder(root: string, write: boolean) {
  let dir = NodePath.resolve(root);
  for (const part of ["", ".ntpo", "review", "events"]) {
    dir = NodePath.join(dir, part);
    if (write && part && !NodeFS.existsSync(dir)) NodeFS.mkdirSync(dir, { mode: 0o700 });
    if (!NodeFS.lstatSync(dir).isDirectory() || NodeFS.realpathSync.native(dir) !== dir)
      throw Error("INVALID_PATH");
  }
  return dir;
}
function read(dir: string, project: string) {
  const entries = new Map<string, Entry>();
  let bytes = 0;
  for (const file of NodeFS.readdirSync(dir).sort()) {
    if (!file.endsWith(".jsonl")) continue;
    check(/^[0-9a-f]{32}-[0-9]{8}\.jsonl$/u.test(file));
    const path = NodePath.join(dir, file);
    const stat = NodeFS.lstatSync(path);
    check(stat.isFile() && stat.nlink === 1 && (bytes += stat.size) <= 32 * 1024 * 1024);
    const body = new TextDecoder("utf-8", { fatal: true }).decode(regularRead(path));
    check(!body || body.endsWith("\n"));
    for (const line of body.trimEnd().split("\n")) {
      if (!line) continue;
      const event = parseEntry(line, project);
      check(file.startsWith(event.actor.id + "-"));
      entries.set(event.id, event);
      check(entries.size <= 50000);
    }
  }
  return { entries, bytes };
}
export function publish(s: Workspace, root: string, actor: Profile) {
  const dir = folder(root, true);
  const { entries, bytes } = read(dir, s.project.id);
  const seen = new Set(
    [...entries.values()]
      .filter((e) => e.actor.id === actor.id)
      .map((e) => JSON.stringify([e.kind, e.record.id])),
  );
  const baseline = new Set(s.project.restoredRecords ?? []);
  const rows = ledger(s, actor).filter(
    (e) =>
      !baseline.has(e.kind + ":" + e.record.id) && !seen.has(JSON.stringify([e.kind, e.record.id])),
  );
  check(rows.length + entries.size <= 50000);
  if (!rows.length) return 0;
  const file = NodePath.join(
    dir,
    actor.id + "-" + new Date().toISOString().slice(0, 10).replaceAll("-", "") + ".jsonl",
  );
  const lines = rows.map((e) => JSON.stringify(e) + "\n");
  check(lines.every((l) => l.length <= 1024 * 1024));
  const body = lines.join("");
  check(Buffer.byteLength(body) + bytes <= 32 * 1024 * 1024);
  const fd = NodeFS.openSync(
    file,
    NodeFS.constants.O_CREAT |
      NodeFS.constants.O_APPEND |
      NodeFS.constants.O_WRONLY |
      (NodeFS.constants.O_NOFOLLOW ?? 0),
    0o600,
  );
  try {
    const st = NodeFS.fstatSync(fd);
    check(st.isFile() && st.nlink === 1 && NodeFS.realpathSync.native(file) === file);
    NodeFS.writeFileSync(fd, body);
    NodeFS.fsyncSync(fd);
  } finally {
    NodeFS.closeSync(fd);
  }
  return rows.length;
}
export function receive(db: DB, s: Workspace, root: string, actor: Profile) {
  const { entries: all } = read(folder(root, false), s.project.id);
  const insert = db.prepare(
    "INSERT OR IGNORE INTO rw_team_events(project_id,id,body) VALUES (?,?,?)",
  );
  const claims = new Map<string, string>();
  for (const c of s.claims) {
    const k = c.version + ":" + claimKey(c);
    claims.set(k, claims.has(k) ? "" : c.id);
  }
  const versions = new Map(s.versions.map((v) => [v.hash, v.id]));
  let count = 0;
  for (const e of all.values()) {
    if (e.actor.id === actor.id) continue;
    const version = versions.get(e.version);
    if (!version) throw Error("SOURCE_CHANGED");
    const targetVersion = e.claimVersion ? versions.get(e.claimVersion) : version;
    if (!targetVersion) throw Error("SOURCE_CHANGED");
    const claim = claims.get(targetVersion + ":" + e.claim) ?? "";
    if (e.claim && !claim) throw Error("UNMATCHED_CLAIM");
    const r = e.record;
    const kind =
      e.kind === "decisions" ? String(r.status) : e.kind === "replies" ? String(r.kind) : e.kind;
    const peer: Peer = {
      id: e.id,
      actor: e.actor.id,
      name: e.actor.name,
      url: e.actor.url,
      version: targetVersion,
      claim,
      kind,
      created: String(r.created ?? ""),
      text: String(
        r[
          {
            decisions: "reason",
            replies: "body",
            questions: "body",
            claims: "text",
            checkpoints: "name",
            evidence: "excerpt",
          }[e.kind]
        ],
      ),
      resolved: false,
    };
    count += Number(insert.run(s.project.id, e.id, JSON.stringify({ ...peer, event: e })).changes);
  }
  return count;
}
export function peers(db: DB, id?: string) {
  const rows = db
    .prepare(
      "SELECT project_id,json_remove(body,'$.event') as summary FROM rw_team_events" +
        (id ? " WHERE project_id=?" : "") +
        " ORDER BY rowid",
    )
    .all(...(id ? [id] : []));
  const latest = new Map<string, Peer & { project: string }>();
  for (const row of rows) {
    const peer = JSON.parse(String(row.summary)) as Peer;
    const key = ["supported", "needs_evidence", "rejected"].includes(peer.kind)
      ? JSON.stringify([row.project_id, peer.actor, peer.version, peer.claim])
      : peer.id;
    const prev = latest.get(key);
    if (!prev || prev.created <= peer.created)
      latest.set(key, { ...peer, project: String(row.project_id) });
  }
  return [...latest.values()];
}
