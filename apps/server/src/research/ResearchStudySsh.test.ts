import { assert, it } from "@effect/vitest";
import { RESEARCH_WS_METHODS, type ResearchStudySetupInput } from "@ntpo/contracts";
import { sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { app, dbFile, host, project, projectId } from "./ResearchAllocation.testkit.ts";
import * as Monitor from "./ResearchStudyMonitor.ts";
import { REMOTE_RUN_ROOT } from "./ResearchStudyRuns.ts";
import {
  awaitFile,
  pairDesktopSession,
  rpcClient,
  setupInput,
} from "./ResearchStudyFlow.testkit.ts";
import { loopbackSsh } from "./ResearchStudySsh.testkit.ts";

const gated = (value: number) =>
  `while [ ! -e "$HOME/../gate" ]; do sleep 0.1; done; echo "median_ms=${value}"`;

const input = (overrides: Partial<ResearchStudySetupInput>): ResearchStudySetupInput => ({
  ...setupInput(projectId),
  baselineCommand: 'echo "median_ms=12"',
  experimentCommand: 'echo "median_ms=9"',
  budgetCeiling: 60000,
  targets: [{ targetId: "local-machine", label: "Local", mode: "local", allowed: true }],
  ...overrides,
});

const counts = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<{ runs: number; intents: number }>`
    SELECT (SELECT COUNT(*) FROM research_study_runs) runs,
           (SELECT COUNT(*) FROM research_job_intents) intents
  `;
  return row;
});

it.live(
  "places by policy on a loopback SSH target, survives an SSH drop and recovers the same job",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      const ssh = yield* loopbackSsh();
      yield* ssh.start;
      yield* Effect.gen(function* () {
        yield* project;
        const client = yield* rpcClient(yield* pairDesktopSession);
        const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
          input({
            hypothesis: "A smaller loop runs faster",
            experimentCommand: gated(9),
            policy: "throughput-fairness",
            locale: "en",
            targets: [
              { targetId: "local-machine", label: "Local", mode: "local", allowed: true },
              {
                targetId: "ssh-loopback",
                label: "SSH loopback",
                mode: "ssh",
                allowed: true,
                slots: 4,
                sshHost: ssh.alias,
                sshConfigFile: ssh.configFile,
              },
            ],
          }),
        );
        const plan = state.questions[0]!;
        assert.equal(plan.options[0]?.targetId, "ssh-loopback");
        assert.equal(plan.options[2]?.targetId, "local-machine");
        assert.notMatch(
          plan.question + plan.summary + plan.options.map((o) => o.label).join(),
          /[가-힣]/u,
        );
        yield* client[RESEARCH_WS_METHODS.studyCoordinatorSet]({
          projectId,
          studyId: state.study!.studyId,
          coordinatorMode: "ssh",
        });
        const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
          projectId,
          questionId: plan.id,
          action: "confirm",
          optionId: "o1",
          idempotencyKey: "ssh-1",
        });
        assert.equal(confirmed.run?.targetMode, "ssh");
        assert.equal(confirmed.run?.status, "running");
        assert.include(confirmed.run?.placementReason ?? "", "Many experiments");
        const remote = ssh.remoteHome + "/" + REMOTE_RUN_ROOT + "/" + confirmed.run!.runId;
        yield* awaitFile(remote + "/s2.out");

        yield* ssh.stop;
        const dropped = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
        assert.equal(dropped.runs[0]?.status, "unknown");
        assert.equal(dropped.runs[0]?.transportState, "disconnected");

        yield* ssh.start;
        const back = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
        assert.equal(back.runs[0]?.status, "running");
        assert.equal(back.runs[0]?.runId, confirmed.run!.runId);

        yield* (yield* FileSystem.FileSystem).writeFileString(remote + "/gate", "");
        yield* awaitFile(remote + "/done");
        const done = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
        assert.equal(done.runs[0]?.status, "completed");
        assert.equal(done.runs[0]?.conditionValue, 9);
        assert.deepStrictEqual(
          (yield* (yield* FileSystem.FileSystem).readDirectory(
            ssh.remoteHome + "/" + REMOTE_RUN_ROOT,
          )).length,
          1,
        );
        assert.deepStrictEqual(yield* counts, { runs: 1, intents: 1 });
        assert.notMatch(done.questions[0]?.question ?? "", /[가-힣]/u);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);

