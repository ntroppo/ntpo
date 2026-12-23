import * as NodeWorkerThreads from "node:worker_threads";
import { ResearchError } from "@ntpo/contracts";
import { guardErrors } from "@ntpo/shared/errorGuards";
import {
  createAnchorEngine,
  reanchor,
  type AnchorPlacement,
  type LineAnchor,
} from "@ntpo/shared/researchAnchor";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

export const RESEARCH_INLINE_ANCHOR_CHARS = 128 * 1024;
const MAX_ANCHORS_PER_JOB = 512;

export interface ReanchorJob {
  readonly previous: string;
  readonly next: string;
  readonly anchors: ReadonlyArray<LineAnchor>;
}

const workerSource = `
const { parentPort, workerData } = require("node:worker_threads");
const engine = (${createAnchorEngine.toString()})();
let reply;
try {
  reply = { type: "done", placements: engine.reanchor(workerData.previous, workerData.next, workerData.anchors) };
} catch (error) {
  reply = { type: "failed", message: String(error && error.message ? error.message : error) };
}
parentPort.postMessage(reply);
`;

const Lines = { lineStart: Schema.Number, lineEnd: Schema.Number };
const Range = { ...Lines, start: Schema.Number, end: Schema.Number };
const WorkerPlacement = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("resolved"),
    reason: Schema.Literals(["in_place", "relocated"]),
    ...Range,
  }),
  Schema.Struct({ status: Schema.Literal("edited"), reason: Schema.Literal("similar"), ...Range }),
  Schema.Struct({
    status: Schema.Literal("drifted"),
    reason: Schema.Literals(["not_found", "quote_missing", "limit_exceeded"]),
    predicted: Schema.NullOr(Schema.Struct(Lines)),
  }),
]);
const WorkerReply = Schema.Union([
  Schema.Struct({ type: Schema.Literal("done"), placements: Schema.Array(WorkerPlacement) }),
  Schema.Struct({ type: Schema.Literal("failed"), message: Schema.String }),
]);
const decodeReply = Schema.decodeUnknownEffect(WorkerReply);

const workerFailed = (message: string) => new ResearchError({ reason: "worker_failed", message });

const runInWorker = (job: ReanchorJob) =>
  Effect.callback<unknown, ResearchError>((resume) => {
    let settled = false;
    const finish = (result: Effect.Effect<unknown, ResearchError>) => {
      if (settled) return;
      settled = true;
      resume(result);
    };
    const worker = guardErrors(
      new NodeWorkerThreads.Worker(workerSource, {
        eval: true,
        workerData: { previous: job.previous, next: job.next, anchors: job.anchors },
      }),
      (error) => finish(Effect.fail(workerFailed(error.message))),
    );
    worker.once("message", (value: unknown) => finish(Effect.succeed(value)));
    worker.once("exit", (code) =>
      finish(Effect.fail(workerFailed(`Re-anchoring worker exited with code ${code}.`))),
    );
    return Effect.promise(() => worker.terminate());
  });

export class ResearchAnchorWorker extends Context.Service<
  ResearchAnchorWorker,
  {
    readonly reanchor: (
      job: ReanchorJob,
    ) => Effect.Effect<ReadonlyArray<AnchorPlacement>, ResearchError>;
  }
>()("ntpo/research/ResearchAnchorWorker") {}

const make = Effect.gen(function* () {
  const permits = yield* Semaphore.make(1);
  const reanchorJob = Effect.fn("ResearchAnchorWorker.reanchor")(function* (job: ReanchorJob) {
    if (job.anchors.length > MAX_ANCHORS_PER_JOB)
      return yield* new ResearchError({
        reason: "too_large",
        message: `At most ${MAX_ANCHORS_PER_JOB} comments can be re-anchored at once.`,
      });
    if (job.anchors.length === 0) return [];
    if (job.previous.length + job.next.length <= RESEARCH_INLINE_ANCHOR_CHARS)
      return yield* Effect.try({
        try: () => reanchor(job.previous, job.next, job.anchors),
        catch: (cause) => workerFailed(cause instanceof Error ? cause.message : String(cause)),
      });
    const reply = yield* permits.withPermits(1)(runInWorker(job));
    const decoded = yield* decodeReply(reply).pipe(
      Effect.mapError(() => workerFailed("The re-anchoring worker sent an unreadable reply.")),
    );
    if (decoded.type === "failed") return yield* workerFailed(decoded.message);
    if (decoded.placements.length !== job.anchors.length)
      return yield* workerFailed("The re-anchoring worker returned the wrong number of results.");
    return decoded.placements;
  });
  return ResearchAnchorWorker.of({ reanchor: reanchorJob });
});

export const layer = Layer.effect(ResearchAnchorWorker, make);
