import { assert, it } from "@effect/vitest";
import { ProjectId, RESEARCH_WS_METHODS } from "@ntpo/contracts";
import { sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as SqlClient from "effect/sql/SqlClient";
import * as Layer from "effect/Layer";
import { dbFile, host, project, projectId } from "./ResearchAllocation.testkit.ts";
import { awaitFile } from "./ResearchStudyFlow.testkit.ts";
import * as Monitor from "./ResearchStudyMonitor.ts";
import * as Fixture from "./ResearchStudyMonitor.testkit.ts";

it.live(
  "publishes once with every RPC client disconnected, survives restart and reconnects to the same evidence",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      const published = yield* Deferred.make<void>();
      const clients = yield* Fixture.connections;
      const gate = yield* Fixture.gates;
      const first = yield* Effect.scoped(
        Effect.gen(function* () {
          yield* project;
          const started = yield* Fixture.launch(clients, gate.input);
          const workspace = started.run.workspace;
          if (!workspace) throw new Error("Missing local workspace");
          yield* awaitFile(gate.entered);
          assert.equal(yield* clients.active, 0);
          assert.equal(yield* clients.ticks, 0);
          assert.equal(yield* gate.count, 1);
          assert.equal((yield* Fixture.snapshot).revisions, 1);
          yield* gate.release;
          yield* awaitFile(workspace + "/done");
          yield* Fixture.finished(workspace);
          yield* Deferred.await(published);
          const counts = yield* Fixture.proof("disconnected-publication", clients, gate);
          assert.deepStrictEqual(counts, {
            point: "disconnected-publication",
            runs: 1,
            grants: 1,
            intents: 1,
            revisions: 2,
            pending: 1,
            observations: 2,
            replications: 0,
            activeClients: 0,
            studyTicks: 0,
            workloadEffects: 2,
          });
          return { person: started.person, durable: yield* Fixture.durable };
        }).pipe(
          Effect.scoped,
          Effect.provide(
            Monitor.layerRunning.pipe(Layer.provideMerge(Fixture.server(file, published))),
          ),
        ),
      );
      yield* Effect.scoped(
        Effect.gen(function* () {
          const monitor = yield* Monitor.ResearchStudyMonitor;
          yield* monitor.sweep;
          assert.deepStrictEqual(yield* Fixture.durable, first.durable);
          yield* Effect.scoped(
            Effect.gen(function* () {
              const client = yield* clients.connect(first.person);
              const state = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
              assert.equal(state.runs[0]?.status, "completed");
              assert.equal(state.questions.filter((q) => q.status === "open").length, 1);
              const reportId = state.latestReportId;
              if (!reportId) throw new Error("Missing published report");
              const shell = yield* client[RESEARCH_WS_METHODS.reportRead]({ reportId });
              assert.equal(shell.version.version, 2);
              const query = { schema: 1 as const, projectId, shellDigest: shell.version.sha256 };
              const report = yield* client[RESEARCH_WS_METHODS.reportRead]({
                reportId,
                version: 2,
                study: query,
              });
              assert.equal(report.study?.assessment, "supported");
              assert.equal(report.study?.material.comparison.baseline?.value, 12);
              assert.equal(report.study?.material.comparison.condition?.value, 9);
              const source = report.study?.material.sources.find(
                (s) => s.id === report.study?.material.comparison.condition?.source,
              );
              if (!source) throw new Error("Missing condition evidence reference");
              const evidence = yield* client[RESEARCH_WS_METHODS.reportRead]({
                reportId,
                version: 2,
                study: {
                  ...query,
                  evidence: {
                    id: source.id,
                    attempt: source.attempt,
                    digest: source.digest,
                    reportDigest: report.study!.digest,
                  },
                },
              });
              assert.include(evidence.study?.evidenceText ?? "", "median_ms=9");
              assert.equal(sha256Hex(evidence.study?.evidenceText ?? ""), source.digest);
            }),
          );
          assert.deepStrictEqual(yield* Fixture.durable, first.durable);
          const counts = yield* Fixture.proof("restart-and-reconnect", clients, gate);
          assert.equal(counts.revisions, 2);
          assert.equal(counts.pending, 1);
          assert.equal(counts.studyTicks, 0);
          assert.equal(counts.activeClients, 0);
        }).pipe(
          Effect.scoped,
          Effect.provide(
            Monitor.layerRunning.pipe(Layer.provideMerge(Fixture.server(file, published))),
          ),
        ),
      );
    }).pipe(Effect.provide(host)),
);

