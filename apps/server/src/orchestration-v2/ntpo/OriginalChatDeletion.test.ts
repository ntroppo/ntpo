import { assert, it } from "@effect/vitest";
import { ProviderDriverKind, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import type { ProviderInstance } from "@ntpo/provider-core/server/driver";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ProviderInstanceRegistry from "../../provider/ProviderInstanceRegistry.ts";
import * as OriginalChatDeletion from "./OriginalChatDeletion.ts";

const driver = ProviderDriverKind.make("codex");
const providerInstanceId = ProviderInstanceId.make("codex");

const setup = (deleted: string[], supported = true) =>
  OriginalChatDeletion.layer.pipe(
    Layer.provideMerge(SqlitePersistence.layerMemory),
    Layer.provide(
      Layer.mock(ProviderInstanceRegistry.ProviderInstanceRegistry)({
        getInstance: () =>
          Effect.succeed(
            (supported
              ? { deleteOriginalChat: (id: string) => Effect.sync(() => void deleted.push(id)) }
              : {}) as unknown as ProviderInstance,
          ),
      }),
    ),
  );

const thread = (id: string, deletedAt: string | null, nativeId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const at = "2027-01-01T00:00:00.000Z";
    yield* sql`INSERT INTO orchestration_v2_projection_threads (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, deleted_at, payload_json) VALUES (${id}, 'project', ${id}, 'codex', 'full-access', 'default', ${at}, ${at}, ${deletedAt}, '{}')`;
    yield* sql`INSERT INTO orchestration_v2_projection_provider_threads (provider_thread_id, thread_id, provider, driver, status, updated_at, payload_json) VALUES (${`provider:${id}`}, ${id}, 'codex', 'codex', 'idle', ${at}, ${`{"nativeThreadRef":{"nativeId":"${nativeId}"}}`})`;
  });

const remove = (threadId: string, nativeThreadId: string) =>
  Effect.gen(function* () {
    const originals = yield* OriginalChatDeletion.OriginalChatDeletion;
    return yield* originals.remove({
      threadId: ThreadId.make(threadId),
      driver,
      providerInstanceId,
      nativeThreadId,
    });
  });

it.effect("keeps an original that a thread which still exists also uses", () => {
  const deleted: string[] = [];
  return Effect.gen(function* () {
    yield* thread("gone", "2027-01-01T00:00:00.000Z", "shared");
    yield* thread("alive", null, "shared");
    yield* thread("gone-too", "2027-01-01T00:00:00.000Z", "own");
    yield* thread("gone-before", "2027-01-01T00:00:00.000Z", "own");
    yield* remove("gone", "shared");
    yield* remove("gone-too", "own");
    assert.deepEqual(deleted, ["own"]);
  }).pipe(Effect.provide(setup(deleted)));
});

it.effect("fails instead of claiming success when the agent cannot delete chats", () =>
  Effect.gen(function* () {
    assert.isTrue(Exit.isFailure(yield* Effect.exit(remove("gone", "own"))));
  }).pipe(Effect.provide(setup([], false))),
);
