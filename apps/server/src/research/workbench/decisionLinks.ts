import type * as NodeSqlite from "node:sqlite";

// Only explicit citations count. Identical labels or similar conclusions alone
// cannot establish that a study actually used a decision.
export function relatedProjects(db: NodeSqlite.DatabaseSync, project: string, version: string) {
  const citations = new Map<string, Set<string>>();
  const remember = (id: string, key: string) => {
    const set = citations.get(id) ?? new Set<string>();
    set.add(key);
    citations.set(id, set);
  };
  const sources = db.prepare(`SELECT s.project_id,s.body FROM rw_search s
    JOIN rw_report_versions v ON v.project_id=s.project_id AND v.id=s.version_id
    JOIN rw_projects p ON p.project_id=v.project_id
    WHERE s.target_id=s.version_id AND p.deleting=0 AND p.is_sample=0
      AND NOT coalesce(p.body ->> '$.archived',0)
      AND v.seq=(SELECT max(seq) FROM rw_report_versions WHERE project_id=v.project_id)
      AND instr(s.body,'[decision:')>0`);
  for (const row of sources.iterate()) {
    for (const ref of String(row.body).matchAll(/\[decision:([^\s[\]]{1,256})\]/gu)) {
      if (ref[1]) remember(String(row.project_id), ref[1]);
    }
  }
  const local = db.prepare(`SELECT d.id FROM rw_review_decisions d
    WHERE d.project_id=? AND d.version_id=? AND d.status!='needs_evidence'
    AND NOT EXISTS(SELECT 1 FROM rw_review_decisions newer
      WHERE newer.project_id=d.project_id AND newer.claim_id=d.claim_id AND newer.rowid>d.rowid)`);
  for (const row of local.iterate(project, version)) remember(project, String(row.id));
  const keys = citations.get(project);
  if (!keys) return {};
  const relatedProjects = [...citations]
    .filter(([id, refs]) => id !== project && [...refs].some((key) => keys.has(key)))
    .map(([id]) => id);
  return relatedProjects.length ? { relatedProjects } : {};
}
