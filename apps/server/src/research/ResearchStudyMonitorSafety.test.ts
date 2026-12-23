import { assert, it } from "@effect/vitest";
import { RESEARCH_WS_METHODS } from "@ntpo/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as SqlClient from "effect/sql/SqlClient";
import { vi } from "vite-plus/test";
import * as AutomationHold from "../automationHold.ts";
import { dbFile, host, project, projectId } from "./ResearchAllocation.testkit.ts";
import { awaitFile } from "./ResearchStudyFlow.testkit.ts";
import * as Fixture from "./ResearchStudyMonitor.testkit.ts";
import * as Monitor from "./ResearchStudyMonitor.ts";
import * as Runs from "./ResearchStudyRuns.ts";

it.live(
  "a held automatic pass preserves copied runs with missing folders, then releases the same run once",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      const published = yield* Deferred.make<void>();
      const clients = yield* Fixture.connections;
      const gate = yield* Fixture.gates;
      const hold = yield* AutomationHold.makeInMemory({
        reason: "channel-copy",
        heldAt: "2026-12-12T00:00:00.000Z",
      });
      yield* Effect.gen(function* () {
        yield* project;
        const started = yield* Fixture.launch(clients, gate.input);
        const workspace = started.run.workspace;
        if (!workspace) throw new Error("Missing local workspace");
        yield* awaitFile(gate.entered);
        yield* gate.release;
        yield* awaitFile(workspace + "/done");
        yield* Fixture.finished(workspace);
        const sql = yield* SqlClient.SqlClient;
        const rows = yield* sql`SELECT * FROM research_study_runs`;
        const durable = yield* Fixture.durable;
        const monitor = yield* Monitor.ResearchStudyMonitor;
        const fs = yield* FileSystem.FileSystem;
        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* Effect.acquireRelease(fs.rename(workspace, workspace + "-hidden"), () =>
              fs.rename(workspace + "-hidden", workspace).pipe(Effect.orDie),
            );
            const first = yield* monitor.sweep;
            const second = yield* monitor.sweep;
            assert.deepStrictEqual(yield* sql`SELECT * FROM research_study_runs`, rows);
            assert.deepStrictEqual(yield* Fixture.durable, durable);
            assert.equal(first, 0);
            assert.equal(second, 0);
          }),
        );
        yield* hold.release;
        assert.equal(yield* monitor.sweep, 1);
        const settled = yield* Fixture.durable;
        assert.equal(yield* monitor.sweep, 0);
        assert.deepStrictEqual(yield* Fixture.durable, settled);
        const counts = yield* Fixture.proof("hold-release-same-run", clients, gate);
        assert.equal(counts.revisions, 2);
        assert.equal(counts.pending, 1);
        assert.equal(counts.observations, 2);
        assert.equal(counts.workloadEffects, 2);
        assert.equal(counts.studyTicks, 0);
      }).pipe(
        Effect.scoped,
        Effect.provide(Monitor.layer.pipe(Layer.provideMerge(Fixture.server(file, published)))),
        Effect.provideService(AutomationHold.AutomationHold, hold),
      );
    }).pipe(Effect.provide(host)),
);

