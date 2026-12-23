import { describe, expect, it } from "vite-plus/test";

import { cliArchiveFileName } from "./cliRelease.ts";
import {
  decodeRuntimeManifest,
  ownRuntimeManifest,
  releaseRuntimeManifest,
  type RuntimeManifest,
} from "./runtimeManifest.ts";

const manifest = (overrides: Partial<RuntimeManifest> = {}): RuntimeManifest => ({
  schema: 1,
  version: "1.2.3",
  protocol: { ssh: { min: 5, max: 5 }, orchestration: { min: 6, max: 7 } },
  capabilities: ["memory-scopes"],
  ...overrides,
});

describe("runtime manifest", () => {
  it("decodes only schema 1", () => {
    expect(decodeRuntimeManifest(JSON.stringify(manifest()))).toEqual(manifest());
    expect(decodeRuntimeManifest(JSON.stringify({ ...manifest(), schema: 2 }))).toBeUndefined();
    expect(decodeRuntimeManifest("not json")).toBeUndefined();
  });

  it("lists every checksummed platform archive in the release asset", () => {
    const own = ownRuntimeManifest({ version: "1.2.3", commitTime: 10 });
    const arm = cliArchiveFileName("1.2.3", "linux-arm64");
    const release = releaseRuntimeManifest(
      own,
      new Map([
        [arm, "a".repeat(64)],
        ["ntpo-1.2.3-arm64.dmg", "b".repeat(64)],
      ]),
    );
    expect(release.platforms).toEqual({ "linux-arm64": { asset: arm, sha256: "a".repeat(64) } });
    expect(release.commitTime).toBe(10);
    expect(() => releaseRuntimeManifest(own, new Map())).toThrow(/no runtime archive/);
  });
});
