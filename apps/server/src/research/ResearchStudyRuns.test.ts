import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { assert, it } from "@effect/vitest";
import {
  RESEARCH_WS_METHODS,
  type ResearchStudyRun,
  type ResearchStudySetupInput,
} from "@ntpo/contracts";
import * as HostProcess from "@ntpo/shared/HostProcess";
import { SpawnExecutableResolution } from "@ntpo/shared/shell";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { make as makeProcessRunner } from "../processRunner.ts";
import { app, dbFile, host, project, projectId } from "./ResearchAllocation.testkit.ts";
import {
  awaitFile,
  pairDesktopSession,
  rpcClient,
  setupInput,
  studyRepository,
} from "./ResearchStudyFlow.testkit.ts";

const metricCommand = (value: number) => `echo "median_ms=${value}"`;

const realInput = (overrides: Partial<ResearchStudySetupInput> = {}): ResearchStudySetupInput => ({
  ...setupInput(projectId),
  baselineCommand: metricCommand(12),
  experimentCommand: metricCommand(9),
  followUpCommand: metricCommand(8),
  targets: [
    { targetId: "local-machine", label: "로컬 장비", mode: "local" as const, allowed: true },
  ],
  budgetCeiling: 60000,
  ...overrides,
});

const workspaceOf = (run: ResearchStudyRun | null) => {
  if (!run?.workspace) throw new Error("Run has no workspace.");
  return run.workspace;
};

const pidGone = Effect.fn("ResearchStudyRunsTest.pidGone")(function* (workspace: string) {
  const runner = yield* makeProcessRunner();
  if (yield* HostProcess.isWindows) {
    const fs = yield* FileSystem.FileSystem;
    const nativePids = (yield* fs.readFileString(workspace + "/native-pids")).trim();
    assert.match(nativePids, /^\d+\s+\d+\s+\d+$/u);
    const result = yield* runner.run({
      command: "powershell.exe",
      args: [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        [
          "$ErrorActionPreference = 'Stop'",
          "foreach ($processId in $env:NTPO_TEST_PIDS.Split(',')) {",
          "  try { $p = [Diagnostics.Process]::GetProcessById([int]$processId) }",
          "  catch [ArgumentException] { Write-Output $processId; continue }",
          "  try { $p.WaitForExit(); Write-Output $processId } finally { $p.Dispose() }",
          "}",
        ].join("\n"),
      ],
      env: { NTPO_TEST_PIDS: nativePids.split(/\s+/u).join(",") },
    });
    assert.equal(result.code, 0, result.stderr);
    assert.deepStrictEqual(result.stdout.trim().split(/\s+/u), nativePids.split(/\s+/u));
    return;
  }
  yield* runner.run({ command: "/usr/bin/pidwait", args: ["-F", workspace + "/pid"] });
});

const counts = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<{ runs: number; grants: number; intents: number; revisions: number }>`
    SELECT
      (SELECT COUNT(*) FROM research_study_runs) runs,
      (SELECT COUNT(*) FROM research_allocation_grants) grants,
      (SELECT COUNT(*) FROM research_job_intents) intents,
      (SELECT COUNT(*) FROM research_study_revisions) revisions
  `;
  return row;
});

it.live("preserves the plan and budget when Git for Windows is missing", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](realInput({ locale: "ko" }));
      const before = yield* counts;
      const result = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "no-git",
      }).pipe(Effect.flip);
      assert.include(result.message, "Git for Windows");
      assert.deepStrictEqual(yield* counts, before);
      const after = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
      assert.equal(after.questions[0]?.status, "open");
      assert.equal(after.account?.available, state.account?.available);
      assert.equal(after.account?.held, 0);
    }).pipe(
      Effect.provide(app(file)),
      Effect.provideService(HostProcess.Platform, "win32"),
      Effect.provideService(SpawnExecutableResolution, () => undefined),
    );
  }).pipe(Effect.provide(host)),
);

