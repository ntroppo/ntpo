import { describe, expect, it } from "vite-plus/test";

import { resolveBrandChannel } from "./brandChannel";

describe("brandChannel", () => {
  it.each([
    ["Dev", "dev"],
    [" dev ", "dev"],
    ["Latest", "stable"],
    ["Beta", "stable"],
    ["", "stable"],
  ] as const)("resolves %s to %s", (stageLabel, channel) => {
    expect(resolveBrandChannel(stageLabel)).toBe(channel);
  });
});