it.live("pauses new placement without a coordinator and reconciles before resuming", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    yield* Effect.gen(function* () {
      yield* project;
      const session = yield* pairDesktopSession;
      const client = yield* rpcClient(session);
      const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
        input({ coordinatorMode: "absent" }),
      );
      assert.equal(state.coordinator.status, "paused_no_coordinator");
      const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId,
        questionId: state.questions[0]!.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "absent-1",
      });
      assert.equal(confirmed.run?.status, "queued");
      assert.isNull(confirmed.run?.workspace ?? null);
      const paused = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      assert.equal(paused.runs[0]?.status, "queued");
      assert.equal(paused.study?.status, "paused");

      const resumed = yield* client[RESEARCH_WS_METHODS.studyCoordinatorSet]({
        projectId,
        studyId: state.study!.studyId,
        coordinatorMode: "local",
      });
      assert.equal(resumed.coordinator.status, "reconciling");
      const reopened = yield* rpcClient(session);
      const dispatched = yield* reopened[RESEARCH_WS_METHODS.studyTick]({ projectId });
      assert.equal(dispatched.coordinator.status, "active");
      const run = dispatched.runs[0]!;
      assert.include(["running", "completed"], run.status);
      yield* awaitFile(run.workspace + "/done");
      const finished = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      assert.equal(finished.runs[0]?.status, "completed");
      assert.deepStrictEqual(yield* counts, { runs: 1, intents: 1 });
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.provide(host)),
);

const sshStudy = Effect.fn("ResearchStudySshTest.sshStudy")(function* (
  ssh: { readonly alias: string; readonly configFile: string },
  key: string,
) {
  const client = yield* rpcClient(yield* pairDesktopSession);
  const state = yield* client[RESEARCH_WS_METHODS.studyConfigure](
    input({
      hypothesis: "A smaller loop runs faster",
      experimentCommand: gated(9),
      policy: "throughput-fairness",
      locale: "en",
      targets: [
        { targetId: "local-machine", label: "Local", mode: "local", allowed: true },
        {
          targetId: "ssh-loopback",
          label: "SSH loopback",
          mode: "ssh",
          allowed: true,
          slots: 4,
          sshHost: ssh.alias,
          sshConfigFile: ssh.configFile,
        },
      ],
    }),
  );
  yield* client[RESEARCH_WS_METHODS.studyCoordinatorSet]({
    projectId,
    studyId: state.study!.studyId,
    coordinatorMode: "ssh",
  });
  const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
    projectId,
    questionId: state.questions[0]!.id,
    action: "confirm",
    optionId: "o1",
    idempotencyKey: key,
  });
  assert.equal(confirmed.run?.targetMode, "ssh");
  return { client, studyId: state.study!.studyId, run: confirmed.run! };
});

