import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Stream from "effect/Stream";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { CLI_ARCHIVE_PLATFORM_KEYS, cliArchiveFileName } from "./cliRelease.ts";
import { servedRuntimeProtocolRanges } from "./sshRuntimeProtocol.ts";

const RUNTIME_MANIFEST_SCHEMA = 1;
export const RUNTIME_MANIFEST_ARCHIVE_ENTRY = "ntpo-runtime.json";

export function runtimeManifestAssetName(version: string): string {
  return `ntpo-${version}-runtime.json`;
}

const RUNTIME_CAPABILITIES: ReadonlyArray<string> = ["memory-scopes"];

const ProtocolRange = Schema.Struct({ min: Schema.Int, max: Schema.Int });

export const RuntimeManifest = Schema.Struct({
  schema: Schema.Literal(RUNTIME_MANIFEST_SCHEMA),
  version: Schema.String,
  commit: Schema.optionalKey(Schema.String),
  commitTime: Schema.optionalKey(Schema.Int),
  protocol: Schema.Struct({ ssh: ProtocolRange, orchestration: ProtocolRange }),
  capabilities: Schema.Array(Schema.String),
  platforms: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Struct({ asset: Schema.String, sha256: Schema.String })),
  ),
});
export type RuntimeManifest = typeof RuntimeManifest.Type;

const decodeManifestJson = Schema.decodeUnknownOption(Schema.fromJsonString(RuntimeManifest));
export function decodeRuntimeManifest(text: string): RuntimeManifest | undefined {
  return Option.getOrUndefined(decodeManifestJson(text));
}

export function ownRuntimeManifest(input: {
  readonly version: string;
  readonly commit?: string | undefined;
  readonly commitTime?: number | undefined;
}): RuntimeManifest {
  return {
    schema: RUNTIME_MANIFEST_SCHEMA,
    version: input.version,
    ...(input.commit === undefined ? {} : { commit: input.commit }),
    ...(input.commitTime === undefined ? {} : { commitTime: input.commitTime }),
    protocol: servedRuntimeProtocolRanges(),
    capabilities: [...RUNTIME_CAPABILITIES],
  };
}

export function releaseRuntimeManifest(
  manifest: RuntimeManifest,
  checksums: ReadonlyMap<string, string>,
): RuntimeManifest {
  const platforms: Record<string, { asset: string; sha256: string }> = {};
  for (const key of CLI_ARCHIVE_PLATFORM_KEYS) {
    const asset = cliArchiveFileName(manifest.version, key);
    const sha256 = checksums.get(asset);
    if (sha256 !== undefined) platforms[key] = { asset, sha256 };
  }
  if (Object.keys(platforms).length === 0)
    throw new Error(`SHA256SUMS lists no runtime archive for ntpo ${manifest.version}.`);
  const { platforms: _ignored, ...rest } = manifest;
  return { ...rest, platforms };
}

export const archiveSha256 = Effect.fn("release.archiveSha256")(function* (path: string) {
  const fs = yield* FileSystem.FileSystem;
  const hash = sha256.create();
  yield* fs.stream(path).pipe(Stream.runForEach((chunk) => Effect.sync(() => hash.update(chunk))));
  return bytesToHex(hash.digest());
});