it.live("rejects unsupported local paths before the decision and budget reservation", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const sql = yield* SqlClient.SqlClient;
      const unsupported = "\\\\server\\share\\project";
      yield* sql`UPDATE projection_projects SET workspace_root=${unsupported} WHERE project_id=${projectId}`;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
        realInput({ locale: "en", workspaceMode: "project_cwd" }),
      );
      const before = yield* counts;
      const result = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "unsupported-path",
      }).pipe(Effect.flip);
      assert.deepStrictEqual(yield* counts, before);
      assert.include(result.message, "absolute");
      const after = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
      assert.equal(after.questions[0]?.status, "open");
      assert.equal(after.account?.available, state.account?.available);
      assert.equal(after.account?.held, 0);
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.live("does not run a worktree plan in the source folder when Git cannot isolate it", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const sql = yield* SqlClient.SqlClient;
      const nonRepository = (yield* Path.Path).dirname(file);
      yield* sql`UPDATE projection_projects SET workspace_root=${nonRepository} WHERE project_id=${projectId}`;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
        realInput({ workspaceMode: "worktree" }),
      );
      const answer = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "isolation-error",
      });
      yield* awaitFile(workspaceOf(answer.run) + "/done");
      const result = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      assert.isNull(result.runs[0]?.baselineValue);
      assert.isNull(result.runs[0]?.conditionValue);
      assert.equal(result.account?.held, 0);
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.live(
  "runs the confirmed plan in the background, checks it, updates the report and asks the next question",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const client = yield* rpcClient(yield* pairDesktopSession);
        const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](realInput());
        const plan = state.questions[0]!;
        const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: plan.id,
          action: "confirm",
          optionId: "o1",
          idempotencyKey: "plan-1",
        });
        assert.equal(confirmed.run?.status, "running");
        const workspace = workspaceOf(confirmed.run);
        const replay = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: plan.id,
          action: "confirm",
          optionId: "o1",
          idempotencyKey: "plan-2",
        });
        assert.isTrue(replay.alreadyApplied);
        yield* awaitFile(workspace + "/done");

        const ticked = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
        yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
        const run = ticked.runs[0]!;
        assert.equal(run.status, "completed");
        assert.equal(run.baselineValue, 12);
        assert.equal(run.conditionValue, 9);
        assert.equal(run.followUpValue, 8);
        assert.isTrue(run.checks?.every((check) => check.status === "passed"));
        assert.deepStrictEqual(yield* counts, { runs: 1, grants: 1, intents: 1, revisions: 2 });

        const next = ticked.questions.find((q) => q.status === "open")!;
        assert.equal(next.kind, "next_step");
        assert.equal(next.options[0]?.purpose, "replication");
        assert.equal(ticked.account?.held, 0);
        assert.isAbove(ticked.account?.available ?? 0, 0);

        const doc = yield* client[RESEARCH_WS_METHODS.reportRead]({
          reportId: ticked.latestReportId!,
        });
        const report = yield* client[RESEARCH_WS_METHODS.reportRead]({
          reportId: ticked.latestReportId!,
          version: doc.version.version,
          study: { schema: 1, projectId, shellDigest: doc.version.sha256 },
        });
        assert.equal(report.study?.material.execution, "completed");
        assert.equal(report.study?.material.replication, "not_requested");
        assert.isTrue(report.study?.comparable);
        assert.equal(report.study?.assessment, "supported");
        assert.equal(report.study?.material.comparison.condition?.value, 9);

        const replicate = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: next.id,
          action: "confirm",
          optionId: "o1",
          idempotencyKey: "replicate-1",
        });
        yield* awaitFile(workspaceOf(replicate.run) + "/done");
        const after = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
        const replicated = after.runs.find((r) => r.runId === replicate.run?.runId)!;
        assert.equal(replicated.status, "completed");
        assert.isNull(replicated.followUpValue ?? null);
        const doc2 = yield* client[RESEARCH_WS_METHODS.reportRead]({
          reportId: after.latestReportId!,
        });
        const report2 = yield* client[RESEARCH_WS_METHODS.reportRead]({
          reportId: after.latestReportId!,
          version: doc2.version.version,
          study: { schema: 1, projectId, shellDigest: doc2.version.sha256 },
        });
        assert.equal(report2.study?.material.replication, "requested");

        const last = after.questions.find((q) => q.status === "open")!;
        const wrap = last.options.find((o) => o.conditionLabel === "wrap-up")!;
        yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: last.id,
          action: "confirm",
          optionId: wrap.id,
          idempotencyKey: "wrap-1",
        });
        const closed = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
        assert.equal(closed.study?.status, "completed");
        assert.deepStrictEqual(yield* counts, { runs: 2, grants: 2, intents: 2, revisions: 3 });
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);

