import { peers } from "./sync.ts";
import type { open } from "./storage.ts";
import {
  effectivePairs,
  type Comparison,
  type Home,
  type Project,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { labels } from "../../../../../packages/research-workbench-core/src/comparisonEngine.ts";
import {
  type ReviewSummary,
  reviewOrbit,
  reasons,
} from "../../../../../packages/research-workbench-core/src/loop.ts";

// Each statement reads across projects. Keep report bodies, notes and raw excerpts out of the deck.
export function overview(db: ReturnType<typeof open>): Home[] {
  const rows = db
    .prepare(`SELECT p.body, v.id,v.seq,
 (SELECT coalesce(sum(a.bytes),0) FROM rw_version_artifacts f JOIN rw_artifacts a ON f.sha256=a.sha256 WHERE f.project_id=p.project_id) AS bytes,
 (SELECT count(*) FROM rw_version_artifacts WHERE project_id=p.project_id AND version_id=v.id AND logical_name<>'ntpo-ui.json') AS files,
 (SELECT id FROM rw_checkpoints WHERE project_id=p.project_id AND version_id=v.id ORDER BY rowid DESC LIMIT 1) AS checkpoint
 FROM rw_projects p JOIN rw_report_versions v ON v.project_id=p.project_id AND v.seq=(SELECT max(seq) FROM rw_report_versions WHERE project_id=p.project_id)
 ORDER BY json_extract(p.body,'$.primary') DESC,json_extract(p.body,'$.priority') DESC,json_extract(p.body,'$.updated') DESC`)
    .all();
  const waiting = new Set<string>();
  const summaries = new Map<string, ReviewSummary>();
  for (const row of rows) {
    const p = JSON.parse(String(row.body)) as Project;
    summaries.set(p.id, {
      versionId: String(row.id),
      seq: Number(row.seq),
      checkpointId: String(row.checkpoint ?? ""),
      claimCount: 0,
      evidenceCount: 0,
      comparisonCount: 0,
      issues: [],
    });
  }
  const comparisons = new Map<string, Comparison[]>();
  for (const row of db
    .prepare("SELECT project_id,body FROM rw_comparisons ORDER BY rowid")
    .iterate()) {
    const item = JSON.parse(String(row.body)) as Comparison;
    const id = JSON.stringify([row.project_id, item.claim]);
    const list = comparisons.get(id) ?? [];
    list.push(item);
    comparisons.set(id, list);
  }
  for (const row of db
    .prepare(`WITH latest AS (SELECT project_id,claim_id,max(rowid) AS last FROM rw_review_decisions GROUP BY project_id,claim_id)
 SELECT c.id,c.project_id,c.version_id,d.status,json_array_length(d.body,'$.evidence') AS confirmed,
 (SELECT count(*) FROM rw_claim_evidence e WHERE e.project_id=c.project_id AND e.claim_id=c.id) AS refs
 FROM rw_claims c LEFT JOIN latest l ON l.project_id=c.project_id AND l.claim_id=c.id LEFT JOIN rw_review_decisions d ON d.rowid=l.last ORDER BY c.rowid`)
    .iterate()) {
    const s = summaries.get(String(row.project_id));
    if (!s || row.version_id !== s.versionId) continue;
    const target = { claimId: String(row.id), versionId: s.versionId };
    s.claimCount++;
    s.evidenceCount += Number(row.refs);
    const history = comparisons.get(JSON.stringify([row.project_id, row.id])) ?? [];
    s.comparisonCount += history.length;
    if (row.status === "rejected") continue;
    const bad = effectivePairs(history, target.claimId).find((e) => e.pair.status !== "comparable");
    if (bad) {
      const detail = bad.pair.checks
        .filter((x) => x.state === "mismatch" || x.state === "unrecorded")
        .map((x) => labels[x.key] ?? x.key)
        .join(" / ");
      s.issues.push({
        ...target,
        kind: "condition_mismatch",
        comparisonId: bad.comparison.id,
        detail: (bad.pair.status === "incompatible" ? "불일치" : "기록 부족") + " · " + detail,
      });
    }
    if (!row.status) s.issues.push({ ...target, kind: "unreviewed_claim" });
    else if (row.refs !== row.confirmed) s.issues.push({ ...target, kind: "evidence_changed" });
  }
  for (const row of db
    .prepare(
      `SELECT v.project_id,v.id,v.seq,x.value AS claim_id FROM rw_report_versions v,json_each(v.body,'$.changed') x ORDER BY v.seq DESC`,
    )
    .iterate()) {
    const s = summaries.get(String(row.project_id));
    if (s && s.versionId === row.id)
      s.issues.push({
        kind: "evidence_changed",
        claimId: String(row.claim_id),
        versionId: s.versionId,
        detail: "v" + row.seq + " · 이전 판단 재검토",
      });
  }
  for (const row of db
    .prepare(
      `SELECT q.project_id,q.id,q.version_id,q.claim_id,
EXISTS(SELECT 1 FROM rw_handoff_records h WHERE h.project_id=q.project_id AND h.question_id=q.id AND NOT EXISTS(SELECT 1 FROM rw_replies r WHERE r.project_id=h.project_id AND r.question_id=h.question_id AND json_extract(r.body,'$.created')>=json_extract(h.body,'$.created'))) AS waiting,
EXISTS(SELECT 1 FROM rw_replies r WHERE r.project_id=q.project_id AND r.question_id=q.id AND json_extract(r.body,'$.kind')='counter') AS opposed FROM rw_questions q WHERE json_extract(q.body,'$.resolution')='' ORDER BY q.rowid`,
    )
    .iterate()) {
    const s = summaries.get(String(row.project_id));
    if (row.waiting) waiting.add(String(row.project_id));
    if (s)
      s.issues.push({
        kind: row.opposed ? "counter_reply" : "next_round_decision",
        versionId: String(row.version_id),
        claimId: String(row.claim_id),
        questionId: String(row.id),
      });
  }
  for (const peer of peers(db)) {
    if (!peer.resolved && ["counter", "rejected"].includes(peer.kind)) {
      summaries
        .get(peer.project)
        ?.issues.push({ kind: "counter_reply", claimId: peer.claim, versionId: peer.version });
    }
  }
  return rows.flatMap((row) => {
    const project = JSON.parse(String(row.body)) as Project;
    const summary = summaries.get(project.id);
    if (!summary) return [];
    if (project.acknowledgedVersion === summary.versionId)
      summary.issues = summary.issues.filter((i) => i.kind !== "evidence_changed" || !i.detail);
    const orbit = reviewOrbit(project, summary);
    orbit.waitingForTeam = waiting.has(project.id);
    const skip = project.sample || project.archived;
    return [
      {
        project,
        ...(project.localWatch ? { localWatch: project.localWatch } : {}),
        bytes: Number(row.bytes),
        files: Number(row.files),
        orbit,
        review: skip ? 0 : orbit.reviewCount,
        reasons: skip ? [] : [...new Set(summary.issues.map((x) => reasons[x.kind]))],
      },
    ];
  });
}
