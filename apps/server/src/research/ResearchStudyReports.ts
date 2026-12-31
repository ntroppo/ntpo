import {
  AuthOrchestrationReadScope,
  ResearchError,
  StudyKey,
  StudyMaterial,
  StudyText,
  StudyView,
  type ProjectId,
  type ResearchReportId,
  type ResearchReportReadInput,
  type ThreadId,
} from "@ntpo/contracts";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import { computeWelchComparison, formatWelchP } from "@ntpo/shared/studyInference";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { owned, type Person, type Scope } from "./ResearchAllocationOwner.ts";
import { matchChallenge } from "./ResearchAllocationConsent.ts";
import { LedgerScope } from "./researchJobLedgerModel.ts";
import { PrivateStudyAppend } from "./ResearchReview.ts";
import { ResearchService } from "./ResearchService.ts";

const evidenceSchema = Schema.Array(Schema.Struct({ id: StudyKey, text: StudyText })).check(
  Schema.isMaxLength(24),
);
const readMaterial = Schema.decodeUnknownEffect(StudyMaterial);
const readEvidence = Schema.decodeUnknownEffect(evidenceSchema);
const readScope = Schema.decodeEffect(LedgerScope);
const readJsonMaterial = Schema.decodeEffect(Schema.fromJsonString(StudyMaterial));
const readJsonEvidence = Schema.decodeEffect(Schema.fromJsonString(evidenceSchema));
const readView = Schema.decodeEffect(StudyView);
const strict = { onExcessProperty: "error" } as const;
const unavailable = () =>
  new ResearchError({ reason: "not_found", message: "This study revision is unavailable." });
export function classifyStudy(m: StudyMaterial) {
  const source = (id: string | null) =>
    m.sources.some((s) => s.id === id && s.availability === "available");
  const { baseline: b, condition: c, compatible } = m.comparison;
  const comparable = Boolean(
    compatible &&
    b &&
    c &&
    b.value !== null &&
    c.value !== null &&
    b.source !== c.source &&
    source(b.source) &&
    source(c.source) &&
    b.metric === c.metric &&
    b.unit === c.unit &&
    b.evaluator === c.evaluator &&
    b.inputVersion === c.inputVersion &&
    b.codeVersion === c.codeVersion,
  );
  const checked =
    m.checks.length > 0 &&
    m.checks.every((check) => check.status === "passed" && source(check.source));
  const assessment =
    m.execution === "not_started"
      ? "unassessed"
      : m.execution !== "completed" || !checked || !comparable
        ? "inconclusive"
        : m.proposedAssessment;
  return { comparable: comparable && checked && m.execution === "completed", assessment };
}
const decodeBody = Effect.fn("ResearchStudy.decode")(function* (
  material: unknown,
  evidence: unknown,
) {
  const m = yield* readMaterial(material, strict);
  const e = yield* readEvidence(evidence, strict);
  const ids = new Set(m.sources.map((s) => s.id));
  if (
    ids.size !== m.sources.length ||
    new Set(e.map((s) => s.id)).size !== e.length ||
    e.some((item) => !ids.has(item.id)) ||
    m.sources.some((s) => {
      const item = e.find((x) => x.id === s.id);
      return s.availability === "available"
        ? !item || sha256Hex(item.text) !== s.digest
        : item !== undefined;
    }) ||
    [
      ...m.checks.map((c) => c.source),
      m.comparison.baseline?.source,
      m.comparison.condition?.source,
    ].some((id) => id != null && !ids.has(id))
  )
    return yield* unavailable();
  const content = canonicalJson(m),
    bytes = canonicalJson(e);
  if (Buffer.byteLength(content) > 98304 || Buffer.byteLength(bytes) > 98304)
    return yield* unavailable();
  return { m, e, content, bytes, digest: sha256Hex(content) };
});
// Report lists show the question the study answers; cut long ones at a word near 80 characters.
export function studyReportTitle(question: string) {
  const chars = Array.from(question.replace(/\s+/gu, " ").trim());
  if (chars.length <= 80) return chars.join("") || "Study report";
  const cut = chars.slice(0, 79).join("");
  const space = cut.lastIndexOf(" ");
  return (space >= 40 ? cut.slice(0, space) : cut).replace(/[\s,.;:·-]+$/u, "") + "…";
}

