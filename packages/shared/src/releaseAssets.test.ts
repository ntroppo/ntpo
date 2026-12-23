import { describe, expect, it } from "vite-plus/test";

import { CLI_ARCHIVE_PLATFORM_KEYS, cliArchiveFileName } from "./cliRelease.ts";
import {
  findReleaseAsset,
  NTPO_RELEASE_REPOSITORY,
  NTPO_RELEASE_REPOSITORY_ENV,
  resolveReleaseRepository,
  RELEASE_CHECKSUMS_ASSET,
  releaseArchiveAssetCandidates,
  releaseArchiveAssetName,
  releaseRuntimeManifestAssetCandidates,
  releaseRuntimeManifestAssetName,
} from "./releaseAssets.ts";
import { runtimeManifestAssetName } from "./runtimeManifest.ts";

describe("releaseAssets", () => {
  it("reads every archive the producer writes under the existing release file names", () => {
    for (const key of CLI_ARCHIVE_PLATFORM_KEYS) {
      const produced = releaseArchiveAssetName("1.2.3", key);
      expect(produced).toBe(cliArchiveFileName("1.2.3", key));
      expect(releaseArchiveAssetCandidates("1.2.3", key)).toContain(produced);
    }
    const manifest = releaseRuntimeManifestAssetName("1.2.3");
    expect(manifest).toBe(runtimeManifestAssetName("1.2.3"));
    expect(releaseRuntimeManifestAssetCandidates("1.2.3")).toContain(manifest);
    expect(RELEASE_CHECKSUMS_ASSET).toBe("SHA256SUMS");
  });

  it("picks the first candidate a release carries, whatever order the release lists them", () => {
    const assets = [{ name: "old-name" }, { name: "new-name" }];
    expect(findReleaseAsset(assets, ["new-name", "old-name"])).toEqual({ name: "new-name" });
    expect(findReleaseAsset(assets, ["missing", "old-name"])).toEqual({ name: "old-name" });
    expect(findReleaseAsset(assets, ["missing"])).toBeUndefined();
  });
  it("chooses the release repository by flag, then NTPO_RELEASE_REPOSITORY, then the default", () => {
    const fromEnvironment = { [NTPO_RELEASE_REPOSITORY_ENV]: " env-owner/env-releases " };
    expect(resolveReleaseRepository({ environment: fromEnvironment })).toEqual({
      repository: "env-owner/env-releases",
      source: "environment",
    });
    expect(resolveReleaseRepository({ environment: {} })).toEqual({
      repository: NTPO_RELEASE_REPOSITORY,
      source: "default",
    });
    expect(
      resolveReleaseRepository({
        explicit: "flag-owner/flag-releases",
        environment: fromEnvironment,
      }),
    ).toEqual({ repository: "flag-owner/flag-releases", source: "explicit" });
    expect(
      resolveReleaseRepository({ environment: { [NTPO_RELEASE_REPOSITORY_ENV]: "" } }),
    ).toEqual({ repository: "", source: "environment" });
    expect(resolveReleaseRepository({ explicit: " ", environment: fromEnvironment })).toEqual({
      repository: "",
      source: "explicit",
    });
  });
});
