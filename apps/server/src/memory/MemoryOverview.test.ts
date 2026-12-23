import { assert, it } from "@effect/vitest";
import * as M from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Hub from "./MemoryHubService.ts";
import {
  hubEnv,
  id,
  live,
  operation,
  otherEnv,
  principal,
  pushInput,
  seed,
  space,
} from "./MemoryHubService.testkit.ts";
import * as Service from "./MemoryService.ts";

const project: M.MemoryScope = {
  kind: "project",
  projectKey: { kind: "repository", groupingKey: "github.com/lab/paper" },
};
const conversation: M.MemoryScope = {
  kind: "thread",
  thread: { environmentId: hubEnv, threadId: M.ThreadId.make("chat") },
};

const save = Effect.fn("MemoryOverviewTest.save")(function* (
  n: number,
  environmentId: M.EnvironmentId,
  scope: M.MemoryScope,
  day: number,
) {
  const hub = yield* Hub.MemoryHubService;
  const base = operation(n, environmentId);
  const memoryId = M.MemoryId.make(id(n + 1000));
  const result = yield* hub.push(
    {
      ...pushInput({
        ...base,
        memoryId,
        revision: {
          ...base.revision,
          memoryId,
          scope,
          createdAtUtc: M.MemoryUtcTimestamp.make(`2026-10-${day}T00:00:00.000Z`),
        },
      }),
      environmentId,
    },
    principal(environmentId),
  );
  assert.strictEqual(result.receipts[0]?.outcome, "accepted");
  return memoryId;
});

it.effect("counts memories per project and device, and lists exactly the counted ones", () =>
  Effect.gen(function* () {
    yield* seed;
    const service = yield* Service.MemoryService;
    yield* save(10, hubEnv, { kind: "user" }, 14);
    yield* save(11, hubEnv, project, 15);
    const first = yield* save(12, otherEnv, project, 16);
    const second = yield* save(13, otherEnv, project, 17);
    yield* save(14, hubEnv, conversation, 18);

    const overview = yield* service.overview({ memorySpaceId: space }, Effect.void);
    assert.deepStrictEqual(overview.rows, [
      {
        scope: project,
        environmentId: otherEnv,
        count: 2,
        lastSavedAtUtc: "2026-10-17T00:00:00.000Z",
      },
      {
        scope: project,
        environmentId: hubEnv,
        count: 1,
        lastSavedAtUtc: "2026-10-15T00:00:00.000Z",
      },
      {
        scope: { kind: "user" },
        environmentId: hubEnv,
        count: 1,
        lastSavedAtUtc: "2026-10-14T00:00:00.000Z",
      },
    ]);

    // One at a time, so the filter also holds across pages.
    const request = {
      memorySpaceId: space,
      scope: project,
      savedBy: otherEnv,
      includeQuarantined: false,
      limit: 1,
    };
    const page = yield* service.list(request, Effect.void);
    const next = yield* service.list({ ...request, cursor: page.nextCursor! }, Effect.void);
    assert.deepStrictEqual(
      [...page.items, ...next.items].map((item) => item.memoryId),
      [first, second],
    );
  }).pipe(Effect.provide(live)),
);
