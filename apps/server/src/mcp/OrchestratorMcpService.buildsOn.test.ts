import { assert, it } from "@effect/vitest";
import { NodeId } from "@ntpo/contracts";
import * as Effect from "effect/Effect";

import { readThreadTasks } from "../orchestration-v2/ntpo/ThreadTasks.ts";
import {
  continueInput,
  layerTest,
  makeFixture,
  parentId,
  scope,
  withService,
} from "./OrchestratorMcpService.reviewContinuation.testkit.ts";

it.effect(
  "a delegated task and a continued review round keep the earlier tasks they build on",
  () =>
    Effect.gen(function* () {
      const fixture = yield* makeFixture;
      const tasks = fixture.store
        .getThreadRecords(parentId, ["subagents"])
        .pipe(Effect.map((records) => records.subagents));
      yield* withService(fixture, (service) =>
        Effect.gen(function* () {
          const created = yield* service.delegateTask(scope, {
            task: "Apply the review findings.",
            buildsOn: [fixture.first.id, fixture.first.id],
            clientRequestId: "apply",
          });
          const stored = (yield* tasks).find((task) => task.id === created.taskId);
          assert.deepEqual(stored?.buildsOn, [fixture.first.id]);
          const next = yield* service.delegateTask(
            scope,
            continueInput(fixture, { buildsOn: [created.taskId] }),
          );
          const round = (yield* tasks).find((task) => task.id === next.taskId);
          assert.deepEqual(round?.buildsOn, [created.taskId]);
          assert.equal(round?.continuedFrom, fixture.first.id);
          // The map reads settled tasks of any turn, with long bodies cut.
          const long = yield* service.delegateTask(scope, {
            task: "x".repeat(9_000),
            clientRequestId: "long",
          });
          const read = (yield* readThreadTasks(fixture.store, parentId)).subagents;
          assert.sameMembers(
            read.map((task) => task.id),
            [fixture.first.id, created.taskId, next.taskId, long.taskId],
          );
          const cut = read.find((task) => task.id === long.taskId);
          assert.isBelow(cut?.prompt.length ?? Infinity, 2_100);
        }),
      );
    }).pipe(Effect.provide(layerTest)),
);

it.effect("an unknown buildsOn task refuses the delegation before anything starts", () =>
  Effect.gen(function* () {
    const fixture = yield* makeFixture;
    yield* withService(fixture, (service) =>
      Effect.gen(function* () {
        const refused = yield* service
          .delegateTask(scope, {
            task: "Apply the review findings.",
            buildsOn: [fixture.first.id, NodeId.make("elsewhere")],
            clientRequestId: "apply",
          })
          .pipe(Effect.flip);
        assert.equal(refused.code, "invalid_request");
        assert.include(refused.message, "elsewhere");
        assert.notInclude(refused.message, fixture.first.id);
        const { subagents } = yield* fixture.store.getThreadRecords(parentId, ["subagents"]);
        assert.lengthOf(subagents, 1);
      }),
    );
  }).pipe(Effect.provide(layerTest)),
);
