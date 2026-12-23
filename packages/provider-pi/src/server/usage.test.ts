import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProviderInstanceId } from "@ntpo/contracts";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { PiSettings } from "../settings.ts";
import { piUsageReader } from "./usage.ts";

const decodeSettings = Schema.decodeUnknownSync(PiSettings);

it.effect("includes absolute Pi launch session directories without losing the default", () =>
  Effect.gen(function* () {
    if (piUsageReader.kind !== "transcripts")
      return yield* Effect.die("Expected transcript reader");
    const directories = yield* piUsageReader.directories(
      {
        instanceId: ProviderInstanceId.make("pi"),
        configured: true,
        environment: { HOME: "/instance" },
        config: decodeSettings({ launchArgs: "--session-dir ~/work" }),
      },
      { awaitRefresh: false },
    );
    assert.deepEqual(directories, [
      { dir: "/instance/work" },
      { dir: "/instance/.pi/agent/sessions" },
    ]);
  }).pipe(
    Effect.provideService(HostProcess.HomeDirectory, "/home/test"),
    Effect.provideService(HostProcess.Platform, "linux"),
    Effect.provide(NodeServices.layer),
  ),
);

it("attributes usage records to Pi", () => {
  if (piUsageReader.kind !== "transcripts") throw new Error("Expected transcript reader");
  const state = piUsageReader.format.state?.initial();
  if (state === undefined) throw new Error("Expected scan state");
  const records = piUsageReader.format.parseLine(
    JSON.stringify({
      type: "usage",
      id: "1",
      timestamp: "2026-01-01T00:00:00Z",
      provider: "test",
      model: "model",
      usage: { input: 1 },
    }),
    state,
  );
  assert.equal(records[0]?.provider, "pi");
});