it.live.each(["revoked", "expired", "missing"] as const)(
  "%s owner is excluded before observation without warning or durable change",
  (state) =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      const published = yield* Deferred.make<void>();
      const clients = yield* Fixture.connections;
      const gate = yield* Fixture.gates;
      const warnings: unknown[] = [];
      const logger = Logger.make(({ logLevel, message }) => {
        if (logLevel === "Warn") warnings.push(message);
      });
      yield* Effect.gen(function* () {
        yield* project;
        const started = yield* Fixture.launch(clients, gate.input);
        const workspace = started.run.workspace;
        if (!workspace) throw new Error("Missing local workspace");
        yield* awaitFile(gate.entered);
        const sql = yield* SqlClient.SqlClient;
        if (state === "revoked")
          yield* sql`UPDATE auth_sessions SET revoked_at=expires_at WHERE session_id=${started.person.sessionId}`;
        if (state === "expired")
          yield* sql`UPDATE auth_sessions SET expires_at='2000-01-01T00:00:00.000Z' WHERE session_id=${started.person.sessionId}`;
        if (state === "missing")
          yield* sql`UPDATE research_studies SET owner_session_id='ntpo-missing-session' WHERE study_id=${started.studyId}`;
        yield* gate.release;
        yield* awaitFile(workspace + "/done");
        yield* Fixture.finished(workspace);
        const durable = yield* Fixture.durable;
        const rows = yield* sql`SELECT * FROM research_study_runs`;
        const spy = yield* Effect.acquireRelease(
          Effect.sync(() => vi.spyOn(Runs, "observeLocalStudyRun")),
          (spy) => Effect.sync(() => spy.mockRestore()),
        );
        const monitor = yield* Monitor.ResearchStudyMonitor;
        const selected = yield* monitor.sweep;
        assert.equal(spy.mock.calls.length, 0);
        assert.equal(selected, 0);
        assert.deepStrictEqual(warnings, []);
        yield* Effect.logInfo("ntpo-r1-owner-filter-proof", {
          state,
          selected,
          observationCalls: spy.mock.calls.length,
          warnings: warnings.length,
        });
        assert.deepStrictEqual(yield* Fixture.durable, durable);
        assert.deepStrictEqual(yield* sql`SELECT * FROM research_study_runs`, rows);
        const counts = yield* Fixture.proof(state + "-candidate-excluded", clients, gate);
        assert.equal(counts.revisions, 1);
        assert.equal(counts.pending, 0);
        assert.equal(counts.observations, 1);
        assert.equal(counts.workloadEffects, 2);
        assert.equal(counts.studyTicks, 0);
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Monitor.layer.pipe(
            Layer.provideMerge(Fixture.server(file, published)),
            Layer.provideMerge(Logger.layer([logger], { mergeWithExisting: true })),
          ),
        ),
      );
    }).pipe(Effect.provide(host)),
);

