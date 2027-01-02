import { EXPERIMENT_LOG_MAX_ENTRIES_PER_PROJECT, type ResearchReportId } from "@ntpo/contracts";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import { nowIso } from "../researchRows.ts";
import { publishStudyRevision, studyReportTitle } from "../ResearchStudyReports.ts";
import {
  decodeLedgerScope,
  type QuestionRow,
  type RunRow,
  type StudyRow,
} from "../researchStudyFlowModel.ts";
import type { ChainStatus, ChainStepState } from "./chainScript.ts";
import { summarizeTable } from "./summarizeTable.ts";
import { STEP_LABEL } from "./studyChecks.ts";
import type { Verdict } from "./studyJudge.ts";

export interface RunTarget {
  readonly id: string;
  readonly label: string;
  readonly mode: "local" | "ssh";
  readonly sshHost: string | null;
}

// The status script reads at most this many bytes of each file, and only the tail of stdout.
const CAPTURE_LIMIT = { metricsJson: 16384, samplesJsonl: 32768, stdout: 4096 } as const;

const stepArtifacts = (step: ChainStepState | null) =>
  Object.fromEntries(
    (["metricsJson", "samplesJsonl", "stdout"] as const).flatMap((name) => {
      const text = step?.[name];
      if (!text) return [];
      const byteLength = Buffer.byteLength(text);
      return [
        [
          name,
          {
            sha256: sha256Hex(text),
            byteLength,
            ...(byteLength >= CAPTURE_LIMIT[name] ? { atCaptureLimit: true } : {}),
          },
        ],
      ];
    }),
  );

const tableSummaries = (steps: ChainStatus["steps"]) => {
  const found = ([1, 2, 3] as const).flatMap((n) => {
    const summary = steps[n] && summarizeTable(steps[n]);
    return summary ? [[STEP_LABEL[n], summary] as const] : [];
  });
  return found.length > 0 ? { tableSummary: Object.fromEntries(found) } : {};
};

export const stepSummary = (
  status: ChainStatus,
  overrun: boolean,
  target: RunTarget,
  recipeDigest: string,
) =>
  canonicalJson({
    steps: ([1, 2, 3] as const).map((n) => {
      const step = status.steps[n];
      return {
        step: STEP_LABEL[n],
        state: step ? { code: step.code, wallMs: step.wallMs, cpuMs: step.cpuMs } : null,
      };
    }),
    overrun,
    followUpSkipped: status.followUpSkipped,
    targetId: target.id,
    targetLabel: target.label,
    targetMode: target.mode,
    ...(target.sshHost ? { sshHost: target.sshHost } : {}),
    recipeDigest,
    artifacts: {
      baseline: stepArtifacts(status.steps[1]),
      condition: stepArtifacts(status.steps[2]),
      follow_up: stepArtifacts(status.steps[3]),
    },
    ...tableSummaries(status.steps),
  });

const LOG_VERDICT = {
  supported: "success",
  contradicted: "failure",
  inconclusive: "hold",
  unassessed: "hold",
} as const;

export const recordRunExperimentLog = Effect.fn("ResearchStudyRuns.logSettled")(function* (
  study: StudyRow,
  run: RunRow,
  judged: Pick<Verdict, "evaluation" | "material">,
  target: RunTarget,
  at: number,
) {
  const sql = yield* SqlClient.SqlClient;
  const [active] = yield* sql<{ total: number }>`
    SELECT count(*) AS total FROM research_experiment_log
    WHERE project_id=${run.project_id} AND deleted_at IS NULL
  `;
  if ((active?.total ?? 0) >= EXPERIMENT_LOG_MAX_ENTRIES_PER_PROJECT) {
    yield* Effect.logWarning("Experiment log is full; the settled run was not added.", {
      runId: run.run_id,
    });
    return;
  }
  const { assessment, overrun, checks } = judged.evaluation;
  const forcedHold = overrun || checks.some((check) => check.status !== "passed");
  const verdict = forcedHold ? "hold" : LOG_VERDICT[assessment];
  const loggedAssessment = forcedHold && assessment !== "unassessed" ? "inconclusive" : assessment;
  const settledAt = Option.map(DateTime.make(at), DateTime.formatIso);
  const createdAt = Option.isSome(settledAt) ? settledAt.value : yield* nowIso;
  yield* sql`
    INSERT INTO research_experiment_log ${sql.insert({
      entry_id: "exp_run_" + sha256Hex(run.run_id).slice(0, 24),
      project_id: run.project_id,
      thread_id: study.thread_id,
      revision: 1,
      verdict,
      do_not_retry: 0,
      title: studyReportTitle(study.hypothesis),
      hypothesis: study.hypothesis,
      change_text: run.condition_label,
      result: `${judged.material.interpretation} (${loggedAssessment})`,
      server_label: target.sshHost ? `${target.label} (${target.sshHost})` : target.label,
      study_id: run.study_id,
      run_id: run.run_id,
      created_at: createdAt,
      updated_at: createdAt,
    })}
    ON CONFLICT(entry_id) DO NOTHING
  `;
});

export const publishRunReport = Effect.fn("ResearchStudyRuns.publish")(function* (
  study: StudyRow,
  run: RunRow,
  material: unknown,
  evidence: unknown,
) {
  const sql = yield* SqlClient.SqlClient;
  const scope = yield* decodeLedgerScope({
    projectId: study.project_id,
    authorityId: study.authority_id,
  });
  const [question] =
    yield* sql<QuestionRow>`SELECT * FROM research_questions_v2 WHERE question_id=${run.question_id}`;
  if (!question?.challenge_id) return null;
  const reportId = study.report_id as ResearchReportId | null;
  const [head] = reportId
    ? yield* sql<{ version: number; digest: string }>`
        SELECT version, digest FROM research_study_revisions
        WHERE report=${reportId} AND authority=${study.authority_id} ORDER BY version DESC LIMIT 1`
    : [];
  const published = yield* publishStudyRevision(
    scope,
    question.challenge_id,
    material,
    evidence,
    reportId && head ? { reportId, version: head.version, digest: head.digest } : undefined,
  );
  if (!reportId)
    yield* sql`UPDATE research_studies SET report_id=${published.shell.reportId} WHERE study_id=${study.study_id}`;
  return published.shell.reportId;
});