it.live("manual sync racing the monitor publishes the same durable result once", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    const published = yield* Deferred.make<void>();
    const clients = yield* Fixture.connections;
    const gate = yield* Fixture.gates;
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* project;
        const started = yield* Fixture.launch(clients, gate.input);
        const workspace = started.run.workspace;
        if (!workspace) throw new Error("Missing local workspace");
        yield* awaitFile(gate.entered);
        assert.equal(yield* clients.active, 0);
        yield* gate.release;
        yield* awaitFile(workspace + "/done");
        yield* Fixture.finished(workspace);
        const monitor = yield* Monitor.ResearchStudyMonitor;
        yield* Effect.scoped(
          Effect.gen(function* () {
            const client = yield* clients.connect(started.person);
            yield* Effect.all(
              [monitor.sweep, client[RESEARCH_WS_METHODS.studyTick]({ projectId })],
              { concurrency: 2 },
            );
          }),
        );
        const first = yield* Fixture.durable;
        yield* monitor.sweep;
        assert.deepStrictEqual(yield* Fixture.durable, first);
        const counts = yield* Fixture.proof("manual-monitor-race", clients, gate);
        assert.equal(counts.revisions, 2);
        assert.equal(counts.pending, 1);
        assert.equal(counts.observations, 2);
        assert.equal(counts.workloadEffects, 2);
        assert.equal(counts.studyTicks, 1);
      }).pipe(
        Effect.scoped,
        Effect.provide(Monitor.layer.pipe(Layer.provideMerge(Fixture.server(file, published)))),
      ),
    );
  }).pipe(Effect.provide(host)),
);

