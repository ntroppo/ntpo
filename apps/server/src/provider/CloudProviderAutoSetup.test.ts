import { assert, describe, it } from "@effect/vitest";
import {
  DEFAULT_SERVER_SETTINGS,
  ProviderDriverKind,
  ProviderInstanceId,
  resolveProjectProviderInstanceEnabled,
  type ServerSettings,
} from "@ntpo/contracts";
import { SpawnExecutableResolution } from "@ntpo/shared/shell";
import * as Effect from "effect/Effect";

import * as ServerSettingsModule from "../serverSettings.ts";
import { make, planCloudAutoSetup } from "./CloudProviderAutoSetup.ts";

const cli = { cursorAgent: "/home/me/.local/bin/cursor-agent" };
const none = { cursorAgent: undefined };
const withInstances = (
  providerInstances: Record<string, { driver: string; enabled?: boolean; config?: unknown }>,
): Pick<ServerSettings, "providerInstances"> =>
  ({ providerInstances }) as unknown as Pick<ServerSettings, "providerInstances">;

describe("planCloudAutoSetup", () => {
  it("sets up Cursor Cloud from the CLI on a fresh machine", () => {
    assert.deepEqual(planCloudAutoSetup(withInstances({}), cli), [
      {
        provider: "cursorCloud",
        siblingId: ProviderInstanceId.make("cursor"),
        command: cli.cursorAgent,
      },
    ]);
    assert.deepEqual(planCloudAutoSetup(withInstances({}), none), []);
  });

  it("never overrides a provider the person configured", () => {
    for (const instances of [
      { work: { driver: "cursor", enabled: false } },
      { cursorCloud: { driver: "cursorCloud", enabled: false } },
    ]) {
      assert.deepEqual(planCloudAutoSetup(withInstances(instances), cli), []);
    }
  });
});

describe("CloudProviderAutoSetup.apply", () => {
  it.effect("turns Cursor on, which turns Cursor Cloud on, and runs only once", () =>
    Effect.gen(function* () {
      const settings = yield* ServerSettingsModule.ServerSettingsService;
      const service = yield* make;
      const done = yield* service.apply;
      assert.deepEqual(
        done.map((step) => step.provider),
        ["cursorCloud"],
      );
      const after = yield* settings.getSettings;
      for (const id of ["cursor", "cursorCloud"]) {
        assert.isTrue(
          resolveProjectProviderInstanceEnabled(after, null, ProviderInstanceId.make(id)),
          id,
        );
      }

      // Turning off what setup created is final: the next refresh does not turn it back on.
      yield* settings.updateProviderInstance({
        operation: "upsert",
        instanceId: ProviderInstanceId.make("cursor"),
        instance: { driver: ProviderDriverKind.make("cursor"), enabled: false },
      });
      assert.deepEqual(yield* service.apply, []);
      assert.isFalse(
        resolveProjectProviderInstanceEnabled(
          yield* settings.getSettings,
          null,
          ProviderInstanceId.make("cursor"),
        ),
      );
    }).pipe(
      Effect.provideService(SpawnExecutableResolution, async (command) =>
        command === "cursor-agent" ? cli.cursorAgent : undefined,
      ),
      Effect.provide(ServerSettingsModule.ServerSettingsService.layerTest()),
    ),
  );

  it.effect("leaves settings untouched when no vendor CLI is installed", () =>
    Effect.gen(function* () {
      const settings = yield* ServerSettingsModule.ServerSettingsService;
      const before = yield* settings.getSettings;
      assert.deepEqual(yield* (yield* make).apply, []);
      assert.deepEqual((yield* settings.getSettings).providerInstances, before.providerInstances);
      assert.deepEqual(before.providerInstances, DEFAULT_SERVER_SETTINGS.providerInstances);
    }).pipe(
      Effect.provideService(SpawnExecutableResolution, () => undefined),
      Effect.provide(ServerSettingsModule.ServerSettingsService.layerTest()),
    ),
  );
});
