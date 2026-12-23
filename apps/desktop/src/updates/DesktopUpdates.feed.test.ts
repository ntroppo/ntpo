import { DEFAULT_DESKTOP_SETTINGS } from "../settings/DesktopAppSettings.ts";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import * as DesktopUpdates from "./DesktopUpdates.ts";
import { flushCallbacks, makeHarness } from "./updatesTestHarness.ts";

const feedsAfterConfigure = (env: Record<string, string>) => {
  const harness = makeHarness({ env });
  return Effect.scoped(
    DesktopUpdates.DesktopUpdates.pipe(Effect.flatMap((updates) => updates.configure)),
  ).pipe(Effect.provide(harness.layer), Effect.as(harness.feedUrls()));
};

describe("DesktopUpdates feed", () => {
  it.effect(
    "offers a new Windows QA build during an open session without a manual check or download",
    () => {
      const version = "0.1.3-preview.20261220.2";
      let published = false;
      const harness = makeHarness({
        qaPackage: "installed",
        platform: "win32",
        appVersion: "0.1.3-preview.20261220.1",
        env: { NTPO_DESKTOP_MOCK_UPDATES: "false" },
        installPolicy: "paused",
        checkForUpdates: Effect.sync(() => {
          if (published) harness.emit("update-available", { version });
          else harness.emit("update-not-available");
        }),
      });
      return Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* DesktopUpdates.DesktopUpdates;
          yield* updates.configure;
          yield* TestClock.adjust("15 seconds");
          assert.equal((yield* updates.getState).status, "up-to-date");
          published = true;
          yield* TestClock.adjust("5 minutes");
          assert.equal(harness.sentStates.at(-1)?.status, "available");
          assert.equal(harness.sentStates.at(-1)?.availableVersion, version);
          yield* TestClock.adjust("5 minutes");
          assert.equal((yield* updates.getState).status, "available");
          assert.equal(harness.downloadCount(), 0);
          assert.equal(harness.quitAndInstalls(), 0);
        }),
      ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
    },
  );

  // Pointing electron-updater at a feed constructs it, and an unpackaged Linux dev build's
  // "0.0" version makes that throw at startup.
  it.effect("sets the mock feed only when updates are enabled (#1545)", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* feedsAfterConfigure({ NTPO_DISABLE_AUTO_UPDATE: "true" }), []);
      assert.deepEqual(yield* feedsAfterConfigure({}), [
        { provider: "generic", url: "http://localhost:4141" },
      ]);
    }),
  );
});

it.effect("enables only installed Windows QA and honors manual updates", () =>
  Effect.gen(function* () {
    for (const qaPackage of ["installed", "zip"] as const) {
      const harness = makeHarness({
        qaPackage,
        platform: "win32",
        appVersion: "0.1.3-preview.20261220.1",
        env: { NTPO_DESKTOP_MOCK_UPDATES: "false" },
        initialSettings: {
          ...DEFAULT_DESKTOP_SETTINGS,
          updateInstallPolicy: "paused",
        },
      });
      yield* Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* DesktopUpdates.DesktopUpdates;
          yield* updates.configure;
          assert.equal((yield* updates.getState).enabled, qaPackage === "installed");
          if (qaPackage === "installed") {
            assert.deepEqual(harness.feedUrls(), ["ntpo:windows-qa"]);
            harness.emit("update-available", { version: "0.1.3-preview.20261220.2" });
            yield* flushCallbacks;
            assert.equal((yield* updates.getState).availableVersion, "0.1.3-preview.20261220.2");
          }
        }),
      ).pipe(Effect.provide(harness.layer));
    }
  }),
);
