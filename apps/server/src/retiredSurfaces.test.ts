import { expect, it } from "@effect/vitest";
import { WS_METHODS } from "@ntpo/contracts";
import { ServerWsRpcGroup } from "./ws.ts";

it("keeps obsolete browser and computer actions out of the mounted RPC group", () => {
  const retired = Object.entries(WS_METHODS).filter(([key]) =>
    /^(preview|subscribePreview|computerUse|serverCheckComputerUse|browserClaims|siteNotes)/.test(
      key,
    ),
  );
  expect(retired.length).toBeGreaterThan(0);
  const mounted = new Set<string>(ServerWsRpcGroup.requests.keys());
  expect(retired.filter(([, tag]) => mounted.has(tag))).toEqual([]);
  expect(mounted.has(WS_METHODS.subscribeServerConfig)).toBe(true);
});