const cell = (text: string) => text.replace(/[\\|]/gu, "\\$&");
const spread = (stdDev: number | null | undefined, count = 1) =>
  (stdDev == null ? "" : ` ±${Number(stdDev.toPrecision(4))}`) + (count > 1 ? ` (n=${count})` : "");

const secondaryTable = (metrics: NonNullable<StudyMaterial["secondaryMetrics"]>) => [
  "",
  "## Secondary Metrics",
  "",
  "| Metric | Baseline | Condition | Unit | Guardrail |",
  "| --- | ---: | ---: | --- | --- |",
  ...metrics.map((m) => {
    const value = (mean: number | null, stdDev: number | null | undefined) =>
      mean === null ? "-" : mean + spread(stdDev);
    const rule = m.guardrail;
    const limit = rule
      ? `${rule.operator === ">=" ? "≥" : "≤"} ${rule.threshold}: ${rule.passed ? "passed" : m.condition === null ? "not measured" : "failed"}`
      : "-";
    return `| ${cell(m.metric)} | ${value(m.baseline, m.baselineStdDev)} | ${value(m.condition, m.conditionStdDev)} | ${cell(m.unit ?? "-")} | ${limit} |`;
  }),
];

export const renderStudyMarkdown = (m: StudyMaterial, version: number): string => {
  const { baseline, condition } = m.comparison;
  const { comparable, assessment } = classifyStudy(m);
  const lines: string[] = [
    `# ${m.question}`,
    "",
    `> Revision v${version} · Execution: ${m.execution} · Assessment: ${assessment}`,
    "",
    "## Conclusion",
    "",
    m.interpretation,
  ];
  if (baseline || condition) {
    lines.push(
      "",
      "## Comparison",
      "",
      "| Condition | Metric | Value | Unit | Workspace |",
      "| --- | --- | ---: | --- | --- |",
    );
    for (const row of [baseline, condition]) {
      if (!row) continue;
      const val = row.value === null ? "-" : row.value + spread(row.stdDev, row.sampleCount);
      lines.push(
        `| ${cell(row.condition)} | ${cell(row.metric)} | ${val} | ${cell(row.unit)} | ${cell(row.inputVersion)} |`,
      );
    }
    if (
      comparable &&
      baseline &&
      condition &&
      baseline.value !== null &&
      condition.value !== null
    ) {
      const nBase = baseline.sampleCount ?? baseline.samples?.length ?? 0;
      const nCond = condition.sampleCount ?? condition.samples?.length ?? 0;
      const inf = computeWelchComparison(
        { mean: baseline.value, stdDev: baseline.stdDev ?? null, n: nBase },
        { mean: condition.value, stdDev: condition.stdDev ?? null, n: nCond },
      );
      if (inf) {
        const fmtNum = (v: number) =>
          Math.abs(v) >= 1000 ? v.toFixed(1) : Number(v.toPrecision(4)).toString();
        const signed = (v: number) => `${v > 0 ? "+" : ""}${fmtNum(v)}`;
        const u = baseline.unit && baseline.unit !== "%" ? ` ${baseline.unit}` : baseline.unit;
        lines.push(
          "",
          `> Statistical summary: 95% CI ${signed(inf.ciLow)} to ${signed(inf.ciHigh)}${u} · ${formatWelchP(inf.pValue)} (df=${inf.df.toFixed(1)})${inf.hedgesG !== null ? ` · Hedges' g = ${Math.abs(inf.hedgesG).toFixed(2)}` : ""}${inf.smallSample ? " (small sample, directional)" : ""}`,
        );
      }
    }
  }
  if (m.secondaryMetrics?.length) lines.push(...secondaryTable(m.secondaryMetrics));
  if (m.checks.length > 0) {
    lines.push("", "## Checks", "");
    for (const check of m.checks) {
      lines.push(`- **${check.name}**: ${check.status}`);
    }
  }
  if (m.changes) {
    lines.push("", "## Changes", "", m.changes);
  }
  if (m.limitation) {
    lines.push("", "## Limitations", "", m.limitation);
  }
  if (m.next) {
    lines.push("", "## Next Proposal", "", m.next);
  }
  return lines.join("\n") + "\n";
};

