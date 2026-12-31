import { describe, expect, it } from "@effect/vitest";
import {
  CHANNEL_GATEWAY_WS_METHODS,
  ChannelGatewayError,
  SLACK_CHANNEL_WS_METHODS,
  SlackChannelSettingsError,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Stream from "effect/Stream";

import {
  gateChannelWsHandlers,
  isServerBotChannelsEnabled,
  isServerBotEnabled,
  isServerInAppBotEnabled,
} from "./channelServerGate.ts";

function withEnv<E>(
  vars: Readonly<Record<string, string | undefined>>,
  run: () => Effect.Effect<void, E>,
) {
  return Effect.acquireUseRelease(
    Effect.sync(() => {
      const previous: Record<string, string | undefined> = {};
      for (const [key, value] of Object.entries(vars)) {
        previous[key] = process.env[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      return previous;
    }),
    run,
    (previous) =>
      Effect.sync(() => {
        for (const [key, value] of Object.entries(previous)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }),
  );
}

describe("channelServerGate", () => {
  it.effect("defaults both server bot feature flags to disabled", () =>
    withEnv({ NTPO_FEATURE_IN_APP_BOT: undefined, NTPO_FEATURE_BOT_CHANNELS: undefined }, () =>
      Effect.sync(() => {
        expect(isServerInAppBotEnabled()).toBe(false);
        expect(isServerBotChannelsEnabled()).toBe(false);
        expect(isServerBotEnabled()).toBe(false);
      }),
    ),
  );

  it.effect("rejects unary and streaming channel and Slack RPCs when disabled", () =>
    withEnv({ NTPO_FEATURE_IN_APP_BOT: undefined, NTPO_FEATURE_BOT_CHANNELS: undefined }, () =>
      Effect.gen(function* () {
        let called = 0;
        const handlers = gateChannelWsHandlers({
          [CHANNEL_GATEWAY_WS_METHODS.listBots]: () =>
            Effect.sync(() => {
              called += 1;
              return "ok";
            }),
          [CHANNEL_GATEWAY_WS_METHODS.subscribeTaskChanges]: () =>
            Stream.sync(() => {
              called += 1;
              return "event";
            }),
          [SLACK_CHANNEL_WS_METHODS.getSettings]: () =>
            Effect.sync(() => {
              called += 1;
              return [];
            }),
          [SLACK_CHANNEL_WS_METHODS.subscribeStatus]: () =>
            Stream.sync(() => {
              called += 1;
              return "status";
            }),
        });

        const listExit = yield* Effect.exit(handlers[CHANNEL_GATEWAY_WS_METHODS.listBots]());
        expect(Exit.isFailure(listExit)).toBe(true);
        expect(listExit._tag === "Failure" && listExit.cause.reasons[0]?._tag === "Fail").toBe(
          true,
        );
        if (listExit._tag === "Failure") {
          const error = yield* Effect.flip(handlers[CHANNEL_GATEWAY_WS_METHODS.listBots]());
          expect(error).toBeInstanceOf(ChannelGatewayError);
          expect((error as ChannelGatewayError).reason).toBe("adapter_unavailable");
        }

        const taskStreamError = yield* Effect.flip(
          Stream.runDrain(handlers[CHANNEL_GATEWAY_WS_METHODS.subscribeTaskChanges]()),
        );
        expect(taskStreamError).toBeInstanceOf(ChannelGatewayError);
        expect((taskStreamError as ChannelGatewayError).reason).toBe("adapter_unavailable");

        const slackError = yield* Effect.flip(handlers[SLACK_CHANNEL_WS_METHODS.getSettings]());
        expect(slackError).toBeInstanceOf(SlackChannelSettingsError);
        expect((slackError as SlackChannelSettingsError).reason).toBe("adapter_unavailable");

        const slackStreamError = yield* Effect.flip(
          Stream.runDrain(handlers[SLACK_CHANNEL_WS_METHODS.subscribeStatus]()),
        );
        expect(slackStreamError).toBeInstanceOf(SlackChannelSettingsError);
        expect((slackStreamError as SlackChannelSettingsError).reason).toBe("adapter_unavailable");
        expect(called).toBe(0);
      }),
    ),
  );

  it.effect("gates channel RPCs on inAppBot while keeping Slack RPCs behind botChannels", () =>
    withEnv({ NTPO_FEATURE_IN_APP_BOT: "1", NTPO_FEATURE_BOT_CHANNELS: undefined }, () =>
      Effect.gen(function* () {
        const handlers = gateChannelWsHandlers({
          [CHANNEL_GATEWAY_WS_METHODS.listBots]: () => Effect.succeed("bots"),
          [SLACK_CHANNEL_WS_METHODS.getSettings]: () => Effect.succeed("slack"),
        });
        expect(yield* handlers[CHANNEL_GATEWAY_WS_METHODS.listBots]()).toBe("bots");
        const slackError = yield* Effect.flip(handlers[SLACK_CHANNEL_WS_METHODS.getSettings]());
        expect(slackError).toBeInstanceOf(SlackChannelSettingsError);
        expect((slackError as SlackChannelSettingsError).reason).toBe("adapter_unavailable");
      }),
    ),
  );

  it.effect("enables both channel and Slack RPCs when botChannels is enabled", () =>
    withEnv({ NTPO_FEATURE_IN_APP_BOT: undefined, NTPO_FEATURE_BOT_CHANNELS: "1" }, () =>
      Effect.gen(function* () {
        const handlers = gateChannelWsHandlers({
          [CHANNEL_GATEWAY_WS_METHODS.listBots]: () => Effect.succeed("bots"),
          [SLACK_CHANNEL_WS_METHODS.getSettings]: () => Effect.succeed("slack"),
        });
        expect(yield* handlers[CHANNEL_GATEWAY_WS_METHODS.listBots]()).toBe("bots");
        expect(yield* handlers[SLACK_CHANNEL_WS_METHODS.getSettings]()).toBe("slack");
      }),
    ),
  );
});
