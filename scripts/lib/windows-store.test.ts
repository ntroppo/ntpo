import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as NodeURL from "node:url";
import { stageWindowsStorePackage, windowsStorePackageVersion } from "./windows-store.ts";

it.effect("numbers Store packages so every release sorts after the previous one", () =>
  Effect.gen(function* () {
    const versions = yield* Effect.forEach(
      ["0.1.4", "0.1.10", "0.2.0", "1.0.0"],
      windowsStorePackageVersion,
    );
    assert.deepEqual(versions, ["1.1.4.0", "1.1.10.0", "1.2.0.0", "2.0.0.0"]);
    for (const refused of ["0.1.4-preview.20261231.1", "0.1", "0.1.70000", "65535.0.0"]) {
      assert.isTrue(Exit.isFailure(yield* Effect.exit(windowsStorePackageVersion(refused))));
    }
  }),
);

it.layer(NodeServices.layer)("Microsoft Store package", (it) => {
  it.effect(
    "stages our logos and a manifest with nothing left for electron-builder to fill in",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const buildResourcesDir = yield* fs.makeTempDirectoryScoped();
        yield* stageWindowsStorePackage({
          repoRoot: NodeURL.fileURLToPath(new URL("../..", import.meta.url)),
          buildResourcesDir,
          version: "0.1.4",
          arch: "x64",
          executableName: "NTPO",
          description: "Agents & research",
        });
        const manifest = yield* fs.readFileString(
          path.join(buildResourcesDir, "ntpo-store-manifest.xml"),
        );
        assert.include(manifest, 'Version="1.1.4.0"');
        assert.include(manifest, 'Executable="app\\NTPO.exe"');
        assert.include(manifest, "Agents &amp; research");
        assert.notInclude(manifest, "${");
        const logos = yield* fs.readDirectory(path.join(buildResourcesDir, "appx"));
        for (const [, name] of manifest.matchAll(/assets\\(\w+)\.png/gu)) {
          assert.isTrue(
            logos.some((logo) => logo.startsWith(`${name}.scale-`)),
            name,
          );
        }
      }),
  );
});
