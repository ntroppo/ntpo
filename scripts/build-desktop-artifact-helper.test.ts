import { vi } from "vite-plus/test";
import * as NtpoFeatures from "@ntpo/shared/ntpoFeatures";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Layer from "effect/Layer";
import * as Effect from "effect/Effect";
import { createBuildConfig, DESKTOP_EXTRA_RESOURCES } from "./build-desktop-artifact.ts";

it.effect("places the signed computer use helper under Contents/Helpers", () =>
  Effect.gen(function* () {
    using _enabled = vi
      .spyOn(NtpoFeatures, "isNtpoFeatureEnabled")
      .mockImplementation((name) => name === "computerUse");
    const config = yield* createBuildConfig(
      "mac",
      "dmg",
      "1.2.3-preview.20261024.1",
      true,
      false,
      undefined,
      undefined,
      false,
      undefined,
      false,
      "/tmp/ntpo-computer-use/NTPO Computer Use.app",
    );
    assert.deepStrictEqual(config.extraResources, [
      ...DESKTOP_EXTRA_RESOURCES.filter((resource) => resource.to !== "cua-driver"),
      {
        from: "/tmp/ntpo-computer-use/NTPO Computer Use.app",
        to: "../Helpers/NTPO Computer Use.app",
      },
    ]);
  }).pipe(
    Effect.provide(
      Layer.mergeAll(NodeServices.layer, ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} }))),
    ),
  ),
);
