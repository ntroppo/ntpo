import {
  CLI_RELEASE_CHECKSUMS_FILE,
  cliArchiveFileName,
  type CliArchivePlatformKey,
} from "./cliRelease.ts";
import { runtimeManifestAssetName } from "./runtimeManifest.ts";

export const NTPO_RELEASE_REPOSITORY = "ntroppo/ntpo";

export const NTPO_RELEASE_REPOSITORY_ENV = "NTPO_RELEASE_REPOSITORY";

export interface ReleaseRepositoryChoice {
  readonly repository: string;
  readonly source: "explicit" | "environment" | "default";
}

export function resolveReleaseRepository(input: {
  readonly explicit?: string | undefined;
  readonly environment: Readonly<Record<string, string | undefined>>;
}): ReleaseRepositoryChoice {
  if (input.explicit !== undefined) {
    return { repository: input.explicit.trim(), source: "explicit" };
  }
  const fromEnvironment = input.environment[NTPO_RELEASE_REPOSITORY_ENV];
  if (fromEnvironment !== undefined) {
    return { repository: fromEnvironment.trim(), source: "environment" };
  }
  return { repository: NTPO_RELEASE_REPOSITORY, source: "default" };
}

export const RELEASE_CHECKSUMS_ASSET = CLI_RELEASE_CHECKSUMS_FILE;

export function releaseArchiveAssetName(
  version: string,
  platformKey: CliArchivePlatformKey,
): string {
  return cliArchiveFileName(version, platformKey);
}

export function releaseArchiveAssetCandidates(
  version: string,
  platformKey: CliArchivePlatformKey,
): ReadonlyArray<string> {
  return [releaseArchiveAssetName(version, platformKey)];
}

export function releaseRuntimeManifestAssetName(version: string): string {
  return runtimeManifestAssetName(version);
}

export function releaseRuntimeManifestAssetCandidates(version: string): ReadonlyArray<string> {
  return [releaseRuntimeManifestAssetName(version)];
}

export function findReleaseAsset<Asset extends { readonly name: string }>(
  assets: ReadonlyArray<Asset>,
  candidates: ReadonlyArray<string>,
): Asset | undefined {
  for (const candidate of candidates) {
    const match = assets.find((asset) => asset.name === candidate);
    if (match !== undefined) return match;
  }
  return undefined;
}
