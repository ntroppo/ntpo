import { describe, expect, it } from "vite-plus/test";

import { CITATION_LINK_PROTOCOLS, isOwnedEnvName } from "./legacyT3Names.ts";

describe("isOwnedEnvName", () => {
  it("hides the server's own names from terminals and agents", () => {
    expect(isOwnedEnvName("NTPO_HOME")).toBe(true);
    expect(isOwnedEnvName("NTPO_CLI_PATH")).toBe(true);
    expect(isOwnedEnvName("NTPO_BOOT_SERVICE_UNIT")).toBe(true);
    expect(isOwnedEnvName("NTPO_PORT")).toBe(true);
    expect(isOwnedEnvName("T3CODE_HOME")).toBe(false);
    expect(isOwnedEnvName("PATH")).toBe(false);
  });
});

describe("CITATION_LINK_PROTOCOLS", () => {
  it("citation protocols stay the two shipped values; a third needs a backfill migration", () => {
    expect(CITATION_LINK_PROTOCOLS).toEqual(["t3-citation", "ntpo-citation"]);
  });
});
