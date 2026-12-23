import { assert, it } from "@effect/vitest";
import { ServerSettings } from "@ntpo/contracts";
import { ntpoBotAlertMode } from "@ntpo/contracts/channel-bot-attention";
import * as NodeServices from "@ntpo/shared/testing/nodeServicesWithCrypto";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { ServerConfig } from "../config.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { layerServerSettings } from "../serverSettingsLayers.testkit.ts";
import { ChannelBotMembers } from "./ChannelBotMembers.ts";
import { makeHarness, owner } from "./testkit/ChannelHarness.ts";

const decodeSettings = Schema.decodeUnknownEffect(Schema.fromJsonString(ServerSettings));

it.effect(
  "persists the results-only feed across other edits and honors older clients switching alerts off",
  () =>
    Effect.gen(function* () {
      const server = yield* ServerSettingsService;
      const config = yield* ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const harness = makeHarness({ settingsLayer: Layer.succeed(ServerSettingsService, server) });
      yield* Effect.gen(function* () {
        const members = yield* ChannelBotMembers;
        const check = (expected: string) =>
          Effect.gen(function* () {
            const saved = yield* decodeSettings(yield* fs.readFileString(config.settingsPath));
            assert.strictEqual(
              ntpoBotAlertMode(saved.ntpoBotAlerts, saved.ntpoBotResultsOnly),
              expected,
            );
            const feed = yield* members.attentionFeed(owner, { cursor: 0 });
            assert.strictEqual(ntpoBotAlertMode(feed.mode, feed.resultsOnly), expected);
          });
        for (const mode of ["off", "needs_you", "needs_you_and_results"] as const) {
          yield* server.updateSettings({ ntpoBotAlerts: "off", ntpoBotResultsOnly: true });
          yield* server.updateSettings({ disabledGlobalSkills: ["local"] });
          yield* check("results");
          yield* server.updateSettings({ ntpoBotAlerts: mode });
          yield* check(mode);
        }
      }).pipe(Effect.provide(harness.layer));
    }).pipe(Effect.provide(layerServerSettings().pipe(Layer.provideMerge(NodeServices.layer)))),
);