export const publishStudyRevision = Effect.fn("ResearchStudy.publishPrivate")(function* (
  scope: Scope,
  challenge: string,
  material: unknown,
  evidence: unknown,
  prior?: { reportId: ResearchReportId; version: number; digest: string },
) {
  const sql = yield* SqlClient.SqlClient,
    research = yield* ResearchService;
  const body = yield* decodeBody(material, evidence);
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      const link = yield* matchChallenge(challenge, scope);
      if (body.m.replication === "requested") {
        const [proof] =
          yield* sql`SELECT 1 FROM research_allocation_grants WHERE challenge=${challenge} AND authority_id=${scope.authorityId} AND response='explicitly-request-replication'`;
        if (!proof || link.proposal.purpose !== "replication") return yield* unavailable();
      }
      if (prior) {
        const [head] = yield* sql<{
          version: number;
          digest: string;
          authority: string;
        }>`SELECT version,digest,authority FROM research_study_revisions WHERE report=${prior.reportId} ORDER BY version DESC LIMIT 1`;
        if (
          !head ||
          head.version !== prior.version ||
          head.digest !== prior.digest ||
          head.authority !== scope.authorityId
        )
          return yield* unavailable();
      }
      const version = (prior?.version ?? 0) + 1;
      const [studyMeta] = yield* sql<{ thread_id: ThreadId | null }>`
        SELECT thread_id FROM research_studies
        WHERE project_id=${scope.projectId} AND authority_id=${scope.authorityId}
        ORDER BY created_at DESC LIMIT 1
      `;
      const shell = yield* research
        .reportPublish({
          projectId: scope.projectId,
          ...(studyMeta?.thread_id ? { threadId: studyMeta.thread_id } : {}),
          ...(prior ? { reportId: prior.reportId } : {}),
          title: studyReportTitle(body.m.question),
          markdown: renderStudyMarkdown(body.m, version),
        })
        .pipe(Effect.provideService(PrivateStudyAppend, prior?.reportId ?? null));
      if (shell.version !== version) return yield* unavailable();
      yield* sql`INSERT INTO research_study_revisions VALUES(${shell.reportId},${version},${scope.authorityId},${challenge},${body.content},${body.digest},${body.bytes})`;
      if (prior)
        yield* research.reviewRoundStart({
          reportId: shell.reportId,
          expectedRound: (yield* research.reviewGet({ reportId: shell.reportId })).currentRound,
        });
      return { shell, digest: body.digest };
    }),
  );
});

