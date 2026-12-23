import { assert, it } from "@effect/vitest";
import { RESEARCH_WS_METHODS, ResearchError } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import * as SqlClient from "effect/sql/SqlClient";
import { make as makeProcessRunner } from "../processRunner.ts";
import { app, dbFile, host, project, projectId } from "./ResearchAllocation.testkit.ts";
import {
  awaitFile,
  pairDesktopSession,
  rpcClient,
  setupInput,
} from "./ResearchStudyFlow.testkit.ts";
import { ResearchService } from "./ResearchService.ts";

it.live(
  "reopens after a failed publication and settles the same completion receipt exactly once",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      const person = yield* Effect.scoped(
        Effect.gen(function* () {
          yield* project;
          const session = yield* pairDesktopSession;
          const delegate = yield* ResearchService;
          const fail = yield* Ref.make(false);
          const research = ResearchService.of({
            ...delegate,
            reportPublish: (input) =>
              Effect.gen(function* () {
                if (yield* Ref.get(fail))
                  return yield* new ResearchError({
                    reason: "storage",
                    message: "Fixture publication failure",
                  });
                return yield* delegate.reportPublish(input);
              }),
          });
          const client = yield* rpcClient(session).pipe(
            Effect.provideService(ResearchService, research),
          );
          const configured = yield* client[RESEARCH_WS_METHODS.studyConfigure]({
            ...setupInput(projectId),
            baselineCommand: "echo median_ms=12",
            experimentCommand: "echo median_ms=9",
            targets: [{ targetId: "local-machine", label: "Local", mode: "local", allowed: true }],
            budgetCeiling: 60000,
          });
          const confirmed = yield* client[RESEARCH_WS_METHODS.questionV2Answer]({
            projectId,
            questionId: configured.questions[0]!.id,
            action: "confirm",
            optionId: "o1",
            idempotencyKey: "settlement-fixture",
          });
          const workspace = confirmed.run?.workspace;
          if (!workspace) throw new Error("Missing local workspace");
          yield* awaitFile(workspace + "/done");
          yield* (yield* makeProcessRunner()).run({
            command: "/usr/bin/pidwait",
            args: ["-F", workspace + "/pid"],
          });
          yield* Ref.set(fail, true);
          assert.isTrue(
            yield* Effect.isFailure(client[RESEARCH_WS_METHODS.studyTick]({ projectId })),
          );
          return session;
        }).pipe(Effect.provide(app(file))),
      );
      yield* Effect.scoped(
        Effect.gen(function* () {
          const client = yield* rpcClient(person);
          const state = yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
          yield* client[RESEARCH_WS_METHODS.studyTick]({ projectId });
          assert.equal(state.runs[0]?.status, "completed");
          const sql = yield* SqlClient.SqlClient;
          const [counts] = yield* sql<{ revisions: number; pending: number; observations: number }>`
          SELECT (SELECT COUNT(*) FROM research_study_revisions) revisions,
            (SELECT COUNT(*) FROM research_questions_v2 WHERE status='open') pending,
            (SELECT COUNT(*) FROM research_job_observations) observations
        `;
          assert.deepStrictEqual(counts, { revisions: 2, pending: 1, observations: 2 });
        }).pipe(Effect.provide(app(file))),
      );
    }).pipe(Effect.provide(host)),
);