it.live("stores a run measured in mixed time units in the study's own unit", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
        realInput({
          baselineCommand: 'echo "median_ms=1.2 s"',
          experimentCommand: 'echo "median_ms=900 ms"',
          followUpCommand: 'echo "median_ms=0.8 s"',
        }),
      );
      const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "mixed-units",
      });
      yield* awaitFile(workspaceOf(confirmed.run) + "/done");
      const run = (yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId })).runs[0]!;
      assert.deepInclude(run, {
        status: "completed",
        unit: "ms",
        baselineValue: 1200,
        conditionValue: 900,
        followUpValue: 800,
      });
      const sql = yield* SqlClient.SqlClient;
      const entries = yield* sql`
        SELECT verdict, server_label, run_id FROM research_experiment_log
      `;
      assert.deepStrictEqual(
        entries.map((entry) => ({ ...entry })),
        [{ verdict: "success", server_label: "로컬 장비", run_id: run.runId }],
      );
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.live("skips follow-up when one of two repetitions has no metric", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
        realInput({
          samples: 2,
          experimentCommand: 'case "$NTPO_METRICS_FILE" in *.sample-1.*) echo median_ms=9;; esac',
        }),
      );
      const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "missing-second",
      });
      yield* awaitFile(workspaceOf(confirmed.run) + "/done");
      const fs = yield* FileSystem.FileSystem;
      assert.isTrue(yield* fs.exists(workspaceOf(confirmed.run) + "/s3.skipped"));
      assert.isFalse(yield* fs.exists(workspaceOf(confirmed.run) + "/s3.exit"));
      const ticked = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      assert.isNull(ticked.runs[0]?.conditionValue);
      assert.isNull(ticked.runs[0]?.followUpValue ?? null);
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.live("stops before the experiment when the baseline spends the 30 ms reservation", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
        realInput({
          baselineCommand:
            "i=0; while [ $i -lt 400000 ]; do i=$((i+1)); done; " + metricCommand(12),
          budgetCeiling: 100,
        }),
      );
      const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "baseline-overrun",
      });
      const workspace = workspaceOf(confirmed.run);
      yield* awaitFile(workspace + "/done");
      const fs = yield* FileSystem.FileSystem;
      assert.equal((yield* fs.readFileString(workspace + "/overrun")).trim(), "2");
      assert.isFalse(yield* fs.exists(workspace + "/s2.out"));
      const ticked = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      const run = ticked.runs[0]!;
      assert.equal(run.reserved, 30);
      assert.isAbove(run.spent ?? 0, 30);
      assert.equal(run.baselineValue, 12);
      assert.isNull(run.conditionValue);
      assert.isNull(run.followUpValue ?? null);
      assert.equal(run.checks?.find((c) => c.name === "within_budget")?.status, "failed");
      assert.equal(ticked.account?.held, 0);
      assert.equal(ticked.account?.spent, 30);
      assert.equal(ticked.questions.find((q) => q.status === "open")?.kind, "budget_overrun");
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.live(
  "holds an improving run in the experiment log when a budget overrun makes its report inconclusive",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const client = yield* rpcClient(yield* pairDesktopSession);
        const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](realInput());
        const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: state.questions[0]!.id,
          action: "confirm",
          optionId: "o1",
          idempotencyKey: "improvement-over-budget",
        });
        const workspace = workspaceOf(confirmed.run);
        yield* awaitFile(workspace + "/done");
        // Supply deterministic CPU usage for the last step before reconciliation.
        yield* (yield* FileSystem.FileSystem).writeFileString(
          workspace + "/s3.exit",
          "0 61000 61000",
        );
        const ticked = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
        const run = ticked.runs[0]!;
        assert.equal(run.checks?.find((c) => c.name === "within_budget")?.status, "failed");
        const reportId = ticked.latestReportId!;
        const { version } = yield* client[RESEARCH_WS_METHODS.reportRead]({ reportId });
        const { study } = yield* client[RESEARCH_WS_METHODS.reportRead]({
          reportId,
          version: version.version,
          study: { schema: 1, projectId, shellDigest: version.sha256 },
        });
        assert.equal(study?.material.proposedAssessment, "supported");
        assert.equal(study?.assessment, "inconclusive");
        const sql = yield* SqlClient.SqlClient;
        const [entry] =
          yield* sql`SELECT verdict, result, thread_id FROM research_experiment_log WHERE run_id=${run.runId}`;
        assert.equal(entry?.verdict, "hold");
        assert.include(String(entry?.result ?? ""), "(inconclusive)");
        assert.notInclude(String(entry?.result ?? ""), "(supported)");
        assert.equal(entry?.thread_id ?? null, ticked.study?.threadId ?? null);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);