it.live("absent and paused coordinators leave queued work and its budget untouched", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    const published = yield* Deferred.make<void>();
    const clients = yield* Fixture.connections;
    const gate = yield* Fixture.gates;
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* project;
        const started = yield* Fixture.launch(clients, {
          ...gate.input,
          coordinatorMode: "absent",
        });
        assert.equal(started.run.status, "queued");
        assert.isNull(started.run.workspace);
        const monitor = yield* Monitor.ResearchStudyMonitor;
        const before = yield* Fixture.durable;
        assert.equal(yield* monitor.sweep, 0);
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE research_studies SET coordinator_mode='local',status='paused' WHERE study_id=${started.studyId}`;
        assert.equal(yield* monitor.sweep, 0);
        assert.deepStrictEqual(yield* Fixture.durable, before);
        const counts = yield* Fixture.proof("absent-and-paused", clients, gate);
        assert.equal(counts.revisions, 1);
        assert.equal(counts.pending, 0);
        assert.equal(counts.observations, 0);
        assert.equal(counts.workloadEffects, 0);
        assert.equal(counts.studyTicks, 0);
      }).pipe(
        Effect.scoped,
        Effect.provide(Monitor.layer.pipe(Layer.provideMerge(Fixture.server(file, published)))),
      ),
    );
  }).pipe(Effect.provide(host)),
);

it.live(
  "paused completion and missing proof retain the reservation without inventing success",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      const published = yield* Deferred.make<void>();
      const clients = yield* Fixture.connections;
      const gate = yield* Fixture.gates;
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* project;
          const started = yield* Fixture.launch(clients, gate.input);
          const workspace = started.run.workspace;
          if (!workspace) throw new Error("Missing local workspace");
          yield* awaitFile(gate.entered);
          const sql = yield* SqlClient.SqlClient;
          const monitor = yield* Monitor.ResearchStudyMonitor;
          yield* sql`UPDATE research_studies SET status='paused' WHERE study_id=${started.studyId}`;
          yield* gate.release;
          yield* awaitFile(workspace + "/done");
          yield* Fixture.finished(workspace);
          const before = yield* Fixture.durable;
          assert.equal(yield* monitor.sweep, 0);
          assert.deepStrictEqual(yield* Fixture.durable, before);
          const fs = yield* FileSystem.FileSystem;
          yield* Effect.acquireRelease(fs.rename(workspace, workspace + "-hidden"), () =>
            fs.rename(workspace + "-hidden", workspace).pipe(Effect.orDie),
          );
          yield* sql`UPDATE research_studies SET status='running' WHERE study_id=${started.studyId}`;
          yield* monitor.sweep;
          yield* monitor.sweep;
          assert.deepStrictEqual(yield* Fixture.durable, before);
          yield* Effect.scoped(
            Effect.gen(function* () {
              const client = yield* clients.connect(started.person);
              const state = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
              assert.equal(state.runs[0]?.status, "unknown");
              assert.isAbove(state.account?.held ?? 0, 0);
            }),
          );
          const counts = yield* Fixture.proof("paused-and-unknown", clients, gate);
          assert.equal(counts.revisions, 1);
          assert.equal(counts.pending, 0);
          assert.equal(counts.observations, 1);
          assert.equal(counts.grants, 1);
          assert.equal(counts.intents, 1);
          assert.equal(counts.replications, 0);
          assert.equal(counts.workloadEffects, 2);
          assert.equal(counts.studyTicks, 0);
        }).pipe(
          Effect.scoped,
          Effect.provide(Monitor.layer.pipe(Layer.provideMerge(Fixture.server(file, published)))),
        ),
      );
    }).pipe(Effect.provide(host)),
);

it.live("a canceled real process is settled only after stop proof and is never relaunched", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    const published = yield* Deferred.make<void>();
    const clients = yield* Fixture.connections;
    const gate = yield* Fixture.gates;
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* project;
        const started = yield* Fixture.launch(clients, gate.input);
        const workspace = started.run.workspace;
        if (!workspace) throw new Error("Missing local workspace");
        yield* awaitFile(gate.entered);
        yield* Effect.scoped(
          Effect.gen(function* () {
            const client = yield* clients.connect(started.person);
            const canceled = yield* client[RESEARCH_WS_METHODS.studyRunCancel]({
              projectId,
              runId: started.run.runId,
            });
            assert.equal(canceled.status, "cancel_requested");
          }),
        );
        yield* Fixture.finished(workspace);
        const monitor = yield* Monitor.ResearchStudyMonitor;
        yield* monitor.sweep;
        const first = yield* Fixture.durable;
        yield* monitor.sweep;
        assert.deepStrictEqual(yield* Fixture.durable, first);
        yield* Effect.scoped(
          Effect.gen(function* () {
            const client = yield* clients.connect(started.person);
            const state = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
            assert.equal(state.runs[0]?.status, "stopped");
            assert.equal(state.account?.held, 0);
            assert.equal(state.account?.uncertain, 0);
          }),
        );
        const counts = yield* Fixture.proof("canceled-with-stop-proof", clients, gate);
        assert.equal(counts.revisions, 2);
        assert.equal(counts.pending, 1);
        assert.equal(counts.observations, 2);
        assert.equal(counts.runs, 1);
        assert.equal(counts.grants, 1);
        assert.equal(counts.intents, 1);
        assert.equal(counts.replications, 0);
        assert.equal(counts.workloadEffects, 1);
        assert.equal(counts.studyTicks, 0);
      }).pipe(
        Effect.scoped,
        Effect.provide(Monitor.layer.pipe(Layer.provideMerge(Fixture.server(file, published)))),
      ),
    );
  }).pipe(Effect.provide(host)),
);

it.live("failed execution publishes failed checks without starting the suggested next choice", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    const published = yield* Deferred.make<void>();
    const clients = yield* Fixture.connections;
    const gate = yield* Fixture.gates;
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* project;
        const started = yield* Fixture.launch(clients, {
          ...gate.input,
          experimentCommand: gate.input.experimentCommand + "; exit 7",
        });
        const workspace = started.run.workspace;
        if (!workspace) throw new Error("Missing local workspace");
        yield* awaitFile(gate.entered);
        yield* gate.release;
        yield* awaitFile(workspace + "/done");
        yield* Fixture.finished(workspace);
        const monitor = yield* Monitor.ResearchStudyMonitor;
        yield* monitor.sweep;
        const first = yield* Fixture.durable;
        yield* monitor.sweep;
        assert.deepStrictEqual(yield* Fixture.durable, first);
        yield* Effect.scoped(
          Effect.gen(function* () {
            const client = yield* clients.connect(started.person);
            const state = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
            assert.equal(state.runs[0]?.status, "failed");
            assert.equal(state.runs[0]?.exitCode, 7);
            assert.equal(
              state.runs[0]?.checks?.find((check) => check.name === "execution_evidence")?.status,
              "failed",
            );
            assert.equal(state.account?.held, 0);
            const reportId = state.latestReportId;
            if (!reportId) throw new Error("Missing failed report");
            const shell = yield* client[RESEARCH_WS_METHODS.reportRead]({ reportId });
            const report = yield* client[RESEARCH_WS_METHODS.reportRead]({
              reportId,
              version: 2,
              study: { schema: 1, projectId, shellDigest: shell.version.sha256 },
            });
            assert.equal(report.study?.material.execution, "failed");
            assert.notEqual(report.study?.assessment, "supported");
          }),
        );
        const counts = yield* Fixture.proof("failed-with-exit-proof", clients, gate);
        assert.equal(counts.revisions, 2);
        assert.equal(counts.pending, 1);
        assert.equal(counts.observations, 2);
        assert.equal(counts.runs, 1);
        assert.equal(counts.grants, 1);
        assert.equal(counts.intents, 1);
        assert.equal(counts.replications, 0);
        assert.equal(counts.workloadEffects, 2);
        assert.equal(counts.studyTicks, 0);
      }).pipe(
        Effect.scoped,
        Effect.provide(Monitor.layer.pipe(Layer.provideMerge(Fixture.server(file, published)))),
      ),
    );
  }).pipe(Effect.provide(host)),
);

it.live("revoked ownership prevents settlement despite completed local evidence", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    const published = yield* Deferred.make<void>();
    const clients = yield* Fixture.connections;
    const gate = yield* Fixture.gates;
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* project;
        const started = yield* Fixture.launch(clients, gate.input);
        const workspace = started.run.workspace;
        if (!workspace) throw new Error("Missing local workspace");
        yield* awaitFile(gate.entered);
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE auth_sessions SET revoked_at=expires_at WHERE session_id=${started.person.sessionId}`;
        yield* gate.release;
        yield* awaitFile(workspace + "/done");
        yield* Fixture.finished(workspace);
        const before = yield* Fixture.durable;
        const monitor = yield* Monitor.ResearchStudyMonitor;
        yield* monitor.sweep;
        assert.deepStrictEqual(yield* Fixture.durable, before);
        const counts = yield* Fixture.proof("revoked-owner", clients, gate);
        assert.equal(counts.revisions, 1);
        assert.equal(counts.pending, 0);
        assert.equal(counts.observations, 1);
        assert.equal(counts.workloadEffects, 2);
        assert.equal(counts.studyTicks, 0);
      }).pipe(
        Effect.scoped,
        Effect.provide(Monitor.layer.pipe(Layer.provideMerge(Fixture.server(file, published)))),
      ),
    );
  }).pipe(Effect.provide(host)),
);

