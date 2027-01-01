import * as Effect from "effect/Effect";

import { withCodexAppServerClient } from "./CodexProvider.ts";

/** Permanently deletes one Codex thread. A thread Codex no longer has counts as deleted. */
export const deleteCodexThread = Effect.fn("deleteCodexThread")(
  function* (launch: Parameters<typeof withCodexAppServerClient>[0], threadId: string) {
    const { client } = yield* withCodexAppServerClient(launch);
    yield* client.request("thread/delete", { threadId }).pipe(
      Effect.catchTags({
        CodexAppServerRequestError: (error) =>
          /no rollout found|thread not found/iu.test(error.errorMessage)
            ? Effect.void
            : Effect.fail(error),
      }),
    );
  },
  Effect.scoped,
  Effect.timeout("20 seconds"),
);
