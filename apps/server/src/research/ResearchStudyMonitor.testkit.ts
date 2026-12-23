import { RESEARCH_WS_METHODS, type ResearchStudySetupInput } from "@ntpo/contracts";
import { canonicalJson } from "@ntpo/shared/researchDirectionContext";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as SqlClient from "effect/sql/SqlClient";
import { make as makeProcessRunner } from "../processRunner.ts";
import { ServerConfig } from "../config.ts";
import { cancelStudyRun, projectRunsRoot } from "./ResearchStudyRuns.ts";
import type { RunRow } from "./researchStudyFlowModel.ts";
import { pairDesktopSession } from "./ResearchStudyFlow.testkit.ts";
import { app, projectId } from "./ResearchAllocation.testkit.ts";
import { rpcClient, setupInput } from "./ResearchStudyFlow.testkit.ts";
import { shellQuote } from "./studyRuns/chainScript.ts";

export const server = (file: string, published: Deferred.Deferred<void>) =>
  Layer.effect(
    SqlClient.SqlClient,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const withTransaction: typeof sql.withTransaction = (effect) =>
        Effect.gen(function* () {
          const nested = Option.isSome(yield* Effect.serviceOption(sql.transactionService));
          const value = yield* sql.withTransaction(effect);
          if (!nested) {
            const [row] = yield* sql<{ n: number }>`
              SELECT COUNT(*) n FROM research_questions_v2
              WHERE question_id LIKE 'q2_next_%' AND status='open'
            `;
            if (row && row.n > 0) yield* Deferred.succeed(published, undefined);
          }
          return value;
        });
      return new Proxy(sql, {
        get: (target, key, receiver) =>
          key === "withTransaction" ? withTransaction : Reflect.get(target, key, receiver),
      });
    }),
  ).pipe(Layer.provideMerge(app(file)));

export const connections = Effect.gen(function* () {
  const active = yield* Ref.make(0);
  const ticks = yield* Ref.make(0);
  const connect = Effect.fn("ResearchMonitorTest.connect")(function* (
    person: Parameters<typeof rpcClient>[0],
  ) {
    yield* Effect.acquireRelease(
      Ref.update(active, (n) => n + 1),
      () => Ref.update(active, (n) => n - 1),
    );
    const client = yield* rpcClient(person);
    const tick: (typeof client)[typeof RESEARCH_WS_METHODS.studyTick] = (input, options) =>
      Ref.update(ticks, (n) => n + 1).pipe(
        Effect.andThen(client[RESEARCH_WS_METHODS.studyTick](input, options)),
      );
    return new Proxy(client, {
      get: (target, key, receiver) =>
        key === RESEARCH_WS_METHODS.studyTick ? tick : Reflect.get(target, key, receiver),
    });
  });
  return { active: Ref.get(active), ticks: Ref.get(ticks), connect };
});

export const gates = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-r1-gate-" });
  const fifo = directory + "/finish";
  const effects = directory + "/effects";
  const entered = directory + "/entered";
  const runner = yield* makeProcessRunner();
  const made = yield* runner.run({ command: "/usr/bin/mkfifo", args: [fifo] });
  if (made.code !== 0) throw new Error("Cannot create fixture finish gate");
  const release = runner.run({
    command: "/bin/sh",
    args: ["-c", "printf 'finish\\n' > " + shellQuote(fifo)],
  });
  const count = Effect.gen(function* () {
    if (!(yield* fs.exists(effects))) return 0;
    return (yield* fs.readFileString(effects)).split("\n").filter(Boolean).length;
  });
  const input: ResearchStudySetupInput = {
    ...setupInput(projectId),
    hypothesis: "A finite local condition improves the observed metric",
    locale: "en",
    baselineCommand:
      "printf 'baseline\\n' >> " +
      shellQuote(effects) +
      "; printf 'entered\\n' > " +
      shellQuote(entered) +
      "; read finished < " +
      shellQuote(fifo) +
      "; echo median_ms=12",
    experimentCommand: "printf 'condition\\n' >> " + shellQuote(effects) + "; echo median_ms=9",
    targets: [{ targetId: "local-machine", label: "Local fixture", mode: "local", allowed: true }],
    budgetCeiling: 60000,
  };
  return { input, entered, release, count };
});

