import {
  CHANNEL_GATEWAY_WS_METHODS,
  ChannelGatewayError,
  SLACK_CHANNEL_WS_METHODS,
  SlackChannelSettingsError,
} from "@ntpo/contracts";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

export const isServerInAppBotEnabled = (): boolean => isNtpoFeatureEnabled("inAppBot");
export const isServerBotChannelsEnabled = (): boolean => isNtpoFeatureEnabled("botChannels");
export const isServerBotEnabled = (): boolean =>
  isServerInAppBotEnabled() || isServerBotChannelsEnabled();

const CHANNEL_STREAM_METHODS = new Set<string>([CHANNEL_GATEWAY_WS_METHODS.subscribeTaskChanges]);
const SLACK_METHODS = new Set<string>(Object.values(SLACK_CHANNEL_WS_METHODS));
const SLACK_STREAM_METHODS = new Set<string>([SLACK_CHANNEL_WS_METHODS.subscribeStatus]);

const channelUnavailable = () => new ChannelGatewayError({ reason: "adapter_unavailable" });
const slackUnavailable = () => new SlackChannelSettingsError({ reason: "adapter_unavailable" });

/**
 * Wraps `ServerWsChannelRpcGroup` handlers so `channel.*` calls require `inAppBot` or
 * `botChannels`, and `slackChannel.*` calls require `botChannels`. Disabled calls fail with
 * each group's declared `adapter_unavailable` error without touching the underlying service.
 */
export function gateChannelWsHandlers<H extends Readonly<Record<string, unknown>>>(handlers: H): H {
  const gated: Record<string, unknown> = {};
  for (const [method, handler] of Object.entries(handlers)) {
    if (typeof handler !== "function") {
      gated[method] = handler;
      continue;
    }
    const isSlack = SLACK_METHODS.has(method);
    const isStream = isSlack
      ? SLACK_STREAM_METHODS.has(method)
      : CHANNEL_STREAM_METHODS.has(method);
    gated[method] = (...args: ReadonlyArray<unknown>) => {
      const enabled = isSlack ? isServerBotChannelsEnabled() : isServerBotEnabled();
      if (!enabled) {
        const error = isSlack ? slackUnavailable() : channelUnavailable();
        return isStream ? Stream.fail(error) : Effect.fail(error);
      }
      return (handler as (...callArgs: ReadonlyArray<unknown>) => unknown)(...args);
    };
  }
  return gated as H;
}
