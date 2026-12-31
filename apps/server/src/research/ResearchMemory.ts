import {
  ResearchError,
  ResearchLockRules,
  type ResearchMemoryHit,
  type ResearchMemorySearchInput,
  type ResearchMemorySearchResult,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import { measuredRun } from "./ResearchExperimentLog.ts";
import { outline } from "./workbench/reportPreview.ts";
import { archiveSummaries } from "./workbench/archiveMemory.ts";

type Row = Omit<ResearchMemoryHit, "rules" | "visibility" | "store"> & {
  rulesJson: string | null;
  markdown: string | null;
};
const normalize = (text: string) => text.normalize("NFKC").toLowerCase().trim();
const SNIPPET_CHARS = 800;
/** Cuts long text around its first match. Normalizing can change the length, so scale the index. */
function snippetOf(text: string, body: string, phrase: string, terms: readonly string[]) {
  if (text.length <= SNIPPET_CHARS) return text;
  const whole = body.indexOf(phrase);
  const found = terms.map((term) => body.indexOf(term)).filter((index) => index >= 0);
  const match = whole >= 0 ? whole : found.length ? Math.min(...found) : 0;
  const room = SNIPPET_CHARS - 2;
  const at = Math.round((match * text.length) / body.length);
  const start = Math.max(0, Math.min(at - room / 2, text.length - room));
  const end = start + room;
  return (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
}
const parseRules = Schema.decodeUnknownOption(Schema.fromJsonString(ResearchLockRules));

export const makeMemorySearch = (sql: SqlClient.SqlClient, root: string | undefined) =>
  Effect.fn("Research.memorySearch")(function* (input: ResearchMemorySearchInput) {
    const phrase = normalize(input.query);
    const terms = [
      ...new Set(
        phrase
          .match(/[\p{L}\p{N}]+/gu)
          ?.map((term) =>
            term.replace(/^([가-힣]{2,})(?:에서|으로|은|는|을|를|이|가|와|과|의|로)$/u, "$1"),
          ),
      ),
    ].slice(0, 32);
    const result: ResearchMemorySearchResult = { localOnly: true, hits: [] };
    if (!terms.length) return result;
    const limit = Math.min(input.limit ?? 10, 30);
    const ranked: { hit: ResearchMemoryHit; score: number }[] = [];
    const add = (hit: ResearchMemoryHit) => {
      const body = normalize(hit.text);
      const meta = normalize(
        [
          hit.projectTitle,
          hit.id,
          hit.runId,
          hit.studyId,
          hit.reportId,
          hit.rules && JSON.stringify(hit.rules),
        ].join(" "),
      );
      let score = body.includes(phrase) ? 20 : 0;
      for (const term of terms) {
        if (body.includes(term)) score += 4;
        else if (meta.includes(term)) score++;
      }
      if (!score) return;
      ranked.push({ hit: { ...hit, text: snippetOf(hit.text, body, phrase, terms) }, score });
      ranked.sort(
        (a, b) =>
          b.score - a.score ||
          b.hit.recordedAt.localeCompare(a.hit.recordedAt) ||
          a.hit.id.localeCompare(b.hit.id),
      );
      if (ranked.length > limit) ranked.pop();
    };
    // Read current rows in one snapshot so withdrawn facts and deleted projects or
    // threads never surface, and nothing is copied into a second store.
    const rows = yield* sql<Row>`
      WITH active_logs AS (
        SELECT l.* FROM research_experiment_log l LEFT JOIN research_experiment_log_settings settings USING(project_id)
        WHERE l.deleted_at IS NULL AND coalesce(settings.auto_inject,1)=1
      ), facts(id,kind,project,thread,run,report,version,recordedAt,text,rulesJson,markdown,study) AS (
        SELECT e.evidence_id,'result',e.project_id,e.thread_id,e.run_id,
          json_extract(e.source_json,'$.reportId'),json_extract(e.source_json,'$.version'),e.recorded_at,
          trim(e.note || ' ' || coalesce(json_extract(e.source_json,'$.summary'),'')),NULL,NULL,
          coalesce((SELECT study_id FROM research_study_runs WHERE run_id=e.run_id AND project_id=e.project_id),
            (SELECT min(s.study_id) FROM research_study_entries j JOIN research_studies s ON s.study_id=j.study_id
            WHERE s.project_id=e.project_id AND s.thread_id=e.thread_id AND json_extract(j.body,'$.source')='agent-run:'||e.run_id
            HAVING count(DISTINCT s.study_id)=1))
        FROM research_evidence e
        UNION ALL
        SELECT 'experiment:' || l.entry_id,'result',l.project_id,l.thread_id,l.run_id,NULL,NULL,l.created_at,
          substr('[' || iif(${measuredRun(sql)},'Measured run','Personal note') || ' · ' || l.verdict
            || iif(l.verdict='failure' AND l.do_not_retry=1,' · Do not retry','') || '] '
            || concat_ws(' · ',l.title,l.hypothesis,l.change_text,l.result,l.lesson),1,3000),
          NULL,NULL,l.study_id
        FROM active_logs l
        UNION ALL
        SELECT d.decision_id,'decision',d.project_id,d.thread_id,NULL,NULL,NULL,d.locked_at,
          trim(d.question || ' → ' || json_extract(d.choice_json,'$.label') || ' ' || coalesce(json_extract(d.choice_json,'$.rationale'),'')),
          d.rules_json,NULL,(SELECT study_id FROM research_questions_v2 WHERE decision_id=d.decision_id AND project_id=d.project_id LIMIT 1)
        FROM research_decisions d WHERE d.status='locked' AND d.withdrawn_at IS NULL
        UNION ALL
        SELECT v.report_id || '@' || v.version,'report',r.project_id,v.thread_id,v.run_id,v.report_id,v.version,v.created_at,
          v.title,NULL,substr(v.markdown,1,65536),NULL
        FROM research_report_versions v JOIN research_reports r ON r.report_id=v.report_id
        WHERE ${input.factsOnly ? 0 : 1}=1
          AND v.version=(SELECT max(n.version) FROM research_report_versions n WHERE n.report_id=v.report_id)
        UNION ALL
        SELECT r.run_id,'result',s.project_id,s.thread_id,r.run_id,NULL,NULL,
          strftime('%Y-%m-%dT%H:%M:%fZ',coalesce(r.finished_at,r.started_at)/1000.0,'unixepoch'),
          coalesce((SELECT json_extract(q.body,'$.text') FROM research_study_entries q WHERE q.study_id=s.study_id AND q.entry_id='initial') || ' · ','')
            || s.hypothesis || ' · '
            || r.condition_label || ': ' || s.metric
              || iif(r.condition_value IS NULL,'','=' || printf('%g',r.condition_value) || ' ' || coalesce(r.unit,s.metric_unit))
              || iif(r.baseline_value IS NULL,'',' vs baseline ' || printf('%g',r.baseline_value) || ' ' || s.metric_unit)
              || iif(r.condition_value IS NULL OR r.baseline_value IS NULL,'',' (delta ' || printf('%+g',r.condition_value-r.baseline_value) || ')')
              || ' [' || CASE
                WHEN r.status='stopped' THEN iif(s.locale='ko','중단됨','stopped')
                WHEN r.condition_value IS NULL OR r.baseline_value IS NULL OR r.condition_value=r.baseline_value
                  OR lower(trim(coalesce(r.unit,s.metric_unit)))<>lower(trim(s.metric_unit)) THEN iif(s.locale='ko','판단 보류','inconclusive')
                WHEN (s.metric_direction='lower_is_better')=(r.condition_value<r.baseline_value) THEN iif(s.locale='ko','가설 지지','supported')
                ELSE iif(s.locale='ko','가설 반박','contradicted') END || ']',
          NULL,NULL,s.study_id
        FROM research_study_runs r JOIN research_studies s ON s.study_id=r.study_id AND s.project_id=r.project_id
        WHERE r.status IN ('completed','stopped')
          AND NOT EXISTS(SELECT 1 FROM active_logs l
            WHERE l.project_id=r.project_id AND l.run_id=r.run_id)
        UNION ALL
        SELECT j.study_id || ':' || j.entry_id,
          iif(json_extract(j.body,'$.kind') IN ('observation','note'),'result','decision'),
          s.project_id,s.thread_id,json_extract(j.body,'$.runId'),NULL,NULL,
          strftime('%Y-%m-%dT%H:%M:%fZ',j.created_at/1000.0,'unixepoch'),json_extract(j.body,'$.text'),NULL,NULL,s.study_id
        FROM research_study_entries j JOIN research_studies s ON s.study_id=j.study_id
        WHERE json_extract(j.body,'$.kind') IN ('observation','note','keep','revise','defer','finish','branch')
          -- Agent observations already appear once as their linked evidence row.
          AND NOT EXISTS(SELECT 1 FROM research_evidence e WHERE e.project_id=s.project_id
            AND 'agent-run:' || e.run_id=json_extract(j.body,'$.source'))
      )
      SELECT f.id,f.kind,p.project_id AS projectId,p.title AS projectTitle,f.thread AS threadId,
        f.run AS runId,f.report AS reportId,f.version,f.recordedAt,f.text,f.rulesJson,f.markdown,
        coalesce(f.study,(SELECT s.study_id FROM research_studies s WHERE s.project_id=f.project AND
           s.report_id=f.report
           GROUP BY s.project_id HAVING count(*)=1)) AS studyId
      FROM facts f JOIN projection_projects p ON p.project_id=f.project AND p.deleted_at IS NULL
      WHERE (f.thread IS NULL OR EXISTS(SELECT 1 FROM orchestration_v2_projection_threads t WHERE t.thread_id=f.thread AND t.project_id=f.project AND t.deleted_at IS NULL))
    `.pipe(
      Effect.mapError(
        () => new ResearchError({ reason: "storage", message: "Research memory unavailable." }),
      ),
    );
    for (const { markdown, rulesJson, ...row } of rows) {
      if (!row.text) continue;
      const rules = rulesJson && parseRules(rulesJson);
      const parts = markdown ? outline(markdown) : undefined;
      const text = parts
        ? [row.text, parts.summary, ...parts.headings].filter(Boolean).join(" · ")
        : row.text;
      add({
        ...row,
        text: text.slice(0, 3000),
        store: "research",
        visibility: "personal",
        ...(rules && rules._tag === "Some" ? { rules: rules.value } : {}),
      });
    }
    if (root && !input.factsOnly)
      yield* Effect.sync(() => {
        // An archive project holds the versions of one report.
        const latest = new Map<string, ResearchMemoryHit>();
        archiveSummaries(root, (hit) => {
          if ((hit.version ?? 0) > (latest.get(hit.projectId)?.version ?? 0))
            latest.set(hit.projectId, hit);
        });
        latest.forEach((hit) => add(hit));
      });
    return { localOnly: true, hits: ranked.map((r) => r.hit) } satisfies ResearchMemorySearchResult;
  });
