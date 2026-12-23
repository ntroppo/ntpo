import { expect, it } from "@effect/vitest";
import { ThreadId } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ASSET_ROUTE_PREFIX, issueAssetUrl, resolveAsset } from "./AssetAccess.ts";
import { layerTest } from "./AssetAccess.testkit.ts";
it.effect("limits review downloads to exact workspace report files", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-review-" });
    const issue = (name: string) =>
      issueAssetUrl({
        resource: {
          _tag: "workspace-file",
          threadId: ThreadId.make("thread-1"),
          path: name,
          disposition: "attachment",
        },
        workspaceRoot: root,
      });
    for (const name of ["report.md", "data.csv", "meta.json", "figure.png", "image.jpg"]) {
      yield* fs.writeFileString(path.join(root, name), "example");
      const result = yield* issue(name);
      const suffix = result.relativeUrl.slice(ASSET_ROUTE_PREFIX.length + 1);
      const [token, file] = suffix.split("/");
      expect(yield* resolveAsset(token!, file!)).toMatchObject({
        kind: "file",
        download: true,
        fileName: name,
      });
      expect(yield* resolveAsset(token!, "other.csv")).toBeNull();
    }
    expect((yield* issue("../data.csv").pipe(Effect.flip))._tag).toBe(
      "AssetWorkspacePathValidationError",
    );
    expect((yield* issue("secret.txt").pipe(Effect.flip))._tag).toBe(
      "AssetPreviewTypeValidationError",
    );
  }).pipe(Effect.provide(layerTest)),
);
