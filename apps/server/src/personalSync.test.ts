import { assert, it } from "@effect/vitest";
import { AuthSessionId, PersonalSyncInput, type PersonalSyncResult } from "@ntpo/contracts";
import * as NodeServices from "@ntpo/shared/testing/nodeServicesWithCrypto";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { personalSync } from "./personalSync.ts";

const isPersonalInput = Schema.is(PersonalSyncInput);
const owner = {
  sessionId: AuthSessionId.make("owner"),
  subject: "desktop-bootstrap",
  method: "bearer-access-token",
  principalKind: "person",
  scopes: ["settings:write"],
} as const;
const peer = { ...owner, subject: "one-time-token", sessionId: AuthSessionId.make("a") };
const other = { ...peer, sessionId: AuthSessionId.make("b") };
const linked = (r: PersonalSyncResult) => {
  if (r.state !== "linked") throw new Error("expected linked device");
  return r;
};
const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const stateDir = yield* fs.makeTempDirectoryScoped();
  return (
    who: Parameters<typeof personalSync>[1],
    input: PersonalSyncInput,
    mode: "web" | "desktop" = "desktop",
  ) => personalSync({ mode, stateDir }, who, input);
});
const start = { action: "start", aliases: ["gpu-a"], settings: { language: "ko" } } as const;
const request = { action: "request", label: "Laptop" } as const;
const status = { action: "status" } as const;

it.layer(NodeServices.layer)("personal device sync", (it) => {
  it.effect(
    "requires desktop consent per session, rejects other sessions, and revokes immediately",
    () =>
      Effect.gen(function* () {
        const call = yield* fixture;
        assert.strictEqual((yield* call(owner, start, "web")).state, "denied");
        assert.strictEqual((yield* call(peer, start)).state, "denied");
        const { group } = linked(yield* call(owner, start)).snapshot;
        for (const bad of [
          { ...peer, principalKind: "proxied_person" as const },
          { ...peer, scopes: [] },
          { ...peer, subject: "ssh-client" },
          { ...peer, principalKind: "outside_client" as const },
        ]) {
          assert.deepStrictEqual(yield* call(bad, request), { state: "denied" });
        }
        const pending = yield* call(peer, request);
        assert.strictEqual(pending.state, "pending");
        assert.isFalse("snapshot" in pending);
        const device = linked(yield* call(owner, status)).devices![0]!;
        assert.strictEqual(device.code, pending.state === "pending" ? pending.code : "");
        const approval = { action: "approve", group, id: device.id } as const;
        assert.strictEqual((yield* call(peer, approval)).state, "denied");
        yield* call(owner, approval);
        assert.deepStrictEqual(yield* call(other, status), { state: "unlinked" });
        const result = linked(yield* call(peer, status));
        assert.isUndefined(result.devices);
        assert.deepStrictEqual(result.snapshot.aliases, ["gpu-a"]);
        const write = {
          action: "exchange",
          group,
          revision: 1,
          add: ["worker"],
          remove: ["gpu-a"],
          settings: { language: "en" },
        } as const;
        assert.isTrue(linked(yield* call(peer, write)).applied);
        assert.isFalse(linked(yield* call(owner, { ...write, add: ["lost"] })).applied);
        assert.deepStrictEqual(linked(yield* call(owner, status)).snapshot.aliases, ["worker"]);
        yield* call(owner, { ...approval, action: "remove" });
        assert.deepStrictEqual(yield* call(peer, write), { state: "unlinked" });
        yield* call(owner, { action: "stop", group });
        assert.deepStrictEqual(yield* call(peer, status), { state: "off" });
      }),
  );
  it.effect(
    "expires approvals and strips unapproved fields even from an authenticated request",
    () =>
      Effect.gen(function* () {
        const call = yield* fixture;
        const settings = {
          language: "ko",
          password: "never",
          providerInstances: {},
          browserCustomSearchUrl: "file:///secret",
        };
        const { group, settings: stored } = linked(
          yield* call(owner, { ...start, settings }),
        ).snapshot;
        assert.deepStrictEqual(stored, { language: "ko" });
        assert.isFalse(isPersonalInput({ ...start, aliases: ["-oProxyCommand=bad"] }));
        yield* call(peer, request);
        const device = linked(yield* call(owner, status)).devices![0]!;
        yield* TestClock.adjust("6 minutes");
        assert.strictEqual(
          (yield* call(owner, { action: "approve", id: device.id, group })).state,
          "denied",
        );
        assert.strictEqual((yield* call(peer, status)).state, "unlinked");
      }),
  );
});
