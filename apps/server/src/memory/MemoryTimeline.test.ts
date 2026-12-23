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

const push = Effect.fn("MemoryTimelineTest.push")(function* (
  n: number,
  options: {
    readonly environmentId?: M.EnvironmentId;
    readonly scope?: M.MemoryScope;
    readonly day: number;
    readonly text?: string;
    readonly memoryId?: M.MemoryId;
    readonly parents?: ReadonlyArray<M.MemoryRevisionId>;
  },
) {
  const hub = yield* Hub.MemoryHubService;
  const environmentId = options.environmentId ?? hubEnv;
  const base = operation(n, environmentId);
  const memoryId = options.memoryId ?? M.MemoryId.make(id(n + 1000));
  const result = yield* hub.push(
    {
      ...pushInput({
        ...base,
        memoryId,
        expectedHeads: options.parents ?? [],
        payload: { ...base.payload, text: options.text ?? `memory ${n}` },
        revision: {
          ...base.revision,
          memoryId,
          parents: options.parents ?? [],
          scope: options.scope ?? { kind: "user" },
          createdAtUtc: M.MemoryUtcTimestamp.make(`2026-10-${options.day}T00:00:00.000Z`),
        },
      }),
      environmentId,
    },
    principal(environmentId),
  );
  assert.isDefined(result.receipts[0]);
  return { memoryId, revisionId: base.revision.revisionId };
});

const ids = (page: M.MemoryTimeline) => page.items.map((item) => item.memoryId);

it.effect("lists every project's memories newest first, one page after another", () =>
  Effect.gen(function* () {
    yield* seed;
    const service = yield* Service.MemoryService;
    const oldest = yield* push(10, { day: 14 });
    const newest = yield* push(11, { day: 18, scope: project, environmentId: otherEnv });
    const middle = yield* push(12, { day: 16, scope: project });
    yield* push(13, { day: 19, scope: conversation });

    const first = yield* service.timeline({ memorySpaceId: space, limit: 2 }, Effect.void);
    assert.deepStrictEqual(ids(first), [newest.memoryId, middle.memoryId]);
    const rest = yield* service.timeline(
      { memorySpaceId: space, limit: 2, cursor: first.nextCursor! },
      Effect.void,
    );
    assert.deepStrictEqual(ids(rest), [oldest.memoryId]);
    assert.isNull(rest.nextCursor);
  }).pipe(Effect.provide(live)),
);

it.effect("narrows by project, by device and by words in the text", () =>
  Effect.gen(function* () {
    yield* seed;
    const service = yield* Service.MemoryService;
    const shared = yield* push(10, { day: 14, text: "배포는 기다리기 100%" });
    const mine = yield* push(11, { day: 15, scope: project, text: "Run Focused checks" });
    const theirs = yield* push(12, { day: 16, scope: project, environmentId: otherEnv });
    const read = (filter: Partial<M.MemoryTimelineInput>) =>
      service.timeline({ memorySpaceId: space, limit: 20, ...filter }, Effect.void);

    assert.deepStrictEqual(ids(yield* read({ scope: project })), [theirs.memoryId, mine.memoryId]);
    assert.deepStrictEqual(ids(yield* read({ savedBy: otherEnv })), [theirs.memoryId]);
    assert.deepStrictEqual(ids(yield* read({ query: " focused " })), [mine.memoryId]);
    assert.deepStrictEqual(ids(yield* read({ query: "기다리" })), [shared.memoryId]);
    assert.deepStrictEqual(ids(yield* read({ query: "0%" })), [shared.memoryId]);
    assert.deepStrictEqual(ids(yield* read({ query: "_" })), []);
  }).pipe(Effect.provide(live)),
);

it.effect("puts memories on hold first and a forgotten one at the time it was forgotten", () =>
  Effect.gen(function* () {
    yield* seed;
    const service = yield* Service.MemoryService;
    const base = yield* push(10, { day: 14 });
    for (const n of [11, 12])
      yield* push(n, { day: 15, memoryId: base.memoryId, parents: [base.revisionId] });
    const saved = yield* push(13, { day: 17 });
    const gone = yield* push(14, { day: 18 });
    yield* service.forget(
      {
        memorySpaceId: space,
        memoryId: gone.memoryId,
        operationId: M.MemoryOperationId.make(id(60)),
        expectedHeads: [gone.revisionId],
      },
      Effect.void,
    );

    const page = yield* service.timeline({ memorySpaceId: space, limit: 20 }, Effect.void);
    assert.deepStrictEqual(
      page.items.map((item) => [item.memoryId, item.status]),
      [
        [base.memoryId, "quarantined"],
        [saved.memoryId, "active"],
        [gone.memoryId, "forgotten"],
      ],
    );
  }).pipe(Effect.provide(live)),
);

it.effect("refuses a cursor it did not issue", () =>
  Effect.gen(function* () {
    yield* seed;
    const service = yield* Service.MemoryService;
    const error = yield* service
      .timeline({ memorySpaceId: space, limit: 1, cursor: "2026" }, Effect.void)
      .pipe(Effect.flip);
    assert.propertyVal(error, "code", "invalid_cursor");
  }).pipe(Effect.provide(live)),
);
