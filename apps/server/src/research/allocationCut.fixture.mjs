import * as NodeFS from "node:fs";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeDiagnosticsChannel from "node:diagnostics_channel";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import * as Config from "../config.ts";
import {
  app,
  project,
  paired,
  newOffer,
  newDecision,
  proposalFor,
  pack,
} from "./ResearchAllocation.testkit.ts";
import { clock, redeemEnrollment, delegateToSelf } from "./ResearchAllocationOwner.ts";
import { confirmProposal, challengeProposal, reserveGrant } from "./ResearchAllocationConsent.ts";

const [dir, operation, phase] = process.argv.slice(2);
const where = dir + "/state.sqlite";
let births = 0;
NodeDiagnosticsChannel.channel("child_process").subscribe(() => {
  births++;
});
const cut = Effect.sync(() => {
  NodeFS.writeFileSync(
    dir + "/cut.json",
    JSON.stringify({ operation, phase, pid: process.pid, births }),
    { mode: 0o600, flag: "wx" },
  );
  process.kill(process.pid, "SIGKILL");
});
const perform = (name, work) =>
  name !== operation
    ? work
    : Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const hooked = new Proxy(sql, {
          get(target, property, receiver) {
            if (property !== "withTransaction") return Reflect.get(target, property, receiver);
            return (body) =>
              phase === "beforeCommit"
                ? target.withTransaction(body.pipe(Effect.tap(() => cut)))
                : target.withTransaction(body).pipe(Effect.tap(() => cut));
          },
        });
        return yield* work.pipe(Effect.provideService(SqlClient.SqlClient, hooked));
      });
await Effect.runPromise(
  Effect.gen(function* () {
    yield* project;
    const person = yield* paired,
      offer = yield* newOffer();
    const scope = yield* perform(
      "redeem",
      redeemEnrollment(person.request, offer.scope, offer.secret),
    );
    const p = yield* proposalFor(scope, yield* newDecision, 30);
    const expires = (yield* clock) + 60000;
    const input = pack({ ...p, validUntil: expires });
    yield* delegateToSelf(person.request, {
      ...scope,
      revision: 1,
      targetId: p.intent.targetId,
      targetGeneration: 1,
      targetEnrollmentDigest: p.targetEnrollmentDigest,
      unit: "cpu_ms",
      ceiling: 100,
      expires,
    });
    const c = yield* challengeProposal(person.request, input, 1);
    yield* perform(
      "confirm",
      confirmProposal(person.request, c.id, input, "authorize-exploration"),
    );
    yield* perform("reserve", reserveGrant(person.request, scope, c.id));
    throw Error("Requested cut missed");
  }).pipe(
    Effect.provide(app(where)),
    Effect.provide(Config.layerTest(dir, dir + "/config")),
    Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
    Effect.scoped,
  ),
);
