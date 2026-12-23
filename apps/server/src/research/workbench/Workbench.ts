import {
  emptyResume,
  type PassageNote,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { relatedProjects } from "./decisionLinks.ts";
// @effect-diagnostics nodeBuiltinImport:off globalDate:off - Local-only SQLite worker with a serialized command queue.
import {
  span,
  resolve,
  statisticsStudy,
  statisticsPrefix,
} from "../../../../../packages/research-workbench-core/src/index.ts";
import * as NodeCrypto from "node:crypto";

import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import {
  Imports,
  tableBrief,
  document,
  hash,
  sha,
  decode,
  copyBytes,
  regularRead,
} from "./importWorker.ts";
import { author, peers, publish, receive } from "./sync.ts";
import {
  watchFingerprint,
  validWatchBookmark,
} from "../../../../../packages/research-workbench-core/src/watch.ts";
import { overview } from "./overview.ts";
import { parseNodes } from "../../../../../packages/research-workbench-core/src/loop.ts";
import { affected, readManifest } from "./versions.ts";
import { tables } from "./schema.ts";
import { open, saveBackup, restoreBackup, cleanup } from "./storage.ts";
import { reportPreview } from "./reportPreview.ts";
import {
  review,
  field,
  find,
  sourceFile,
  sourceText,
  excerpt,
  handoff,
  hiddenColumns,
  type Add,
} from "./review.ts";
import type {
  Workspace,
  Project,
  Command,
  RecordSet,
  Version,
  Response,
  Preview,
  Home,
  Resume,
  Source,
} from "../../../../../packages/research-workbench-core/src/model.ts";

import { packetPreview, validatedReply, packetHtml } from "./packets.ts";
import {
  exportPlan,
  parseResponse,
} from "../../../../../packages/research-workbench-core/src/handoff.ts";
const now = () => new Date().toISOString();
function parse<T>(row: { body?: unknown }): T {
  return JSON.parse(String(row.body)) as T;
}
export type Access = {
  paths?: string[];
  remote?: Preview["remote"];
  localWatch?: Preview["localWatch"];
  destination?: string;
  copy?: (text: string) => void;
  build?: string;
  os?: string;
};
const events: Record<string, string> = {
  "imports.commit": "import_confirmed",
  "evidence.resolve": "evidence_opened",
  "claims.decide": "decision_saved",
  "handoffs.copy": "handoff_copied",
  "plans.export": "plan_exported",
  "plans.linkResult": "result_linked",
};
function planRequest(state: Workspace, id: unknown, confirmed: unknown) {
  const plan = find(state.plans, id);
  const question = find(state.questions, plan.question);
  if (plan.status !== "ready") throw Error("INCOMPLETE_PLAN");
  if (
    (state.versions.some(
      (v) => v.seq > find(state.versions, plan.version).seq && v.changed?.includes(question.claim),
    ) ||
      state.replies.some(
        (r) => r.question === question.id && r.kind === "counter" && !question.resolution,
      )) &&
    confirmed !== true
  )
    throw Error("SOURCE_CHANGED");
  return exportPlan(
    plan.id,
    plan.revision,
    plan.design.question?.trim() || question.body,
    plan.sourceIds,
    plan.design,
    state.project.sample,
  );
}
export class Workbench {
  readonly root: string;
  readonly db: ReturnType<typeof open>;
  readonly imports = new Imports();
  pilot: string | null = null;
  lastTask: string | null = null;
  constructor(root: string) {
    this.root = root;
    this.db = open(root);
    cleanup(root, this.db, true);
  }
  project(id: string) {
    const row = this.db.prepare("SELECT body FROM rw_projects WHERE project_id=?").get(id);
    return row ? parse<Project>(row) : null;
  }
  records(id: string) {
    const result = Object.fromEntries(
      Object.entries(tables).map(([key, table]) => [
        key,
        this.db
          .prepare("SELECT body FROM " + table + " WHERE project_id=? ORDER BY rowid")
          .all(id)
          .map((row) => parse(row)),
      ]),
    );
    return result as unknown as RecordSet;
  }
  load(id: string): Workspace {
    const project = this.project(id);
    if (!project) throw Error("CROSS_PROJECT_REF");
    const resume = this.db
      .prepare("SELECT body FROM rw_workspace_resume WHERE project_id=?")
      .get(id);
    const saved = resume ? parse<Resume & { passages?: PassageNote[] }>(resume) : null;
    const passages = saved?.passages;
    if (saved) delete saved.passages;
    return {
      ...(passages ? { passages } : {}),
      project,
      peers: peers(this.db, id),
      ...this.records(id),
      resume: saved,
    };
  }
  home(): Home[] {
    return overview(this.db);
  }
  async call(command: Command, access: Access = {}): Promise<Response<unknown>> {
    const { projectId: p, method: m, input: i, requestId: r, expectedRevision: revision } = command;
    const started = Date.now();
    try {
      if (
        typeof p !== "string" ||
        !p ||
        typeof r !== "string" ||
        !r ||
        !Number.isSafeInteger(revision) ||
        !i
      )
        throw Error("INVALID_COMMAND");
      const ok = (data: unknown, rev = revision) => ({ ok: true as const, data, revision: rev });
      const db = this.db;
      if (m === "packets.resolve") {
        const { projectId } = parseResponse(i.text);
        const project = this.project(projectId);
        if (!project) throw Error("INVALID_PACKET");
        validatedReply(this.load(projectId), i.text);
        return ok({ projectId, revision: project.revision });
      }
      if (m === "packets.preview") return ok(packetPreview(this.load(p), i));
      if (m === "sync.profile") {
        if (
          i.savedOnly === true &&
          !NodeFS.existsSync(NodePath.join(this.root, "review-author.json"))
        )
          return ok(null);
        return ok(author(this.root, i.save === true ? i : undefined));
      }
      if (m === "watch.list") {
        return ok(
          db
            .prepare(
              "SELECT body FROM rw_projects WHERE json_extract(body,'$.localWatch') IS NOT NULL",
            )
            .all()
            .map((row) => parse<Project>(row))
            .filter((project) => !project.archived && !project.sample),
        );
      }
      if (
        access.localWatch &&
        (!validWatchBookmark(access.localWatch) || !NodePath.isAbsolute(access.localWatch.dir))
      )
        throw Error("INVALID_PATH");
      if (m === "projects.home") return ok(this.home());
      if (m === "projects.lastOpen") {
        const id = db
          .prepare("SELECT project_id FROM rw_last_open WHERE singleton=1")
          .get()?.project_id;
        const last = typeof id === "string" ? this.project(id) : null;
        return ok(last && !last.archived ? last.id : null);
      }
      if (m === "projects.remember") {
        const current = this.project(p);
        if (p !== "home" && !current) throw Error("CROSS_PROJECT_REF");
        if (!current || current.archived) db.exec("DELETE FROM rw_last_open");
        else db.prepare("INSERT OR REPLACE INTO rw_last_open VALUES(1,?)").run(p);
        return ok(true);
      }
      if (m === "storage.stats")
        return ok({
          root: this.root,
          free: NodeFS.statfsSync(this.root).bavail * NodeFS.statfsSync(this.root).bsize,
          used: db.prepare("SELECT coalesce(sum(bytes),0) AS n FROM rw_artifacts").get()?.n,
          consent: !!this.pilot,
          lastTask: this.lastTask?.slice(0, 10) ?? null,
        });
      if (m === "storage.pilot") {
        if (i.enabled === true) {
          const task = String(i.task ?? "").trim();
          if (task && !/^[a-zA-Z0-9_-]{1,40}$/u.test(task)) throw Error("INVALID_TASK");
          this.pilot = sha("ntpo.pilot.v1:" + (task || NodeCrypto.randomUUID()));
          this.lastTask = this.pilot;
        } else this.pilot = null;
        return ok(!!this.pilot);
      }
      if (m === "pilot.export") {
        if (!this.lastTask || !access.destination) throw Error("INVALID_TASK");
        const path = NodePath.join(this.root, "pilot.jsonl");
        const rows = [];
        if (NodeFS.existsSync(path)) {
          for (const line of regularRead(path).toString("utf8").split("\n")) {
            if (!line) continue;
            const { task, event, utc, code, ms } = JSON.parse(line);
            if (task !== this.lastTask) continue;
            if (
              !Object.values(events).includes(event) ||
              code !== "ok" ||
              !Number.isSafeInteger(ms) ||
              ms < 0 ||
              typeof utc !== "string" ||
              new Date(utc).toISOString() !== utc
            )
              throw Error("INVALID_DATA");
            rows.push({ task, event, utc, code, ms });
          }
        }
        NodeFS.writeFileSync(access.destination, JSON.stringify(rows, null, 2), {
          flag: "wx",
          mode: 0o600,
          flush: true,
        });
        return ok(rows.length);
      }
      if (m === "storage.cleanup") {
        cleanup(this.root, db, false);
        return ok(true);
      }
      if (m === "storage.backup" && access.destination)
        return ok(await saveBackup(db, access.destination, this.root));
      if (m === "storage.restore" && access.destination) {
        restoreBackup(db, access.destination, this.root);
        this.imports.pending.clear();
        return ok(true);
      }
      if (m === "diagnostics.export") {
        const content = JSON.stringify(
          {
            version: 1,
            build: access.build ?? "dev",
            os: access.os ?? "unknown",
            schema: 215,
            projects: this.home().length,
          },
          null,
          2,
        );
        if (access.destination) NodeFS.writeFileSync(access.destination, content, { flag: "wx" });
        return ok(content);
      }
      if (m === "imports.cancel") {
        this.imports.pending.clear();
        return ok(true);
      }
      if (m === "imports.preview") {
        const preview = this.imports.preview(p, access.paths ?? [], i);
        if (access.localWatch) {
          if (preview.sample || !access.paths?.length || !access.localWatch.dismissedFingerprint)
            throw Error("INVALID_PATH");
          const { dir, dismissedFingerprint } = access.localWatch;
          const files = access.paths.map((path) => {
            const { size, mtimeMs } = NodeFS.lstatSync(path);
            const name = NodePath.relative(dir, path).split(NodePath.sep).join("/");
            return { name, size, mtimeMs };
          });
          if (sha(watchFingerprint(files)) !== dismissedFingerprint) {
            this.imports.pending.delete(preview.id);
            throw Error("SOURCE_CHANGED");
          }
          preview.localWatch = access.localWatch;
        }
        if (access.remote) preview.remote = access.remote;
        const duplicate = db
          .prepare("SELECT id FROM rw_report_versions WHERE project_id=? AND bundle_sha256=?")
          .get(p, preview.hash);
        if (duplicate) preview.duplicate = String(duplicate.id);
        return ok(preview);
      }
      if (m === "projects.resume") return ok(this.load(p));
      if (m === "reports.search") {
        const q = field(i, "query", 200);
        return ok(
          db
            .prepare(
              "SELECT project_id AS projectId,CASE WHEN target_id LIKE 'csv:%' THEN '' ELSE snippet(rw_search,3,'','','…',14) END AS snippet FROM rw_search WHERE rw_search MATCH ? AND version_id=(SELECT id FROM rw_report_versions WHERE project_id=rw_search.project_id ORDER BY seq DESC LIMIT 1) LIMIT 200",
            )
            .all('"' + q.replaceAll('"', '""') + '"*'),
        );
      }
      const project = this.project(p);
      if (m === "search") {
        if (!project || (project.archived && !i.archived)) throw Error("CROSS_PROJECT_REF");
        const q = field(i, "query", 200);
        const latest = String(
          db
            .prepare(
              "SELECT id FROM rw_report_versions WHERE project_id=? ORDER BY seq DESC LIMIT 1",
            )
            .get(p)?.id ?? "",
        );
        const ids = db
          .prepare(
            "SELECT version_id,target_id,CASE WHEN target_id LIKE 'csv:%' THEN '표에서 검색어 발견' ELSE snippet(rw_search,3,'[',']','…',14) END AS snippet FROM rw_search WHERE project_id=? AND (?=1 OR version_id=?) AND rw_search MATCH ? LIMIT 80",
          )
          .all(p, i.history ? 1 : 0, latest, '"' + q.replaceAll('"', '""') + '"*');
        return ok(ids);
      }
      if (m === "report.export") {
        if (
          !access.destination ||
          !/\.md$/iu.test(access.destination) ||
          typeof i.text !== "string" ||
          Buffer.byteLength(i.text) > 16 * 1024 * 1024
        )
          throw Error("INVALID_FILE");
        NodeFS.writeFileSync(access.destination, i.text, { flag: "wx", mode: 0o600 });
        return ok(true);
      }
      if (m === "report.view") {
        const version = find(this.load(p).versions, i.version);
        const attachment = version.files.find(
          (f) => f.kind === "json" && f.name === "ntpo-ui.json",
        );
        // An agent may add a view to an immutable report without reimporting evidence.
        // Resolve only the current version's digest, never a path from the document.
        const limit = 16384;
        if (attachment)
          return ok(attachment.size <= limit ? document(this.root, attachment).text : null);
        if (!/^[a-f0-9]{64}$/u.test(version.hash)) return ok(null);
        const path = NodePath.join(this.root, "views", version.hash + ".json");
        try {
          if (NodeFS.lstatSync(path).size <= limit) return ok(regularRead(path).toString("utf8"));
        } catch {
          /* Optional views never block access to the report. */
        }
        return ok(null);
      }
      if (m === "table.brief") {
        const file = sourceFile(find(this.load(p).versions, i.version), String(i.file));
        return ok(
          tableBrief(
            this.root,
            file,
            Array.isArray(i.hidden) ? i.hidden : [],
            typeof i.flagColumn === "number" && Number.isInteger(i.flagColumn) ? i.flagColumn : -1,
          ),
        );
      }
      if (m === "reports.preview") {
        const state = this.load(p);
        const latest = state.versions.toSorted((a, b) => b.seq - a.seq)[0];
        return ok(
          latest
            ? {
                ...reportPreview(this.root, latest, state.resume?.hidden),
                ...relatedProjects(db, p, latest.id),
              }
            : { summary: "", headings: [], files: [] },
        );
      }
      if (m === "document" || m === "evidence.resolve") {
        const state = this.load(p);
        if (m === "document")
          return ok(
            document(this.root, sourceFile(find(state.versions, i.version), String(i.file))),
          );
        const e = find(state.evidence, i.id);
        const text = excerpt(this.root, find(state.versions, e.version), e);
        if (sha(text) !== e.digest) throw Error("EVIDENCE_CORRUPTED");
        this.log(m, started);
        return ok({ text, source: e });
      }
      if (m === "handoffs.preview") return ok(handoff(this.load(p), i));
      const digest = hash([p, m, i, revision, ...(access.localWatch ? [access.localWatch] : [])]);
      const prior = db
        .prepare("SELECT input_sha256,response_json FROM rw_idempotency WHERE request_id=?")
        .get(r);
      if (prior) {
        if (prior.input_sha256 !== digest) throw Error("IDEMPOTENCY_CONFLICT");
        return JSON.parse(String(prior.response_json)) as Response<unknown>;
      }
      if (!project && m !== "imports.commit") throw Error("CROSS_PROJECT_REF");
      if ((project?.revision ?? 0) !== revision) throw Error("REVISION_CONFLICT");
      if (project?.archived && !["projects.update", "projects.delete"].includes(m))
        throw Error("ARCHIVED");
      if (m === "plans.draft") {
        if (!project?.linkedProjectId || !project.linkedEnvironmentId || project.sample)
          throw Error("CROSS_PROJECT_REF");
        return ok(planRequest(this.load(p), i.plan, i.confirmed));
      }
      if (m === "sync.export" && access.destination)
        return ok(publish(this.load(p), access.destination, author(this.root)));
      const handle = m === "imports.commit" ? field(i, "handle") : null;
      const imported = handle ? this.imports.checked(p, handle).preview : null;
      const created: string[] = [];
      db.exec("BEGIN IMMEDIATE");
      try {
        if ((this.project(p)?.revision ?? 0) !== revision) throw Error("REVISION_CONFLICT");
        if (m === "projects.delete" && project) {
          if (i.name !== project.name) throw Error("NAME_MISMATCH");
          db.prepare("UPDATE rw_projects SET deleting=1 WHERE project_id=?").run(p);
          db.prepare("DELETE FROM rw_search WHERE project_id=?").run(p);
          db.prepare("DELETE FROM rw_projects WHERE project_id=?").run(p);
          db.exec(
            "DELETE FROM rw_artifacts WHERE sha256 NOT IN (SELECT sha256 FROM rw_version_artifacts);COMMIT",
          );
          try {
            cleanup(this.root, db, false);
            return ok(true);
          } catch {
            return ok("CLEANUP_PENDING");
          }
        }
        const stamp = now();
        let meta =
          project ??
          ({
            id: p,
            name: field(i, "name", 80),
            goal: "",
            phase: "explore",
            due: "",
            primary: false,
            priority: 0,
            sample: !!imported?.sample,
            archived: false,
            revision: 0,
            created: stamp,
            updated: stamp,
          } satisfies Project);
        if (m === "projects.link" || (imported && i.linkedProjectId !== undefined)) {
          if (meta.sample) throw Error("SAMPLE_BOUNDARY");
          const linkedProjectId = field(i, "linkedProjectId", 256);
          const linkedEnvironmentId =
            i.linkedEnvironmentId === undefined ? undefined : field(i, "linkedEnvironmentId", 256);
          const linkedStudyId =
            i.linkedStudyId === undefined ? undefined : field(i, "linkedStudyId", 256);
          const linkedReportId =
            i.linkedReportId === undefined ? undefined : field(i, "linkedReportId", 256);
          if (linkedReportId && linkedStudyId) throw Error("CROSS_PROJECT_REF");
          if (
            meta.linkedProjectId &&
            (meta.linkedProjectId !== linkedProjectId ||
              meta.linkedEnvironmentId !== linkedEnvironmentId ||
              meta.linkedStudyId !== linkedStudyId ||
              meta.linkedReportId !== linkedReportId)
          )
            throw Error("CROSS_PROJECT_REF");
          const collision = db
            .prepare(`SELECT 1 FROM rw_projects WHERE project_id<>? AND json_extract(body,'$.linkedProjectId')=?
            AND json_extract(body,'$.linkedEnvironmentId') IS ?
            AND json_extract(body,'$.linkedStudyId') IS ?
            AND json_extract(body,'$.linkedReportId') IS ? LIMIT 1`)
            .get(
              p,
              linkedProjectId,
              linkedEnvironmentId ?? null,
              linkedStudyId ?? null,
              linkedReportId ?? null,
            );
          if (collision) throw Error("CROSS_PROJECT_REF");
          meta = {
            ...meta,
            linkedProjectId,
            ...(linkedEnvironmentId ? { linkedEnvironmentId } : {}),
            ...(linkedReportId ? { linkedReportId } : {}),
            ...(linkedStudyId ? { linkedStudyId } : {}),
          };
        }
        if (m === "projects.ackDiff") {
          const current = this.load(p).versions.at(-1);
          if (!current?.changed?.length || current.id !== i.version) throw Error("SOURCE_CHANGED");
          meta = { ...meta, acknowledgedVersion: current.id };
        }
        if (m === "projects.stages") {
          const stages = parseNodes(i.stages);
          if (!stages) throw Error("INVALID_STAGES");
          meta = { ...meta, stages };
        }
        if (m === "projects.update") {
          meta = {
            ...meta,
            name: field(i, "name", 80),
            goal: String(i.goal ?? ""),
            phase: i.phase as Project["phase"],
            due: String(i.due ?? ""),
            primary: i.primary === true,
            priority: Number(i.priority) || 0,
            archived: i.archived === true,
          };
        }
        if (!project && !p.startsWith(meta.sample ? "sample-" : "prj-"))
          throw Error("INVALID_PROJECT");
        if (imported && meta.sample !== imported.sample) throw Error("SAMPLE_BOUNDARY");
        if (m === "watch.save") {
          if (!access.localWatch || meta.sample) throw Error("INVALID_PATH");
          meta = { ...meta, localWatch: access.localWatch };
        }
        if (m === "watch.unbind") delete meta.localWatch;
        if (imported?.localWatch) meta = { ...meta, localWatch: imported.localWatch };
        if (imported?.remote) meta = { ...meta, remote: imported.remote };
        const committed = handle
          ? this.imports.commit(this.root, p, handle, (sha, path) => {
              if (!db.prepare("SELECT 1 FROM rw_artifacts WHERE sha256=?").get(sha))
                created.push(path);
            })
          : null;
        meta = { ...meta, updated: stamp, revision: revision + 1 };
        db.prepare(
          "INSERT INTO rw_projects(project_id,body) VALUES(?,?) ON CONFLICT(project_id) DO UPDATE SET body=excluded.body",
        ).run(p, JSON.stringify(meta));
        const data = this.mutate(meta, m, i, access, committed);
        const response = ok(data, meta.revision);
        db.prepare("INSERT INTO rw_idempotency VALUES(?,?,?,?,?,?)").run(
          r,
          p,
          m,
          digest,
          JSON.stringify(response),
          stamp,
        );
        db.exec("COMMIT");
        if (m === "watch.save" || m === "watch.unbind" || m === "imports.commit") {
          for (const [key, item] of this.imports.pending)
            if (item.project === p && item.preview.localWatch) this.imports.pending.delete(key);
        }
        this.log(m, started);
        return response;
      } catch (error) {
        if (db.isTransaction) {
          try {
            for (const path of created) NodeFS.unlinkSync(path);
          } finally {
            db.exec("ROLLBACK");
          }
        }
        throw error;
      }
    } catch (error) {
      const raw = error instanceof Error ? error.message : "INVALID_DATA";
      const readFailed =
        m === "imports.preview" &&
        error instanceof Error &&
        "code" in error &&
        ["ENOENT", "EACCES", "EPERM", "EIO", "ENOTDIR"].includes(String(error.code));
      const code = readFailed
        ? "READ_FAILED"
        : raw.includes("ENOSPC") || raw.includes("database or disk is full")
          ? "STORE_FULL"
          : /^[A-Z_]+$/u.test(raw)
            ? raw
            : "INVALID_DATA";
      return {
        ok: false,
        code,
        message: code,
        retryable: ["STORE_FULL", "REVISION_CONFLICT", "SOURCE_CHANGED", "READ_FAILED"].includes(
          code,
        ),
      };
    }
  }
  log(method: string, started: number) {
    if (this.pilot && events[method])
      try {
        NodeFS.appendFileSync(
          NodePath.join(this.root, "pilot.jsonl"),
          JSON.stringify({
            event: events[method],
            task: this.pilot,
            utc: now(),
            code: "ok",
            ms: Math.max(0, Date.now() - started),
          }) + "\n",
          { mode: 0o600 },
        );
      } catch {
        this.pilot = null;
      }
  }
  mutate(
    project: Project,
    method: string,
    i: Record<string, unknown>,
    access: Access,
    preview: Preview | null,
  ) {
    const p = project.id,
      db = this.db,
      state = this.load(p),
      stamp = now();
    const index = (version: string, id: string, body: string) =>
      db.prepare("INSERT INTO rw_search VALUES(?,?,?,?)").run(p, version, id, body);
    const add: Add = (key, record) => {
      db.prepare("INSERT INTO " + tables[key] + "(project_id,id,body) VALUES(?,?,?)").run(
        p,
        record.id,
        JSON.stringify(record),
      );
      if ("quote" in record) index(record.version, record.id, record.quote + " " + record.text);
      if ("reason" in record)
        index(record.version, record.claim, record.reason + " " + record.scope);
      if ("locator" in record)
        db.prepare("INSERT INTO rw_claim_evidence VALUES(?,?,?,?)").run(
          p,
          record.claim,
          record.id,
          record.role,
        );
      if ("results" in record && "metrics" in record && Array.isArray(record.metrics))
        for (const metric of record.metrics) {
          const id = NodeCrypto.randomUUID();
          db.prepare("INSERT INTO rw_metrics(project_id,id,body) VALUES(?,?,?)").run(
            p,
            id,
            JSON.stringify({ ...metric, id, version: record.version }),
          );
        }
    };
    if (method === "sync.import" && access.destination)
      return receive(db, state, access.destination, author(this.root));
    if (method === "sync.resolve") {
      const peer = find(state.peers ?? [], i.id);
      if (peer.claim !== i.claim || peer.version !== i.version) throw Error("CROSS_PROJECT_REF");
      db.prepare(
        "UPDATE rw_team_events SET body=json_set(body,'$.resolved',json('true')) WHERE project_id=? AND id=?",
      ).run(p, peer.id);
      return true;
    }
    if (preview) {
      const previous = state.versions.at(-1);
      if (state.versions.some((v) => v.hash === preview.hash)) throw Error("DUPLICATE_VERSION");
      const id = NodeCrypto.randomUUID();
      if (!previous)
        db.prepare("INSERT INTO rw_reports(project_id,id,body) VALUES(?,?,?)").run(
          p,
          id,
          JSON.stringify({ id }),
        );
      const version: Version = {
        id,
        files: preview.files,
        created: stamp,
        parent: previous?.id ?? null,
        hash: preview.hash,
        seq: state.versions.length + 1,
      };
      if (project.linkedProjectId) readManifest(this.root, version);
      version.changed = previous ? affected(this.root, state, previous, version) : [];
      add("versions", version);
      index(id, id, project.name);
      for (const f of version.files) {
        db.prepare("INSERT OR IGNORE INTO rw_artifacts VALUES(?,?,?)").run(f.sha, f.size, f.mime);
        db.prepare("INSERT INTO rw_version_artifacts VALUES(?,?,?,?)").run(p, id, f.name, f.sha);
        if (f.kind === "markdown" || f.kind === "csv")
          index(
            id,
            f.kind === "csv" ? "csv:" + f.name : id,
            decode(copyBytes(this.root, f), f.encoding),
          );
      }
      if (preview.sample && p.startsWith(statisticsPrefix)) {
        const example = statisticsStudy(version.seq);
        const start = example.text.indexOf(example.claim);
        const claim = review(
          this.root,
          this.load(p),
          "claims.create",
          {
            version: id,
            kind: "comparison",
            text: example.claim,
            source: {
              file: "report.md",
              locator: span(example.text, start, start + example.claim.length),
            },
          },
          add,
          stamp,
        );
        const metric = (record: number) => ({
          file: "regression.csv",
          record,
          column: 2,
          direction: "higher",
          unit: "%p",
          conditions: {},
        });
        review(
          this.root,
          this.load(p),
          "comparisons.check",
          {
            version: id,
            claim,
            question: "general",
            base: metric(2),
            candidates: [metric(3)],
            vary: ["model"],
          },
          add,
          stamp,
        );
      }
      return id;
    }
    if (
      method === "watch.save" ||
      method === "watch.unbind" ||
      method === "projects.link" ||
      method === "projects.update" ||
      method === "projects.stages" ||
      method === "projects.ackDiff"
    )
      return p;
    // Only explicit annotation edits may change this private part of the local workspace.
    // In particular, a delayed scroll save cannot replace or resurrect an annotation.
    const saveWorkspace = (resume: Resume, passages = state.passages) => {
      db.prepare("INSERT OR REPLACE INTO rw_workspace_resume VALUES(?,?)").run(
        p,
        JSON.stringify({ ...resume, passages }),
      );
    };
    if (method === "passages.save" || method === "passages.remove") {
      const version = find(state.versions, i.version);
      const notes = state.passages ?? [];
      const old = i.id === undefined ? undefined : find(notes, i.id);
      if (old && old.version !== version.id) throw Error("CROSS_PROJECT_REF");
      if (method === "passages.remove") {
        if (!old || !state.resume) throw Error("CROSS_PROJECT_REF");
        saveWorkspace(
          state.resume,
          notes.filter((n) => n.id !== old.id),
        );
        return old.id;
      }
      const source = (old?.source ?? i.source) as Source;
      const loc = source?.locator;
      if (loc?.kind !== "markdown_span" || (i.kind !== "memo" && i.kind !== "question"))
        throw Error("INVALID_DATA");
      const file = sourceFile(version, source.file);
      if (file.kind !== "markdown") throw Error("INVALID_SPAN");
      const text = sourceText(this.root, file);
      const quote = resolve(text, loc);
      if (!quote.trim() || quote.length > 30000 || quote !== i.quote) throw Error("SOURCE_CHANGED");
      const start = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        Buffer.from(text).subarray(0, loc.byteStart),
      ).length;
      const locator = span(text, start, start + quote.length);
      const note: PassageNote = {
        id: old?.id ?? NodeCrypto.randomUUID(),
        version: version.id,
        source: { file: file.name, locator },
        quote,
        kind: i.kind,
        body: field(i, "body"),
      };
      saveWorkspace(
        state.resume ?? { ...emptyResume, version: version.id, file: file.name },
        old ? notes.map((n) => (n.id === old.id ? note : n)) : [...notes, note],
      );
      return note.id;
    }
    if (method === "projects.saveResume") {
      const version = find(state.versions, i.version);
      if (i.claim && find(state.claims, i.claim).version !== version.id)
        throw Error("CROSS_PROJECT_REF");
      if (i.file) sourceFile(version, String(i.file));
      const selection = i.selection as { source: Source; snippet: string } | undefined;
      if (selection && selection.source.file !== i.file) throw Error("CROSS_PROJECT_REF");
      const resume: Resume = {
        reviewOpen: i.reviewOpen === true,
        selection: selection
          ? { source: selection.source, snippet: String(selection.snippet).slice(0, 30000) }
          : null,
        version: version.id,
        claim: String(i.claim ?? ""),
        file: String(i.file ?? ""),
        filter: String(i.filter ?? ""),
        draft: String(i.draft ?? ""),
        scroll: Number(i.scroll) || 0,
        note: String(i.note ?? ""),
        notes: Object.fromEntries(
          state.claims.map((c) => [
            c.id,
            String((i.notes as Resume["notes"])?.[c.id] ?? state.resume?.notes?.[c.id] ?? ""),
          ]),
        ),
        hidden: hiddenColumns(state, i.hidden),
      };
      saveWorkspace(resume);
      return true;
    }
    if (method === "questions.resolve") {
      const q = find(state.questions, i.question);
      db.prepare("UPDATE rw_questions SET body=? WHERE project_id=? AND id=?").run(
        JSON.stringify({ ...q, resolution: field(i, "reason") }),
        p,
        q.id,
      );
      return q.id;
    }
    if (method === "packets.import") {
      const reply = validatedReply(state, i.text);
      add("replies", { ...reply, created: stamp });
      return reply.id;
    }
    if (method === "packets.export") {
      const draft = packetPreview(state, i);
      if (
        !access.destination ||
        !access.destination.toLowerCase().endsWith(".html") ||
        i.hash !== draft.hash ||
        i.confirmed !== true
      )
        throw Error("SENSITIVE_CONTENT_UNCONFIRMED");
      const id = NodeCrypto.randomUUID();
      add("handoffs", {
        id,
        packet: true,
        body: JSON.stringify(draft.content),
        hash: draft.hash,
        question: draft.content.questionId,
        version: draft.content.versionId,
        created: stamp,
      });
      NodeFS.writeFileSync(access.destination, packetHtml(draft, id), {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
      return id;
    }
    if (method === "handoffs.copy") {
      const draft = handoff(state, i);
      if (!access.copy || draft.hash !== i.hash || (draft.flags.length && i.confirmed !== true))
        throw Error("SENSITIVE_CONTENT_UNCONFIRMED");
      access.copy(draft.body);
      add("handoffs", { ...draft, id: NodeCrypto.randomUUID(), created: stamp });
      return draft.hash;
    }
    if (method === "plans.export" || method === "plans.linkResult") {
      const plan = find(state.plans, i.plan);
      find(state.questions, plan.question);
      if (plan.status !== "ready") throw Error("INCOMPLETE_PLAN");
      const id = NodeCrypto.randomUUID();
      if (method === "plans.export") {
        const payload = planRequest(state, plan.id, i.confirmed);
        const text = i.markdown
          ? (project.sample ? "[예제] " : "") +
            "# " +
            payload.question +
            "\n\n" +
            Object.entries(payload)
              .map(([key, value]) => "- " + key + " = " + String(value))
              .join("\n")
          : JSON.stringify(payload, null, 2);
        if (!access.destination) throw Error("HANDLE_EXPIRED");
        NodeFS.writeFileSync(access.destination, text, { flag: "wx", flush: true });
        add("exports", {
          id,
          version: plan.version,
          plan: plan.id,
          revision: plan.revision,
          digest: sha(text),
        });
        return id;
      }
      const version = find(state.versions, i.version);
      const data = readManifest(this.root, version);
      if (
        (data?.requestId ?? i.requestId) !== plan.id ||
        (data?.revision !== undefined && data.revision !== plan.revision)
      )
        throw Error("REQUEST_MISMATCH");
      const differences = (plan.design.return ?? "")
        .split(/[,\n]/u)
        .map((s) => s.trim())
        .filter((s) => !version.files.some((f) => f.name === s))
        .map((s) => "누락 · " + s);
      if (
        !data?.conditions ||
        (JSON.stringify(data.conditions) !== plan.design.fixed &&
          data.conditions !== plan.design.fixed)
      )
        differences.push("통제 조건 확인 필요");
      add("results", {
        id,
        version: version.id,
        plan: plan.id,
        revision: plan.revision,
        differences,
      });
      return differences;
    }
    return review(this.root, state, method, i, add, stamp);
  }
}
