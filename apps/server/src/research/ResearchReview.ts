import {
  RESEARCH_ANCHOR_TEXT_MAX_CHARS,
  RESEARCH_REPORT_MAX_BYTES,
  RESEARCH_REVIEW_MAX_COMMENTS,
  PositiveInt,
  ResearchCommentAnchor,
  ResearchCommentPlacement,
  ResearchError,
  ResearchReportId,
  ResearchReportVersion,
  ResearchReviewComment,
  researchRoundLabel,
  type ProjectId,
  type ResearchProjectInput,
  ResearchReportDocument,
  type ResearchReportListResult,
  ResearchReportPublishInput,
  Sha256Hex,
  ResearchReportReadInput,
  type ResearchReview,
  type ResearchReviewCommentAddInput,
  type ResearchReviewCommentSetStateInput,
  type ResearchReviewGetInput,
  type ResearchReviewRoundStartInput,
  type ThreadId,
} from "@ntpo/contracts";
import { anchorText, quoteOnLines, type AnchorPlacement } from "@ntpo/shared/researchAnchor";
import { lineTexts, sourceLines } from "@ntpo/shared/researchMarkdownLines";
import { sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as Effect from "effect/Effect";
import * as Context from "effect/Context";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";

import type * as ResearchAnchorWorker from "./ResearchAnchorWorker.ts";
import {
  decodeRows,
  encodeJson,
  invalid,
  isResearchError,
  newResearchId,
  notFound,
  nowIso,
  stateConflict,
  storageError,
} from "./researchRows.ts";

const publishFields = ResearchReportPublishInput.fields;
const reportEdit = Schema.Struct({
  startLine: PositiveInt,
  endLine: PositiveInt,
  replacement: Schema.String,
});
export const AgentReportPublishInput = Schema.Struct({
  reportId: publishFields.reportId,
  title: Schema.optionalKey(publishFields.title),
  markdown: Schema.optionalKey(publishFields.markdown),
  baseSha256: Schema.optionalKey(Sha256Hex),
  edits: Schema.optionalKey(Schema.Array(reportEdit)),
});
type PublishInput = Pick<ResearchReportPublishInput, "projectId" | "threadId" | "runId"> &
  typeof AgentReportPublishInput.Type;
export const AgentReportReadInput = Schema.Struct({
  ...ResearchReportReadInput.fields,
  lineStart: Schema.optionalKey(PositiveInt),
  lineEnd: Schema.optionalKey(PositiveInt),
});
export const AgentReportDocument = Schema.Struct({
  ...ResearchReportDocument.fields,
  totalLines: Schema.optionalKey(PositiveInt),
  truncated: Schema.optionalKey(Schema.Boolean),
});

const applyEdits = Effect.fn("ResearchReview.applyEdits")(function* (
  markdown: string,
  edits: ReadonlyArray<typeof reportEdit.Type>,
) {
  if (edits.length === 0) return yield* invalid("Supply at least one edit.");
  const lines = sourceLines(markdown);
  const chunks: string[] = [];
  let cursor = 0;
  let previousEnd = 0;
  for (const { startLine, endLine, replacement } of edits.toSorted(
    (a, b) => a.startLine - b.startLine,
  )) {
    const first = lines[startLine - 1];
    const last = lines[endLine - 1];
    if (!first || !last || startLine > endLine)
      return yield* invalid(
        `Invalid edit range ${startLine}-${endLine}. The report has ${lines.length} lines.`,
      );
    if (startLine <= previousEnd) return yield* invalid("Report edits must not overlap.");
    chunks.push(markdown.slice(cursor, first.start), replacement);
    cursor = last.end;
    previousEnd = endLine;
  }
  chunks.push(markdown.slice(cursor));
  return chunks.join("");
});

export interface ResearchReviewMethods {
  /** `read` also admits the thread's own study reports; publishing to them stays private. */
  readonly withOwnedReport: <A>(
    owner: { readonly projectId: ProjectId; readonly threadId: ThreadId },
    reportId: ResearchReportId,
    operation: Effect.Effect<A, ResearchError>,
    access?: "read" | "write",
  ) => Effect.Effect<A, ResearchError>;
  readonly reportPublish: (
    input: PublishInput,
  ) => Effect.Effect<ResearchReportVersion, ResearchError>;
  readonly reportList: (
    input: ResearchProjectInput,
  ) => Effect.Effect<ResearchReportListResult, ResearchError>;
  readonly reportRead: (
    input: typeof AgentReportReadInput.Type,
  ) => Effect.Effect<typeof AgentReportDocument.Type, ResearchError>;
  readonly reviewGet: (
    input: ResearchReviewGetInput,
  ) => Effect.Effect<ResearchReview, ResearchError>;
  readonly reviewCommentAdd: (
    input: ResearchReviewCommentAddInput,
  ) => Effect.Effect<ResearchReview, ResearchError>;
  readonly reviewCommentSetState: (
    input: ResearchReviewCommentSetStateInput,
  ) => Effect.Effect<ResearchReview, ResearchError>;
  readonly reviewRoundStart: (
    input: ResearchReviewRoundStartInput,
  ) => Effect.Effect<ResearchReview, ResearchError>;
}

const VersionRow = Schema.Struct({
  reportId: Schema.String,
  projectId: Schema.String,
  title: Schema.String,
  version: Schema.Number,
  sha256: Schema.String,
  byteLength: Schema.Number,
  threadId: Schema.NullOr(Schema.String),
  runId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
});
const versionColumns = `v.report_id AS "reportId", r.project_id AS "projectId", v.title, v.version,
  v.sha256, v.byte_length AS "byteLength", v.thread_id AS "threadId", v.run_id AS "runId",
  v.created_at AS "createdAt"`;
const decodeVersion = Schema.decodeUnknownEffect(ResearchReportVersion);
const decodeVersionRows = decodeRows(VersionRow);

const RoundRow = Schema.Struct({
  round: Schema.Number,
  version: Schema.Number,
  openedAt: Schema.String,
  closedAt: Schema.NullOr(Schema.String),
});
const decodeRoundRows = decodeRows(RoundRow);

const CommentRow = Schema.Struct({
  commentId: Schema.String,
  roundOpened: Schema.Number,
  body: Schema.String,
  state: Schema.String,
  anchorJson: Schema.fromJsonString(ResearchCommentAnchor),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  placementJson: Schema.fromJsonString(ResearchCommentPlacement),
  carriedForward: Schema.Number,
});
const decodeComment = Schema.decodeUnknownEffect(ResearchReviewComment);
const decodeCommentRows = decodeRows(CommentRow);

type Placement = typeof ResearchCommentPlacement.Type;

export const placementForRound = (
  placement: AnchorPlacement,
  round: number,
  version: number,
): Placement =>
  placement.status === "drifted"
    ? {
        status: "drifted",
        reason: placement.reason,
        round,
        version,
        predicted: placement.predicted,
      }
    : placement.status === "edited"
      ? { ...placement, round, version }
      : { ...placement, round, version };

export const PrivateStudyAppend = Context.Reference<string | null>(
  "ntpo/research/PrivateStudyAppend",
  { defaultValue: () => null },
);
export const makeResearchReview = (deps: {
  readonly sql: SqlClient.SqlClient;
  readonly anchors: ResearchAnchorWorker.ResearchAnchorWorker["Service"];
  readonly threadProject: (threadId: ThreadId) => Effect.Effect<
    {
      readonly thread: { readonly projectId: ProjectId };
      readonly runs: ReadonlyArray<{ readonly id: string }>;
    },
    ResearchError
  >;
}) => {
  const { sql, anchors, threadProject } = deps;
  const transaction = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    sql
      .withTransaction(effect)
      .pipe(Effect.mapError((error) => (isResearchError(error) ? error : storageError(error))));

  const versionRows = (where: string, params: ReadonlyArray<unknown>) =>
    sql
      .unsafe(
        `SELECT ${versionColumns} FROM research_report_versions v
         JOIN research_reports r ON r.report_id = v.report_id WHERE ${where}`,
        params,
      )
      .pipe(
        Effect.mapError(storageError),
        Effect.flatMap(decodeVersionRows),
        Effect.flatMap(
          Effect.forEach((row) => decodeVersion(row).pipe(Effect.mapError(storageError))),
        ),
      );

  const latestVersion = (reportId: string) =>
    versionRows(
      `v.report_id = ? AND v.version = (SELECT MAX(version) FROM research_report_versions
       WHERE report_id = ?)`,
      [reportId, reportId],
    ).pipe(
      Effect.flatMap((rows) =>
        rows[0] === undefined
          ? Effect.fail(notFound(`Report ${reportId} was not found.`))
          : Effect.succeed(rows[0]),
      ),
    );

  const withOwnedReport: ResearchReviewMethods["withOwnedReport"] = (
    owner,
    reportId,
    operation,
    access = "write",
  ) =>
    transaction(
      Effect.gen(function* () {
        const rows = yield* sql`
          SELECT 1 FROM research_reports r
          WHERE r.report_id = ${reportId} AND r.project_id = ${owner.projectId}
            AND (${access === "read" ? 1 : 0} = 1
              OR NOT EXISTS (SELECT 1 FROM research_study_revisions s WHERE s.report=r.report_id))
            AND EXISTS (SELECT 1 FROM research_report_versions v WHERE v.report_id = r.report_id)
            AND NOT EXISTS (SELECT 1 FROM research_report_versions v WHERE v.report_id = r.report_id
              AND v.thread_id IS NOT ${owner.threadId})
        `;
        if (rows.length === 0) return yield* notFound("Report unavailable in the calling thread.");
        return yield* operation;
      }),
    );

  const markdownOf = (reportId: string, version: number) =>
    sql<{ readonly markdown: string }>`
      SELECT markdown FROM research_report_versions
      WHERE report_id = ${reportId} AND version = ${version}
    `.pipe(
      Effect.mapError(storageError),
      Effect.flatMap((rows) =>
        rows[0] === undefined
          ? Effect.fail(notFound(`Report ${reportId} has no version ${version}.`))
          : Effect.succeed(rows[0].markdown),
      ),
    );

  const rounds = (reportId: string) =>
    sql`
      SELECT round, version, opened_at AS "openedAt", closed_at AS "closedAt"
      FROM research_review_rounds WHERE report_id = ${reportId} ORDER BY round
    `.pipe(Effect.mapError(storageError), Effect.flatMap(decodeRoundRows));

  const currentRound = (reportId: string) =>
    rounds(reportId).pipe(
      Effect.flatMap((all) => {
        const last = all.at(-1);
        return last === undefined
          ? Effect.fail(notFound(`Report ${reportId} has no review round.`))
          : Effect.succeed(last);
      }),
    );

  const reviewGet = Effect.fn("ResearchReview.reviewGet")(function* (
    input: ResearchReviewGetInput,
  ) {
    const latest = yield* latestVersion(input.reportId);
    const all = yield* rounds(input.reportId);
    const rows = yield* sql`
      SELECT c.comment_id AS "commentId", c.round_opened AS "roundOpened", c.body, c.state,
        c.anchor_json AS "anchorJson", c.created_at AS "createdAt", c.updated_at AS "updatedAt",
        p.placement_json AS "placementJson", p.carried_forward AS "carriedForward"
      FROM research_review_comments c
      JOIN research_review_placements p ON p.comment_id = c.comment_id
        AND p.round = (SELECT MAX(round) FROM research_review_placements
          WHERE comment_id = c.comment_id)
      WHERE c.report_id = ${input.reportId}
      ORDER BY c.round_opened, c.created_at, c.comment_id
    `.pipe(Effect.mapError(storageError), Effect.flatMap(decodeCommentRows));
    const comments = yield* Effect.forEach(rows, (row) =>
      decodeComment({
        id: row.commentId,
        reportId: input.reportId,
        roundOpened: row.roundOpened,
        body: row.body,
        state: row.state,
        anchor: row.anchorJson,
        placement: row.placementJson,
        carriedForward: row.carriedForward === 1,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }).pipe(Effect.mapError(storageError)),
    );
    const last = all.at(-1);
    if (last === undefined) return yield* notFound(`Report ${input.reportId} has no review round.`);
    return {
      reportId: input.reportId,
      projectId: latest.projectId,
      latestVersion: latest.version,
      currentRound: last.round,
      rounds: all.map((round) => ({
        round: round.round,
        label: researchRoundLabel(round.round),
        version: round.version,
        state: round.closedAt === null ? ("open" as const) : ("closed" as const),
        openedAt: round.openedAt,
        closedAt: round.closedAt,
      })),
      comments,
    } satisfies ResearchReview;
  });

  const reportPublish = Effect.fn("ResearchReview.reportPublish")(function* (input: PublishInput) {
    if (
      input.markdown !== undefined &&
      (input.baseSha256 !== undefined || input.edits !== undefined)
    )
      return yield* invalid("Supply either markdown or baseSha256 and edits.");
    if (input.runId !== undefined && input.threadId === undefined)
      return yield* invalid("A run can only be linked together with its thread.");
    if (input.threadId !== undefined) {
      const records = yield* threadProject(input.threadId);
      if (records.thread.projectId !== input.projectId)
        return yield* invalid(`Thread ${input.threadId} belongs to another project.`);
      if (input.runId !== undefined && !records.runs.some((run) => run.id === input.runId))
        return yield* notFound(`Run ${input.runId} is not on thread ${input.threadId}.`);
    }
    const at = yield* nowIso;
    return yield* transaction(
      Effect.gen(function* () {
        let latest: ResearchReportVersion | undefined;
        let isStudy = false;
        if (input.reportId !== undefined) {
          const [study] =
            yield* sql`SELECT 1 FROM research_study_revisions WHERE report=${input.reportId} LIMIT 1`;
          isStudy = study !== undefined;
          if (isStudy && (yield* PrivateStudyAppend) !== input.reportId)
            return yield* invalid("A study correction requires private ingestion.");
          latest = yield* latestVersion(input.reportId);
          if (latest.projectId !== input.projectId)
            return yield* invalid("The report belongs to another project.");
        }
        let { markdown, title } = input;
        if (markdown === undefined) {
          if (!latest || input.baseSha256 === undefined || input.edits === undefined)
            return yield* invalid("A patch requires reportId, baseSha256 and edits.");
          if (input.baseSha256 !== latest.sha256)
            return yield* new ResearchError({
              reason: "revision_conflict",
              message:
                "The baseSha256 differs from the latest report. Read the latest version before patching.",
            });
          title ??= latest.title;
          markdown = yield* applyEdits(
            yield* markdownOf(latest.reportId, latest.version),
            input.edits,
          );
        }
        if (title === undefined) return yield* invalid("A report requires a title.");
        const byteLength = Buffer.byteLength(markdown);
        if (byteLength > RESEARCH_REPORT_MAX_BYTES)
          return yield* new ResearchError({
            reason: "too_large",
            message: `A report is limited to ${RESEARCH_REPORT_MAX_BYTES} bytes.`,
          });
        const sha256 = sha256Hex(markdown);
        // Every study revision needs its own version row, so only plain reports are reused.
        if (!isStudy && latest?.sha256 === sha256 && latest.title === title) return latest;
        const reportId = latest?.reportId ?? (yield* newResearchId("rreport"));
        const version = (latest?.version ?? 0) + 1;
        if (!latest)
          yield* sql`
            INSERT INTO research_reports (report_id, project_id, created_at)
            VALUES (${reportId}, ${input.projectId}, ${at})
          `;
        yield* sql`
          INSERT INTO research_report_versions (report_id, version, title, markdown, sha256,
            byte_length, thread_id, run_id, created_at)
          VALUES (${reportId}, ${version}, ${title}, ${markdown}, ${sha256},
            ${byteLength}, ${input.threadId ?? null}, ${input.runId ?? null}, ${at})
        `;
        if (version === 1)
          yield* sql`
            INSERT INTO research_review_rounds (report_id, round, version, opened_at, closed_at)
            VALUES (${reportId}, 1, 1, ${at}, NULL)
          `;
        return yield* versionRows("v.report_id = ? AND v.version = ?", [reportId, version]).pipe(
          Effect.flatMap((rows) =>
            rows[0] === undefined
              ? Effect.fail(storageError(new Error("The report version was not stored.")))
              : Effect.succeed(rows[0]),
          ),
        );
      }),
    );
  });

  const reportList = Effect.fn("ResearchReview.reportList")(function* (
    input: ResearchProjectInput,
  ) {
    return {
      reports: yield* versionRows(
        `r.project_id = ? AND v.version = (SELECT MAX(version) FROM research_report_versions
         WHERE report_id = v.report_id) ORDER BY v.created_at DESC, v.report_id`,
        [input.projectId],
      ),
    } satisfies ResearchReportListResult;
  });

  const reportRead = Effect.fn("ResearchReview.reportRead")(function* (
    input: typeof AgentReportReadInput.Type,
  ) {
    const latest = yield* latestVersion(input.reportId);
    const wanted = input.version ?? latest.version;
    const rows = yield* versionRows("v.report_id = ? AND v.version = ?", [input.reportId, wanted]);
    const version = rows[0];
    if (version === undefined)
      return yield* notFound(`Report ${input.reportId} has no version ${wanted}.`);
    const markdown = yield* markdownOf(input.reportId, wanted);
    if (input.lineStart === undefined && input.lineEnd === undefined) {
      // Full reads need only a count, not an offset object for every line.
      const breaks = /\r\n?|\n/g;
      let totalLines = 1;
      while (breaks.test(markdown)) totalLines++;
      return { version, markdown, totalLines, truncated: false };
    }
    const lines = sourceLines(markdown);
    const lineStart = input.lineStart ?? 1;
    const lineEnd = input.lineEnd ?? lines.length;
    const first = lines[lineStart - 1];
    const last = lines[lineEnd - 1];
    if (!first || !last || lineStart > lineEnd)
      return yield* invalid(
        `Invalid read range ${lineStart}-${lineEnd}. The report has ${lines.length} lines.`,
      );
    return {
      version,
      markdown: markdown.slice(first.start, last.end),
      totalLines: lines.length,
      truncated: lineStart > 1 || lineEnd < lines.length,
    };
  });

  const insertPlacement = Effect.fn("ResearchReview.insertPlacement")(function* (
    commentId: string,
    placement: Placement,
    carriedForward: boolean,
  ) {
    const placementJson = yield* encodeJson(ResearchCommentPlacement, placement);
    yield* sql`
        INSERT INTO research_review_placements (comment_id, round, version, status,
          placement_json, carried_forward)
        VALUES (${commentId}, ${placement.round}, ${placement.version}, ${placement.status},
          ${placementJson}, ${carriedForward ? 1 : 0})
      `;
  });

  const reviewCommentAdd = Effect.fn("ResearchReview.reviewCommentAdd")(function* (
    input: ResearchReviewCommentAddInput,
  ) {
    yield* transaction(
      Effect.gen(function* () {
        const round = yield* currentRound(input.reportId);
        if (round.round !== input.expectedRound || round.closedAt !== null)
          return yield* new ResearchError({
            reason: "revision_conflict",
            message: `The open review round is ${researchRoundLabel(round.round)}.`,
          });
        const count = yield* sql<{ readonly count: number }>`
          SELECT COUNT(*) AS count FROM research_review_comments
          WHERE report_id = ${input.reportId}
        `;
        if ((count[0]?.count ?? 0) >= RESEARCH_REVIEW_MAX_COMMENTS)
          return yield* new ResearchError({
            reason: "too_large",
            message: `A report keeps at most ${RESEARCH_REVIEW_MAX_COMMENTS} comments.`,
          });
        const markdown = yield* markdownOf(input.reportId, round.version);
        const layout = sourceLines(markdown);
        if (input.lineStart > input.lineEnd || input.lineEnd > layout.length)
          return yield* invalid("The comment lines are outside the report.");
        const text = anchorText(markdown, input.lineStart, input.lineEnd);
        if (text.length > RESEARCH_ANCHOR_TEXT_MAX_CHARS)
          return yield* new ResearchError({
            reason: "too_large",
            message: `A comment can cover at most ${RESEARCH_ANCHOR_TEXT_MAX_CHARS} characters.`,
          });
        const quote = input.quote ?? null;
        if (
          quote !== null &&
          !quoteOnLines(lineTexts(markdown, layout), input.lineStart, input.lineEnd, quote)
        )
          return yield* invalid("The quote is not on the commented lines.");
        const commentId = yield* newResearchId("rcomment");
        const at = yield* nowIso;
        const anchorJson = yield* encodeJson(ResearchCommentAnchor, {
          version: round.version,
          lineStart: input.lineStart,
          lineEnd: input.lineEnd,
          text,
          quote,
        });
        yield* sql`
          INSERT INTO research_review_comments (comment_id, report_id, round_opened, body, state,
            anchor_json, created_at, updated_at)
          VALUES (${commentId}, ${input.reportId}, ${round.round}, ${input.body}, 'open',
            ${anchorJson}, ${at}, ${at})
        `;
        const first = layout[input.lineStart - 1];
        const last = layout[input.lineEnd - 1];
        if (first === undefined || last === undefined)
          return yield* invalid("The comment lines are outside the report.");
        yield* insertPlacement(
          commentId,
          {
            status: "resolved",
            reason: "created",
            round: round.round,
            version: round.version,
            lineStart: input.lineStart,
            lineEnd: input.lineEnd,
            start: first.start,
            end: last.end,
          },
          false,
        );
      }),
    );
    return yield* reviewGet({ reportId: input.reportId });
  });

  const reviewCommentSetState = Effect.fn("ResearchReview.reviewCommentSetState")(function* (
    input: ResearchReviewCommentSetStateInput,
  ) {
    const rows = yield* sql<{ readonly reportId: string }>`
      SELECT report_id AS "reportId" FROM research_review_comments
      WHERE comment_id = ${input.commentId}
    `.pipe(Effect.mapError(storageError));
    const row = rows[0];
    if (row === undefined) return yield* notFound(`Comment ${input.commentId} was not found.`);
    const at = yield* nowIso;
    yield* sql`
      UPDATE research_review_comments SET state = ${input.state}, updated_at = ${at}
      WHERE comment_id = ${input.commentId}
    `.pipe(Effect.mapError(storageError));
    return yield* reviewGet({ reportId: ResearchReportId.make(row.reportId) });
  });

  const reviewRoundStart = Effect.fn("ResearchReview.reviewRoundStart")(function* (
    input: ResearchReviewRoundStartInput,
  ) {
    const round = yield* currentRound(input.reportId);
    if (round.round !== input.expectedRound)
      return yield* new ResearchError({
        reason: "revision_conflict",
        message: `The current review round is ${researchRoundLabel(round.round)}.`,
      });
    if (round.closedAt !== null)
      return yield* stateConflict("The current round is already closed.");
    const latest = yield* latestVersion(input.reportId);
    const nextMarkdown = yield* markdownOf(input.reportId, latest.version);
    const review = yield* reviewGet({ reportId: input.reportId });
    const carried = review.comments.filter((comment) => comment.state === "open");
    const sources = new Map<number, Array<(typeof carried)[number]>>();
    for (const comment of carried) {
      const version =
        comment.placement.status === "drifted" ? comment.anchor.version : comment.placement.version;
      sources.set(version, [...(sources.get(version) ?? []), comment]);
    }
    const nextRound = round.round + 1;
    const placements: Array<{ readonly commentId: string; readonly placement: Placement }> = [];
    for (const [version, comments] of sources) {
      const previous = yield* markdownOf(input.reportId, version);
      const lineAnchors = comments.map((comment) =>
        comment.placement.status === "drifted"
          ? {
              lineStart: comment.anchor.lineStart,
              lineEnd: comment.anchor.lineEnd,
              text: comment.anchor.text,
              quote: comment.anchor.quote,
            }
          : {
              lineStart: comment.placement.lineStart,
              lineEnd: comment.placement.lineEnd,
              text: anchorText(previous, comment.placement.lineStart, comment.placement.lineEnd),
              quote: comment.anchor.quote,
            },
      );
      const results = yield* anchors.reanchor({
        previous,
        next: nextMarkdown,
        anchors: lineAnchors,
      });
      comments.forEach((comment, index) => {
        const result = results[index];
        if (result !== undefined)
          placements.push({
            commentId: comment.id,
            placement: placementForRound(result, nextRound, latest.version),
          });
      });
    }
    yield* transaction(
      Effect.gen(function* () {
        const at = yield* nowIso;
        const closed = yield* sql`
          UPDATE research_review_rounds SET closed_at = ${at}
          WHERE report_id = ${input.reportId} AND round = ${round.round} AND closed_at IS NULL
          RETURNING round
        `;
        if (closed.length === 0)
          return yield* new ResearchError({
            reason: "revision_conflict",
            message: "Another round was started at the same time.",
          });
        yield* sql`
          INSERT INTO research_review_rounds (report_id, round, version, opened_at, closed_at)
          VALUES (${input.reportId}, ${nextRound}, ${latest.version}, ${at}, NULL)
        `;
        yield* Effect.forEach(placements, (item) =>
          insertPlacement(item.commentId, item.placement, true),
        );
      }),
    );
    return yield* reviewGet({ reportId: input.reportId });
  });

  return {
    latestVersion,
    reportPublish,
    reportList,
    reportRead,
    withOwnedReport,
    reviewGet,
    reviewCommentAdd,
    reviewCommentSetState,
    reviewRoundStart,
  };
};