it.live("a corrupt first run cannot prevent a healthy real run publishing in the same sweep", () =>
  Effect.gen(function* () {
    const file = yield* dbFile;
    const published = yield* Deferred.make<void>();
    const clients = yield* Fixture.connections;
    const firstGate = yield* Fixture.gates;
    const secondGate = yield* Fixture.gates;
    yield* Effect.gen(function* () {
      yield* project;
      const sql = yield* SqlClient.SqlClient;
      const secondProject = ProjectId.make("ntpo-second-project");
      yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES(${secondProject},'second','/fixture-second','[]','t','t')`;
      const first = yield* Fixture.launch(clients, firstGate.input);
      const second = yield* Fixture.launch(clients, {
        ...secondGate.input,
        projectId: secondProject,
      });
      for (const [started, gate] of [
        [first, firstGate],
        [second, secondGate],
      ] as const) {
        const workspace = started.run.workspace;
        if (!workspace) throw new Error("Missing local workspace");
        yield* awaitFile(gate.entered);
        yield* gate.release;
        yield* awaitFile(workspace + "/done");
        yield* Fixture.finished(workspace);
      }
      const [corrupt, healthy] =
        first.run.runId < second.run.runId ? [first, second] : [second, first];
      const [row] = yield* sql<{
        command: string;
      }>`SELECT command FROM research_study_runs WHERE run_id=${corrupt.run.runId}`;
      if (!row) throw new Error("Missing fixture run");
      yield* sql`UPDATE research_study_runs SET command='invalid fixture JSON' WHERE run_id=${corrupt.run.runId}`;
      const monitor = yield* Monitor.ResearchStudyMonitor;
      const selected = yield* monitor.sweep;
      const [corruptRun] = yield* sql<{
        status: string;
      }>`SELECT status FROM research_study_runs WHERE run_id=${corrupt.run.runId}`;
      const [healthyRun] = yield* sql<{
        status: string;
      }>`SELECT status FROM research_study_runs WHERE run_id=${healthy.run.runId}`;
      assert.equal(corruptRun?.status, "running");
      assert.equal(healthyRun?.status, "completed");
      assert.equal(selected, 2);
      const samePass = yield* Fixture.snapshot;
      assert.deepStrictEqual(samePass, {
        runs: 2,
        grants: 2,
        intents: 2,
        revisions: 3,
        pending: 1,
        observations: 3,
        replications: 0,
      });
      assert.equal(yield* firstGate.count, 2);
      assert.equal(yield* secondGate.count, 2);
      assert.equal(yield* clients.active, 0);
      assert.equal(yield* clients.ticks, 0);
      const healthyState = yield* Effect.scoped(
        Effect.gen(function* () {
          const client = yield* clients.connect(healthy.person);
          return yield* client[RESEARCH_WS_METHODS.studyStateGet]({
            projectId: healthy === first ? projectId : secondProject,
          });
        }),
      );
      if (!healthyState.latestReportId) throw new Error("Missing healthy report");
      const healthyReport = yield* Effect.scoped(
        Effect.gen(function* () {
          const client = yield* clients.connect(healthy.person);
          return yield* client[RESEARCH_WS_METHODS.reportRead]({
            reportId: healthyState.latestReportId!,
          });
        }),
      );
      assert.equal(healthyReport.version.version, 2);
      assert.equal(healthyState.questions.filter((q) => q.status === "open").length, 1);
      yield* Effect.logInfo("ntpo-r1-corrupt-first-proof", {
        corrupt: corrupt.run.runId,
        healthy: healthy.run.runId,
        ...samePass,
        workloadEffects: 4,
      });
      yield* sql`UPDATE research_study_runs SET command=${row.command} WHERE run_id=${corrupt.run.runId}`;
      assert.equal(yield* monitor.sweep, 1);
      const counts = yield* Fixture.proof("isolated-record-error-repaired", clients, firstGate);
      assert.equal(counts.revisions, 4);
      assert.equal(counts.pending, 2);
      assert.equal(counts.observations, 4);
    }).pipe(
      Effect.scoped,
      Effect.provide(Monitor.layer.pipe(Layer.provideMerge(Fixture.server(file, published)))),
    );
  }).pipe(Effect.provide(host)),
);
