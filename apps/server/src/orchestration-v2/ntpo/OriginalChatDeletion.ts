import type { ProviderDriverKind, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as ProviderInstanceRegistry from "../../provider/ProviderInstanceRegistry.ts";

export class OriginalChatDeletionError extends Schema.TaggedError<OriginalChatDeletionError>()(
  "OriginalChatDeletionError",
  { message: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {}

export interface OriginalChatDeletionInput {
  readonly threadId: ThreadId;
  readonly driver: ProviderDriverKind;
  readonly providerInstanceId: ProviderInstanceId;
  readonly nativeThreadId: string;
}

/** Deletes the chat an agent keeps in its own storage, after the ntpo thread over it was deleted. */
export class OriginalChatDeletion extends Context.Reference<{
  readonly remove: (
    input: OriginalChatDeletionInput,
  ) => Effect.Effect<void, OriginalChatDeletionError>;
}>("ntpo/orchestration-v2/ntpo/OriginalChatDeletion", {
  defaultValue: () => ({
    remove: () =>
      Effect.fail(new OriginalChatDeletionError({ message: "No agents are available here." })),
  }),
}) {}

export const layer = Layer.effect(
  OriginalChatDeletion,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const instances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
    return {
      remove: Effect.fn("OriginalChatDeletion.remove")(function* (input) {
        const users = yield* sql<{ readonly thread_id: string }>`
          SELECT p.thread_id
          FROM orchestration_v2_projection_provider_threads AS p
          JOIN orchestration_v2_projection_threads AS t ON t.thread_id = p.thread_id
          WHERE p.driver = ${input.driver}
            AND p.thread_id != ${input.threadId}
            AND t.deleted_at IS NULL
            AND json_extract(p.payload_json, '$.nativeThreadRef.nativeId') = ${input.nativeThreadId}
          LIMIT 1
        `.pipe(
          Effect.mapError(
            (cause) =>
              new OriginalChatDeletionError({ message: "Could not check who uses it.", cause }),
          ),
        );
        if (users[0] !== undefined) {
          yield* Effect.logInfo("Kept an agent's original chat that another thread still uses", {
            threadId: input.threadId,
            usedBy: users[0].thread_id,
          });
          return;
        }
        const instance = yield* instances.getInstance(input.providerInstanceId);
        if (instance?.deleteOriginalChat === undefined)
          return yield* new OriginalChatDeletionError({
            message: `${input.providerInstanceId} cannot delete its original chats.`,
          });
        yield* instance
          .deleteOriginalChat(input.nativeThreadId)
          .pipe(
            Effect.mapError(
              (cause) => new OriginalChatDeletionError({ message: cause.message, cause }),
            ),
          );
      }),
    };
  }),
);
