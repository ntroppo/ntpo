import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";
import { ClientSettingsPatch, ClientSettingsSchema } from "./settings.ts";

const decode = Schema.decodeUnknownSync(ClientSettingsSchema);
const decodePatch = Schema.decodeUnknownSync(ClientSettingsPatch);

it("defaults task threads beside chat while preserving an explicit client preference", () => {
  expect(decode({}).ntpoBotTaskThreadsBesideChat).toBe(true);
  expect(decode({ ntpoBotTaskThreadsBesideChat: false }).ntpoBotTaskThreadsBesideChat).toBe(false);
  expect(decodePatch({ ntpoBotTaskThreadsBesideChat: false })).toEqual({
    ntpoBotTaskThreadsBesideChat: false,
  });
});

it("keeps the bot home's Suggested section shown until this device hides it", () => {
  expect(decode({}).ntpoBotSuggestedHidden).toBe(false);
  expect(decode({ ntpoBotSuggestedHidden: true }).ntpoBotSuggestedHidden).toBe(true);
  expect(decodePatch({ ntpoBotSuggestedHidden: true })).toEqual({ ntpoBotSuggestedHidden: true });
});
