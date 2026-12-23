import { Session, type OpenCodeClient } from "@opencode/client/effect";
import * as Effect from "effect/Effect";

export const makeInstructionWriter = (client: () => OpenCodeClient) =>
  Effect.fn("OpenCode2Adapter.writeInstructions")(function* (
    sessionId: string,
    key: string,
    value: string,
  ) {
    yield* client().session.instructions.entry.put({
      sessionID: Session.ID.make(sessionId),
      key,
      value,
    });
  });