it.live("reports missing metrics and an app budget overrun instead of hiding them", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
        realInput({
          // Leave room for the Git Bash worker to start. The experiment itself
          // must run to completion and exhaust the reservation in this case.
          experimentCommand:
            "i=0; while [ $i -lt 1200000 ]; do i=$((i+1)); done; echo finished-without-metric",
          followUpCommand: metricCommand(5),
          budgetCeiling: 1000,
        }),
      );
      const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "plan-1",
      });
      yield* awaitFile(workspaceOf(confirmed.run) + "/done");
      const ticked = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      const run = ticked.runs[0]!;
      assert.equal(run.status, "completed");
      assert.equal(run.baselineValue, 12);
      assert.equal(run.reserved, 300);
      assert.equal(run.stdoutTail.trim(), "finished-without-metric");
      assert.isAbove(run.spent ?? 0, run.reserved ?? 0);
      assert.isNull(run.conditionValue);
      assert.isNull(run.followUpValue ?? null);
      const statuses = (run.checks ?? []).map((c) => c.status);
      assert.include(statuses, "missing");
      assert.include(statuses, "failed");
      assert.equal(ticked.questions.find((q) => q.status === "open")?.kind, "budget_overrun");
      const doc = yield* client[RESEARCH_WS_METHODS.reportRead]({
        reportId: ticked.latestReportId!,
      });
      const report = yield* client[RESEARCH_WS_METHODS.reportRead]({
        reportId: ticked.latestReportId!,
        version: doc.version.version,
        study: { schema: 1, projectId, shellDigest: doc.version.sha256 },
      });
      assert.equal(report.study?.assessment, "inconclusive");
      assert.isFalse(report.study?.comparable);
      assert.include(
        report.study?.material.limitation ?? "",
        state.study?.locale === "ko" ? "후속 탐색 건너뜀" : "Follow-up skipped",
      );
      assert.deepStrictEqual(yield* counts, { runs: 1, grants: 1, intents: 1, revisions: 2 });
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.live("does not count measured CPU ms against a currency reservation as a budget overrun", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
        realInput({
          experimentCommand:
            "i=0; while [ $i -lt 400000 ]; do i=$((i+1)); done; " + metricCommand(9),
          followUpCommand: metricCommand(8),
          budgetUnit: "usd_micros",
          budgetCeiling: 100,
        }),
      );
      const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "plan-1",
      });
      yield* awaitFile(workspaceOf(confirmed.run) + "/done");
      const ticked = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      const run = ticked.runs[0]!;
      assert.equal(run.status, "completed");
      assert.isAbove(run.spent ?? 0, run.reserved ?? 0);
      assert.equal(run.checks?.find((check) => check.name === "within_budget")?.status, "passed");
      assert.equal(ticked.questions.find((q) => q.status === "open")?.kind, "next_step");
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.live("cancels a background run once, keeps the budget record and never starts it again", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const { workDir, git } = yield* studyRepository;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`UPDATE projection_projects SET workspace_root=${workDir} WHERE project_id=${projectId}`;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
        realInput({
          workspaceMode: "worktree",
          samples: 2,
          baselineCommand: [
            'case "$NTPO_METRICS_FILE" in',
            "*.sample-1.*) i=0; while [ $i -lt 100000 ]; do i=$((i+1)); done; echo median_ms=1; exit 0;;",
            "esac",
            "sleep 30 &",
            "child=$!",
            'if [ -r "/proc/$$/winpid" ]; then',
            '  printf "%s %s %s\\n" "$(cat /proc/$PPID/winpid)" "$(cat /proc/$$/winpid)" "$(cat /proc/$child/winpid)" > "$NTPO_RUN_DIR/native-pids"',
            "fi",
            'touch "$NTPO_RUN_DIR/cancellable"',
            'wait "$child" && touch "$NTPO_RUN_DIR/continued"',
            "echo median_ms=1",
          ].join("\n"),
        }),
      );
      const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "plan-1",
      });
      const workspace = workspaceOf(confirmed.run);
      yield* awaitFile(workspace + "/cancellable");
      const cancelled = yield* client[RESEARCH_WS_METHODS.studyRunCancel]({
        projectId,
        runId: confirmed.run!.runId,
      });
      assert.equal(cancelled.status, "cancel_requested");
      yield* pidGone(workspace);
      const fs = yield* FileSystem.FileSystem;
      assert.isFalse(yield* fs.exists(workspace + "/continued"));
      assert.isFalse(yield* fs.exists(workspace + "/work"));
      assert.equal(
        (yield* git("worktree", "list", "--porcelain")).match(/^worktree /gmu)?.length,
        1,
      );
      const ticked = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      assert.equal(ticked.runs[0]?.status, "stopped");
      assert.isAbove(ticked.runs[0]?.spent ?? 0, 0);
      assert.isNull(ticked.runs[0]?.baselineValue);
      assert.equal(ticked.account?.held, 0);
      assert.equal(ticked.account?.uncertain, 0);
      const again = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "plan-after-cancel",
      });
      assert.isTrue(again.alreadyApplied);
      assert.deepStrictEqual(yield* counts, { runs: 1, grants: 1, intents: 1, revisions: 2 });
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.live(
  "runs the quick check once without follow-up and warns that uncommitted edits were left out of the worktree",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const { workDir } = yield* studyRepository;
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString(workDir + "/input.txt", "edited but not committed");
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE projection_projects SET workspace_root=${workDir} WHERE project_id=${projectId}`;
        const client = yield* rpcClient(yield* pairDesktopSession);
        const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
          realInput({
            locale: "en",
            workspaceMode: "worktree",
            samples: 3,
            baselineCommand: 'echo "median_ms=$(cat input.txt | wc -c)"',
          }),
        );
        const quick = state.questions[0]!.options.find((o) => o.id === "o2")!;
        assert.equal(quick.samplesOverride, 1);
        assert.isTrue(quick.skipFollowUp);
        const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: state.questions[0]!.id,
          action: "confirm",
          optionId: "o2",
          idempotencyKey: "quick-1",
        });
        const workspace = workspaceOf(confirmed.run);
        yield* awaitFile(workspace + "/done");
        assert.isFalse(yield* fs.exists(workspace + "/step-3.sh"));
        assert.isFalse(yield* fs.exists(workspace + "/s1.sample-1.out"));
        const ticked = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
        const run = ticked.runs[0]!;
        assert.equal(run.status, "completed");
        // The committed HEAD holds "original" (8 bytes), not the uncommitted edit.
        assert.equal(run.baselineValue, 8);
        assert.isNull(run.followUpValue ?? null);
        assert.notInclude(run.checks?.map((c) => c.name) ?? [], "follow_up_metric");
        const doc = yield* client[RESEARCH_WS_METHODS.reportRead]({
          reportId: ticked.latestReportId!,
        });
        const report = yield* client[RESEARCH_WS_METHODS.reportRead]({
          reportId: ticked.latestReportId!,
          version: doc.version.version,
          study: { schema: 1, projectId, shellDigest: doc.version.sha256 },
        });
        assert.include(
          report.study?.material.limitation ?? "",
          "The source repository had 1 uncommitted change; the isolated worktree measured only the committed HEAD",
        );
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);

it.live("releases uncertain budget reservation when cancelling an unrecoverable unknown run", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](realInput());
      const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "plan-unknown-1",
      });
      const workspace = workspaceOf(confirmed.run);
      yield* awaitFile(workspace + "/done");
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        UPDATE research_study_runs
        SET status='unknown', execution='unknown', transport_note='supervisor_gone'
        WHERE run_id=${confirmed.run!.runId}
      `;
      yield* sql`
        UPDATE research_job_attempts SET state='unknown' WHERE attempt_id=${confirmed.run!.attemptId}
      `;
      const before = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
      assert.isAbove(before.account?.uncertain ?? 0, 0);

      const cancelled = yield* client[RESEARCH_WS_METHODS.studyRunCancel]({
        projectId,
        runId: confirmed.run!.runId,
      });
      assert.equal(cancelled.status, "stopped");
      const after = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
      assert.equal(after.account?.uncertain, 0);
      assert.equal(after.account?.available, after.account?.capacity);
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

it.live(
  "collects structured JSON metrics, runs multi-sample loops natively, and detects unit mismatch",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const client = yield* rpcClient(yield* pairDesktopSession);
        const jsonRun = yield* client[RESEARCH_WS_METHODS.studyConfigure](
          realInput({
            samples: 3,
            baselineCommand:
              'printf \'{"metrics":{"median_ms":{"value":15,"unit":"ms"}}}\' > "$NTPO_METRICS_FILE"',
            experimentCommand:
              'echo \'NTPO_METRICS_JSON:{"metrics":{"median_ms":{"value":10,"unit":"ms"}}}\'',
            followUpCommand: null,
          }),
        );
        const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: jsonRun.questions[0]!.id,
          action: "confirm",
          optionId: "o1",
          idempotencyKey: "json-multi-1",
        });
        yield* awaitFile(workspaceOf(confirmed.run) + "/done");
        const ticked = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
        const run = ticked.runs[0]!;
        assert.equal(run.status, "completed");
        assert.equal(run.baselineValue, 15);
        assert.equal(run.conditionValue, 10);
        assert.equal(run.checks?.find((c) => c.name === "units_comparable")?.status, "passed");

        const mismatchRun = yield* client[RESEARCH_WS_METHODS.studyConfigure](
          realInput({
            baselineCommand: 'echo "median_ms=15 ms"',
            experimentCommand: 'echo "median_ms=10 MB"',
            followUpCommand: null,
          }),
        );
        const confirmedMismatch = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: mismatchRun.questions[0]!.id,
          action: "confirm",
          optionId: "o1",
          idempotencyKey: "unit-mismatch-1",
        });
        yield* awaitFile(workspaceOf(confirmedMismatch.run) + "/done");
        const tickedMismatch = yield* client[RESEARCH_WS_METHODS.studyTick]({
          projectId,
          studyId: mismatchRun.study!.studyId,
        });
        assert.equal(
          tickedMismatch.runs[0]?.checks?.find((c) => c.name === "units_comparable")?.status,
          "failed",
        );
        assert.isNull(tickedMismatch.runs[0]?.conditionValue);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);

