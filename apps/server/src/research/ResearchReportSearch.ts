import {
  AuthOrchestrationReadScope,
  PositiveInt,
  ResearchError,
  StudyMaterial,
  type ResearchReportSearchHit,
  type ResearchReportSearchInput,
  type ResearchReportSearchResult,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { owned, type Person } from "./ResearchAllocationOwner.ts";
import { decodeLedgerScope } from "./researchStudyFlowModel.ts";

const decodeMaterialJson = Schema.decodeUnknownEffect(Schema.fromJsonString(StudyMaterial));

interface SearchRow {
  readonly round: number;
  readonly version: number;
  readonly sha256: string;
  readonly markdown: string;
  readonly authority: string | null;
  readonly material: string | null;
}

const MAX_VERSIONS = 30;
const MAX_HITS = 50;

export const searchReportVersions = Effect.fn("ResearchReportSearch.search")(function* (
  session: Person | null,
  input: ResearchReportSearchInput,
) {
  const sql = yield* SqlClient.SqlClient;
  const needle = input.query.trim().toLowerCase();
  const limit = Math.min(input.limit ?? MAX_HITS, MAX_HITS);
  const rows = yield* sql<SearchRow>`
    SELECT
      MAX(rr.round) AS round,
      v.version AS version,
      v.sha256 AS sha256,
      v.markdown AS markdown,
      s.authority AS authority,
      s.material AS material
    FROM research_review_rounds rr
    JOIN research_reports r ON r.report_id = rr.report_id
    JOIN research_report_versions v ON v.report_id = rr.report_id AND v.version = rr.version
    LEFT JOIN research_study_revisions s ON s.report = v.report_id AND s.version = v.version
    WHERE rr.report_id = ${input.reportId} AND r.project_id = ${input.projectId}
    GROUP BY v.version
    ORDER BY v.version DESC
    LIMIT ${MAX_VERSIONS + 1}
  `.pipe(
    Effect.mapError(
      () => new ResearchError({ reason: "storage", message: "Report search failed." }),
    ),
  );

  let truncated = rows.length > MAX_VERSIONS;
  const toScan = rows.slice(0, MAX_VERSIONS);
  const hits: ResearchReportSearchHit[] = [];

  for (const row of toScan) {
    if (hits.length >= limit) {
      truncated = true;
      break;
    }
    let lines: ReadonlyArray<string>;
    let section = false;
    if (row.material && row.authority) {
      if (!session || !session.scopes.includes(AuthOrchestrationReadScope)) {
        truncated = true;
        continue;
      }
      const authorized = yield* decodeLedgerScope({
        projectId: input.projectId,
        authorityId: row.authority,
      }).pipe(
        Effect.flatMap((scope) => owned(scope, session)),
        Effect.option,
      );
      if (Option.isNone(authorized)) {
        truncated = true;
        continue;
      }
      const decoded = yield* decodeMaterialJson(row.material).pipe(Effect.option);
      if (Option.isSome(decoded)) {
        const m = decoded.value;
        // Structured study reader maps these five fields to section indices 1..5.
        lines = [m.question, m.interpretation, m.changes, m.limitation, m.next];
        section = true;
      } else {
        lines = row.markdown.split(/\r?\n/u);
      }
    } else {
      lines = row.markdown.split(/\r?\n/u);
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const pos = line.toLowerCase().indexOf(needle);
      if (pos < 0) continue;
      if (hits.length >= limit) {
        truncated = true;
        break;
      }
      hits.push({
        round: PositiveInt.make(row.round),
        version: PositiveInt.make(row.version),
        digest: row.sha256,
        line: PositiveInt.make(i + 1),
        section,
        excerpt: (pos > 35 ? "…" : "") + line.slice(Math.max(0, pos - 35), pos + 85),
      });
    }
  }

  return { hits, truncated } satisfies ResearchReportSearchResult;
});