export const finished = Effect.fn("ResearchMonitorTest.finished")(function* (workspace: string) {
  const runner = yield* makeProcessRunner();
  yield* runner.run({ command: "/usr/bin/pidwait", args: ["-F", workspace + "/pid"] });
});

export const snapshot = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<{
    runs: number;
    grants: number;
    intents: number;
    revisions: number;
    pending: number;
    observations: number;
    replications: number;
  }>`
    SELECT (SELECT COUNT(*) FROM research_study_runs) runs,
      (SELECT COUNT(*) FROM research_allocation_grants) grants,
      (SELECT COUNT(*) FROM research_job_intents) intents,
      (SELECT COUNT(*) FROM research_study_revisions) revisions,
      (SELECT COUNT(*) FROM research_questions_v2 WHERE status='open') pending,
      (SELECT COUNT(*) FROM research_job_observations) observations,
      (SELECT COUNT(*) FROM research_allocation_grants WHERE response='explicitly-request-replication') replications
  `;
  if (!row) throw new Error("Missing durable side-effect counts");
  return row;
});

export const durable = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  return {
    reports:
      yield* sql`SELECT report,version,digest FROM research_study_revisions ORDER BY report,version`,
    questions:
      yield* sql`SELECT question_id,status,question,summary,options_json FROM research_questions_v2 ORDER BY question_id`,
    attempts:
      yield* sql`SELECT attempt_id,state,last_sequence,witnessed_start FROM research_job_attempts ORDER BY attempt_id`,
    holds: yield* sql`SELECT attempt_id,amount,spent FROM research_job_holds ORDER BY attempt_id`,
    observations:
      yield* sql`SELECT attempt_id,receipt_key,sequence,content FROM research_job_observations ORDER BY attempt_id,sequence`,
  };
});

export const launch = Effect.fn("ResearchMonitorTest.launch")(function* (
  clients: Effect.Success<typeof connections>,
  input: ResearchStudySetupInput,
) {
  const root = projectRunsRoot((yield* ServerConfig).stateDir);
  const started = yield* Effect.scoped(
    Effect.gen(function* () {
      const person = yield* pairDesktopSession;
      const client = yield* clients.connect(person);
      const configured = yield* client[RESEARCH_WS_METHODS.studyConfigure](input);
      const question = configured.questions[0];
      if (!question || !configured.study) throw new Error("Missing configured study plan");
      const answer = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
        projectId: input.projectId,
        questionId: question.id,
        action: "confirm",
        optionId: "o1",
        idempotencyKey: "ntpo-monitor-fixture",
      });
      if (!answer.run) throw new Error("Missing confirmed run");
      return { person, run: answer.run, studyId: configured.study.studyId };
    }),
  );
  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [run] =
        yield* sql<RunRow>`SELECT * FROM research_study_runs WHERE run_id=${started.run.runId}`;
      if (run && ["queued", "running", "unknown", "cancel_requested"].includes(run.status)) {
        yield* cancelStudyRun(root, run);
        if (
          run.workspace_dir &&
          (yield* (yield* FileSystem.FileSystem).exists(run.workspace_dir + "/pid"))
        )
          yield* finished(run.workspace_dir);
      }
    }).pipe(Effect.orDie),
  );
  return started;
});

export const proof = Effect.fn("ResearchMonitorTest.proof")(function* (
  point: string,
  clients: Effect.Success<typeof connections>,
  gate: Effect.Success<typeof gates>,
) {
  const counts = yield* snapshot;
  const effects = {
    point,
    ...counts,
    activeClients: yield* clients.active,
    studyTicks: yield* clients.ticks,
    workloadEffects: yield* gate.count,
  };
  yield* Effect.logInfo("ntpo-r1-proof " + canonicalJson(effects));
  return effects;
});