it.live.each([
  {
    name: "becomes unknown",
    cancel: false,
    note: "target_changed",
    transportState: undefined,
    transportDetail: undefined,
  },
  {
    name: "preserves pending cancellation",
    cancel: true,
    note: "stop_requested",
    transportState: "stop_requested",
    transportDetail: "",
  },
  {
    name: "preserves undelivered pending cancellation",
    cancel: true,
    note: "stop_not_delivered|ntpo fixture stop delivery unavailable",
    transportState: "stop_not_delivered",
    transportDetail: "ntpo fixture stop delivery unavailable",
  },
])("a changed local target $name without repeated writes", (testCase) =>
  Effect.gen(function* () {
    const { cancel, note, transportState, transportDetail } = testCase;
    const file = yield* dbFile;
    const published = yield* Deferred.make<void>();
    const clients = yield* Fixture.connections;
    const gate = yield* Fixture.gates;
    yield* Effect.gen(function* () {
      yield* project;
      const started = yield* Fixture.launch(clients, gate.input);
      const workspace = started.run.workspace;
      if (!workspace) throw new Error("Missing local workspace");
      yield* awaitFile(gate.entered);
      if (cancel) {
        yield* Effect.scoped(
          Effect.gen(function* () {
            const client = yield* clients.connect(started.person);
            const result = yield* client[RESEARCH_WS_METHODS.studyRunCancel]({
              projectId,
              runId: started.run.runId,
            });
            assert.equal(result.status, "cancel_requested");
          }),
        );
      } else {
        yield* gate.release;
        yield* awaitFile(workspace + "/done");
      }
      yield* Fixture.finished(workspace);
      const sql = yield* SqlClient.SqlClient;
      if (cancel && note !== "stop_requested")
        yield* sql`UPDATE research_study_runs SET transport_note=${note} WHERE run_id=${started.run.runId}`;
      const original =
        yield* sql`SELECT * FROM research_study_runs WHERE run_id=${started.run.runId}`;
      const readRun = Effect.scoped(
        Effect.gen(function* () {
          const client = yield* clients.connect(started.person);
          const state = yield* client[RESEARCH_WS_METHODS.studyStateGet]({ projectId });
          const run = state.runs.find((r) => r.runId === started.run.runId);
          if (!run) throw new Error("Missing public run");
          return run;
        }),
      );
      if (cancel) {
        const publicRun = yield* readRun;
        assert.equal(publicRun.transportState, transportState);
        assert.equal(publicRun.transportDetail, transportDetail);
      }
      yield* Effect.acquireRelease(
        sql`UPDATE research_study_targets SET mode='ssh' WHERE project_id=${projectId}`,
        () =>
          sql`UPDATE research_study_targets SET mode='local' WHERE project_id=${projectId}`.pipe(
            Effect.orDie,
          ),
      );
      const durable = yield* Fixture.durable;
      const changes = sql
        .withTransaction(sql<{ n: number }>`SELECT total_changes() n`)
        .pipe(Effect.map((rows) => rows[0]!.n));
      const before = yield* changes;
      const monitor = yield* Monitor.ResearchStudyMonitor;
      assert.equal(yield* monitor.sweep, 1);
      const firstWrites = (yield* changes) - before;
      const rows = yield* sql<{
        status: string;
        execution: string;
        transport_note: string;
      }>`SELECT status,execution,transport_note FROM research_study_runs WHERE run_id=${started.run.runId}`;
      assert.equal(rows[0]?.status, cancel ? "cancel_requested" : "unknown");
      const publicRun = yield* readRun;
      assert.equal(publicRun.status, cancel ? "cancel_requested" : "unknown");
      assert.deepStrictEqual(
        {
          storedNote: rows[0]?.transport_note,
          transportState: publicRun.transportState,
          transportDetail: publicRun.transportDetail,
        },
        { storedNote: note, transportState, transportDetail },
      );
      assert.equal(firstWrites, cancel ? 0 : 1);
      if (cancel)
        assert.deepStrictEqual(
          yield* sql`SELECT * FROM research_study_runs WHERE run_id=${started.run.runId}`,
          original,
        );
      if (!cancel) assert.equal(rows[0]?.execution, "unknown");
      const once = yield* changes;
      assert.equal(yield* monitor.sweep, 1);
      const repeatWrites = (yield* changes) - once;
      assert.equal(repeatWrites, 0);
      yield* Effect.logInfo("ntpo-r1-target-write-proof", {
        cancel,
        firstWrites,
        repeatWrites,
        row: rows[0],
        publicTransportState: publicRun.transportState,
        publicTransportDetail: publicRun.transportDetail,
      });
      assert.deepStrictEqual(yield* Fixture.durable, durable);
      assert.deepStrictEqual(
        yield* sql`SELECT status,execution,transport_note FROM research_study_runs WHERE run_id=${started.run.runId}`,
        rows,
      );
      const counts = yield* Fixture.proof(
        cancel ? "target-changed-cancel-preserved" : "target-changed-idempotent",
        clients,
        gate,
      );
      assert.equal(counts.revisions, 1);
      assert.equal(counts.pending, 0);
      assert.equal(counts.observations, 1);
      assert.equal(counts.workloadEffects, cancel ? 1 : 2);
      for (const terminal of ["completed", "failed", "stopped", "never_started"] as const) {
        yield* sql`UPDATE research_study_runs SET status=${terminal} WHERE run_id=${started.run.runId}`;
        const stored =
          yield* sql`SELECT * FROM research_study_runs WHERE run_id=${started.run.runId}`;
        const terminalBefore = yield* changes;
        assert.equal(yield* monitor.sweep, 0);
        const terminalWrites = (yield* changes) - terminalBefore;
        assert.equal(terminalWrites, 0);
        yield* Effect.logInfo("ntpo-cancel-note-terminal-proof", { terminal, terminalWrites });
        assert.deepStrictEqual(
          yield* sql`SELECT * FROM research_study_runs WHERE run_id=${started.run.runId}`,
          stored,
        );
        assert.deepStrictEqual(yield* Fixture.durable, durable);
        assert.equal((yield* readRun).status, terminal);
      }
    }).pipe(
      Effect.scoped,
      Effect.provide(Monitor.layer.pipe(Layer.provideMerge(Fixture.server(file, published)))),
    );
  }).pipe(Effect.provide(host)),
);