it.live(
  "lets the SSH coordinator judge while the app is away and adopts that verdict on reconnect",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      const ssh = yield* loopbackSsh();
      yield* ssh.start;
      yield* Effect.gen(function* () {
        yield* project;
        const fs = yield* FileSystem.FileSystem;
        const sql = yield* SqlClient.SqlClient;
        const { client, run } = yield* sshStudy(ssh, "ssh-away");
        const remote = ssh.remoteHome + "/" + REMOTE_RUN_ROOT + "/" + run.runId;
        yield* fs.writeFileString(remote + "/gate", "");
        yield* awaitFile(remote + "/done");
        const verdict = JSON.parse(yield* fs.readFileString(remote + "/verdict"));
        const [away] = yield* sql<{ status: string; questions: number }>`
          SELECT status, (SELECT COUNT(*) FROM research_questions_v2 WHERE status='open') questions
          FROM research_study_runs WHERE run_id=${run.runId}
        `;
        assert.deepStrictEqual(away, { status: "running", questions: 0 });
        assert.equal(verdict.evaluation.outcome, "completed");

        const back = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
        const settled = back.runs[0]!;
        assert.equal(settled.status, "completed");
        assert.equal(settled.transportState, "checked_remote");
        assert.equal(settled.transportDetail, String(verdict.decidedAt));
        assert.equal(settled.finishedAt, verdict.decidedAt);
        const next = back.questions.find((q) => q.status === "open")!;
        assert.equal(next.createdAt, verdict.decidedAt);
        assert.equal(next.question, verdict.decision.question);
        assert.deepStrictEqual(
          next.options.map((o) => o.id + ":" + o.label),
          verdict.decision.options.map((o: { id: string; label: string }) => o.id + ":" + o.label),
        );
        assert.isNotNull(back.latestReportId);
        assert.deepStrictEqual(yield* counts, { runs: 1, intents: 1 });
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);

it.live("records where a settled SSH run ran, its artifact digests and one linked log entry", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    const ssh = yield* loopbackSsh();
    yield* ssh.start;
    yield* Effect.gen(function* () {
      yield* project;
      const fs = yield* FileSystem.FileSystem;
      const sql = yield* SqlClient.SqlClient;
      const { client, studyId, run } = yield* sshStudy(ssh, "ssh-provenance");
      const remote = ssh.remoteHome + "/" + REMOTE_RUN_ROOT + "/" + run.runId;
      yield* fs.writeFileString(remote + "/gate", "");
      yield* awaitFile(remote + "/done");
      yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      const entries = sql<Record<string, unknown>>`
        SELECT l.*, r.metrics_json, r.command, r.finished_at
        FROM research_experiment_log l JOIN research_study_runs r ON r.run_id=l.run_id
      `;
      const settled = yield* entries;
      assert.equal(settled.length, 1);
      const { metrics_json, command, finished_at, ...entry } = settled[0]!;
      const { artifacts, steps, ...provenance } = JSON.parse(String(metrics_json));
      assert.equal(steps.length, 3);
      assert.deepStrictEqual(provenance, {
        overrun: false,
        followUpSkipped: null,
        targetId: "ssh-loopback",
        targetLabel: "SSH loopback",
        targetMode: "ssh",
        sshHost: ssh.alias,
        recipeDigest: JSON.parse(String(command)).recipeDigest,
      });
      for (const [step, output] of [
        ["baseline", "s1.out"],
        ["condition", "s2.out"],
      ] as const) {
        const text = yield* fs.readFileString(remote + "/" + output);
        assert.deepStrictEqual(artifacts[step].stdout, {
          sha256: sha256Hex(text),
          byteLength: Buffer.byteLength(text),
        });
      }
      const settledAt = DateTime.formatIso(DateTime.makeUnsafe(Number(finished_at)));
      assert.match(String(entry["entry_id"]), /^exp_run_[0-9a-f]{24}$/u);
      assert.include(String(entry["result"]), "Baseline 12 → ");
      assert.include(String(entry["result"]), " 9 ms ");
      assert.include(String(entry["result"]), "(supported)");
      assert.deepInclude(entry, {
        project_id: projectId,
        revision: 1,
        verdict: "success",
        do_not_retry: 0,
        title: "A smaller loop runs faster",
        hypothesis: "A smaller loop runs faster",
        change_text: run.conditionLabel,
        server_label: `SSH loopback (${ssh.alias})`,
        study_id: studyId,
        run_id: run.runId,
        created_at: settledAt,
        updated_at: settledAt,
      });

      // A replayed settlement keeps the existing entry, including a person's deletion.
      yield* sql`UPDATE research_experiment_log SET deleted_at='t', title='Edited'`;
      yield* sql`UPDATE research_study_runs SET status='running' WHERE run_id=${run.runId}`;
      yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      const replayed = yield* entries;
      assert.equal(replayed.length, 1);
      assert.equal(replayed[0]?.["title"], "Edited");
      assert.equal(replayed[0]?.["deleted_at"], "t");
      const [after] = yield* sql<{ status: string }>`
        SELECT status FROM research_study_runs WHERE run_id=${run.runId}
      `;
      assert.equal(after?.status, "completed");
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.scoped, Effect.provide(host)),
);

it.live("does not adopt an SSH verdict once the coordinator changed during the run", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    const ssh = yield* loopbackSsh();
    yield* ssh.start;
    yield* Effect.gen(function* () {
      yield* project;
      const fs = yield* FileSystem.FileSystem;
      const { client, studyId, run } = yield* sshStudy(ssh, "ssh-changed");
      yield* client[RESEARCH_WS_METHODS.studyCoordinatorSet]({
        projectId,
        studyId,
        coordinatorMode: "local",
      });
      const remote = ssh.remoteHome + "/" + REMOTE_RUN_ROOT + "/" + run.runId;
      yield* fs.writeFileString(remote + "/gate", "");
      yield* awaitFile(remote + "/done");
      assert.isTrue(yield* fs.exists(remote + "/verdict"));
      const back = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
      assert.equal(back.runs[0]?.status, "completed");
      assert.equal(back.runs[0]?.transportState, "checked_after_remote");
      assert.equal(back.runs[0]?.transportDetail, "coordinator_changed");
      assert.isNotNull(back.latestReportId);
    }).pipe(Effect.provide(app(file)));
  }).pipe(Effect.scoped, Effect.provide(host)),
);

it.live(
  "preflights an SSH target and reconciles completed SSH runs automatically via ResearchStudyMonitor",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      const ssh = yield* loopbackSsh();
      yield* ssh.start;
      yield* Effect.gen(function* () {
        yield* project;
        const fs = yield* FileSystem.FileSystem;
        const { client, run } = yield* sshStudy(ssh, "ssh-auto-monitor");
        const preflight = yield* client[RESEARCH_WS_METHODS.studyTargetPreflight]({
          mode: "ssh",
          sshHost: ssh.alias,
          sshConfigFile: ssh.configFile,
        });
        assert.isTrue(preflight.ok);
        assert.isNotNull(preflight.hostname);
        assert.isAbove(preflight.cpuCores ?? 0, 0);
        assert.isAbove(preflight.ramBytes ?? 0, 0);
        assert.isNotNull(preflight.nodeVersion);
        assert.isTrue(preflight.gitAvailable);

        const remote = ssh.remoteHome + "/" + REMOTE_RUN_ROOT + "/" + run.runId;
        yield* fs.writeFileString(remote + "/gate", "");
        yield* awaitFile(remote + "/done");

        const monitor = yield* Monitor.ResearchStudyMonitor;
        assert.equal(yield* monitor.sweep, 1);

        const state = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
        assert.equal(state.runs[0]?.status, "completed");
        assert.equal(state.runs[0]?.transportState, "checked_remote");
        assert.isNotNull(state.latestReportId);
      }).pipe(Effect.provide(Monitor.layer.pipe(Layer.provideMerge(app(file)))));
    }).pipe(Effect.scoped, Effect.provide(host)),
);