it.live("publishes completed sample means and in-flight logs before the next command exits", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const fs = yield* FileSystem.FileSystem;
      const client = yield* rpcClient(yield* pairDesktopSession);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
        realInput({
          samples: 3,
          experimentCommand: [
            'case "$NTPO_METRICS_FILE" in',
            "*.sample-1.*) echo median_ms=10;;",
            "*.sample-2.*) echo median_ms=6;;",
            '*) echo waiting; echo warning >&2; touch "$NTPO_RUN_DIR/ready"; i=0; while [ ! -e "$NTPO_RUN_DIR/resume" ] && [ "$i" -lt 120 ]; do sleep 0.05; i=$((i+1)); done; echo median_ms=5;;',
            "esac",
          ].join("\n"),
        }),
      );
      const answer = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "progress-test",
      });
      const workspace = workspaceOf(answer.run);
      yield* awaitFile(workspace + "/ready");
      const now = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      yield* fs.writeFileString(workspace + "/resume", "");
      const live = now.runs[0]!;
      assert.equal(live.status, "running");
      assert.equal(live.liveProgress?.currentStep, 2);
      assert.isTrue((live.liveProgress?.stepElapsedMs ?? -1) >= 0);
      assert.equal(live.liveProgress?.hasFollowUp, true);
      assert.equal(live.liveProgress?.reviewing, false);
      assert.equal(live.liveProgress?.completedSamples, 2);
      assert.equal(live.liveProgress?.totalSamples, 3);
      assert.equal(live.liveProgress?.partialBaseline, 12);
      assert.equal(live.liveProgress?.partialCondition, 8);
      assert.isTrue((live.liveProgress?.stepStartedAt ?? 0) > 0);
      assert.include(live.stdoutTail, "waiting");
      assert.include(live.stderrTail, "warning");
      assert.isNull(live.conditionValue);
      yield* awaitFile(workspace + "/done");
      const done = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      assert.isUndefined(done.runs[0]?.liveProgress);
      assert.equal(done.runs[0]?.conditionValue, 7);
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);