export const readStudyRevision = Effect.fn("ResearchStudy.read")(function* (
  session: Person | null,
  input: ResearchReportReadInput,
) {
  const sql = yield* SqlClient.SqlClient;
  const query = input.study,
    version = input.version;
  if (!session || !session.scopes.includes(AuthOrchestrationReadScope) || !query || !version)
    return yield* unavailable();
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      const [row] = yield* sql<{
        project: ProjectId;
        authority: string;
        challenge: string;
        material: string;
        digest: string;
        evidence: string;
      }>`
    SELECT r.project_id project,s.authority,s.challenge,s.material,s.digest,s.evidence FROM research_study_revisions s
    JOIN research_reports r ON r.report_id=s.report JOIN research_report_versions v ON v.report_id=s.report AND v.version=s.version
    WHERE s.report=${input.reportId} AND r.project_id=${query.projectId} AND s.version=${version} AND v.sha256=${query.shellDigest}
    AND EXISTS(SELECT 1 FROM auth_sessions a,json_each(a.scopes) j WHERE a.session_id=${session.sessionId} AND j.value='orchestration:read')`;
      if (!row) return yield* unavailable();
      const scope = yield* readScope({
        projectId: row.project,
        authorityId: row.authority,
      });
      yield* owned(scope, session);
      const { proposal: p, row: challenge } = yield* matchChallenge(row.challenge, scope);
      const body = yield* decodeBody(
        yield* readJsonMaterial(row.material, strict),
        yield* readJsonEvidence(row.evidence, strict),
      );
      if (body.digest !== row.digest) return yield* unavailable();
      const ref = query.evidence;
      if (
        ref &&
        (ref.reportDigest !== body.digest ||
          !body.m.sources.some(
            (s) => s.id === ref.id && s.attempt === ref.attempt && s.digest === ref.digest,
          ))
      )
        return yield* unavailable();
      const [prior] = yield* sql<{
        challenge: string;
      }>`SELECT challenge FROM research_study_revisions WHERE report=${input.reportId} AND version=${version - 1} AND authority=${row.authority}`;
      const previous = prior ? (yield* matchChallenge(prior.challenge, scope)).proposal : null;
      const [linked] = yield* sql<{ state: string; policy: string | null }>`
    SELECT a.state, COALESCE(r.policy, s.policy, json_extract(h.provenance,'$.policy')) policy
    FROM research_allocation_links l JOIN research_job_attempts a USING(job_id)
    LEFT JOIN research_study_runs r ON r.job_id=l.job_id AND r.project_id=l.project_id AND r.authority_id=l.authority_id
    LEFT JOIN research_studies s ON s.project_id=l.project_id AND s.authority_id=l.authority_id
    LEFT JOIN research_planning_admissions h ON h.grant_id=l.challenge AND h.job_id=l.job_id AND h.project=l.project_id
    WHERE l.challenge=${row.challenge} AND l.project_id=${row.project} AND l.authority_id=${row.authority}`;
      const history = yield* sql<{
        version: number;
        shellDigest: string;
      }>`SELECT s.version,v.sha256 shellDigest FROM research_study_revisions s JOIN research_report_versions v ON v.report_id=s.report AND v.version=s.version WHERE s.report=${input.reportId} AND s.authority=${row.authority} ORDER BY s.version DESC LIMIT 64`;
      return yield* readView({
        material: body.m,
        digest: body.digest,
        ...classifyStudy(body.m),
        history,
        evidenceText: ref ? (body.e.find((e) => e.id === ref.id)?.text ?? null) : null,
        proposal: {
          previous: previous
            ? {
                direction: previous.directionRevision,
                directionDigest: previous.directionDigest,
                evaluation: previous.evaluation.criteria,
                evaluationRevision: previous.evaluation.revision,
              }
            : null,
          project: p.projectId,
          account: p.authorityId,
          revision: p.revision,
          target: p.intent.targetId,
          generation: p.targetGeneration,
          enrollment: p.targetEnrollmentDigest,
          recipe: p.intent.recipeDigest,
          digest: challenge.digest,
          purpose: p.purpose,
          unit: p.intent.unit,
          ceiling: p.intent.amount,
          expires: p.validUntil,
          validFrom: p.validFrom,
          direction: p.directionRevision,
          directionDigest: p.directionDigest,
          evaluation: p.evaluation.criteria,
          evaluationRevision: p.evaluation.revision,
          decision: p.decisionId,
          accounting: linked?.state ?? null,
          policy: linked?.policy ?? null,
        },
      });
    }),
  );
}, Effect.mapError(unavailable));

/** The newest report revision a settled run published. Callers check who may read the study. */
export const readRunRevision = Effect.fn("ResearchStudy.readRun")(function* (
  projectId: ProjectId,
  runId: string,
) {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<{
    report: string;
    version: number;
    material: string;
    evidence: string;
    digest: string;
  }>`SELECT s.report,s.version,s.material,s.evidence,s.digest FROM research_study_runs r
    JOIN research_questions_v2 q ON q.question_id=r.question_id
    JOIN research_study_revisions s ON s.challenge=q.challenge_id AND s.authority=r.authority_id
    WHERE r.run_id=${runId} AND r.project_id=${projectId} ORDER BY s.version DESC LIMIT 1`;
  if (!row) return yield* unavailable();
  const body = yield* decodeBody(
    yield* readJsonMaterial(row.material, strict),
    yield* readJsonEvidence(row.evidence, strict),
  );
  if (body.digest !== row.digest || body.m.execution !== "completed") return yield* unavailable();
  return { reportId: row.report, version: row.version, material: body.m, evidence: body.e };
}, Effect.mapError(unavailable));
