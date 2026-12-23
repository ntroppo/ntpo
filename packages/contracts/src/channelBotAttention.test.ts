import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";
import { ChannelAttentionFeedResult, ntpoBotAlertMode } from "./channelBotAttention.ts";
import { ServerSettings, ServerSettingsPatch } from "./settings.ts";

const settings = Schema.decodeUnknownSync(ServerSettings);
const patch = Schema.decodeUnknownSync(ServerSettingsPatch);
const encode = Schema.encodeSync(ServerSettings);
const feed = Schema.decodeUnknownSync(ChannelAttentionFeedResult);
const old = Schema.Literals(["off", "needs_you", "needs_you_and_results"]);
const legacySettings = Schema.decodeUnknownSync(Schema.Struct({ ntpoBotAlerts: old }));
const legacyFeed = Schema.decodeUnknownSync(Schema.Struct({ mode: old }));

it("keeps the previous bot alert default and round-trips every choice through settings and the feed", () => {
  expect(settings({}).ntpoBotAlerts).toBe("needs_you");
  for (const mode of ["off", "needs_you", "needs_you_and_results"]) {
    const update = patch({ ntpoBotAlerts: mode });
    expect(update.ntpoBotAlerts).toBe(mode);
    const saved = encode(settings(update));
    expect(settings(saved).ntpoBotAlerts).toBe(mode);
    expect(feed({ cursor: 0, hasMore: false, events: [], mode }).mode).toBe(mode);
  }
  expect(() => patch({ ntpoBotAlerts: "results" })).toThrow();
  expect(() => feed({ cursor: 0, hasMore: false, events: [], mode: "results" })).toThrow();
});

it("uses the old off value on the wire so a legacy reader can ignore the results flag safely", () => {
  const encoded = encode(settings(patch({ ntpoBotAlerts: "off", ntpoBotResultsOnly: true })));
  expect(legacySettings(encoded)).toEqual({ ntpoBotAlerts: "off" });
  const saved = settings(encoded);
  expect(ntpoBotAlertMode(saved.ntpoBotAlerts, saved.ntpoBotResultsOnly)).toBe("results");
  const batch = feed({
    cursor: 0,
    hasMore: false,
    events: [],
    mode: "off",
    resultsOnly: true,
  });
  expect(ntpoBotAlertMode(batch.mode, batch.resultsOnly)).toBe("results");
  expect(legacyFeed(batch)).toEqual({ mode: "off" });
  expect(ntpoBotAlertMode("needs_you", true)).toBe("needs_you");
  expect(ntpoBotAlertMode("off")).toBe("off");
  expect(() => patch({ ntpoBotResultsOnly: "true" })).toThrow();
});
