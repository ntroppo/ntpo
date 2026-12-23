import { ResearchError } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { EventSinkWriteError } from "../orchestration-v2/EventSinkShape.ts";

const sinkError = Schema.is(EventSinkWriteError);
const researchError = Schema.is(ResearchError);
export function researchDispatchCause(error: { readonly _tag: string; readonly cause?: unknown }) {
  if (
    error._tag === "OrchestratorDispatchError" &&
    sinkError(error.cause) &&
    researchError(error.cause.cause)
  )
    return error.cause.cause;
  return undefined;
}
