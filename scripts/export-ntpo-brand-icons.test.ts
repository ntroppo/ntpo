import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import sharp from "sharp";

import { readPngDimensions } from "./lib/icon-export.ts";
import {
  applyIconOutputs,
  exportNtpoIcons,
  renderNtpoIconOutputs,
} from "./export-ntpo-brand-icons.ts";

describe("ntpo brand icon check", () => {
  it.effect("reports stale raster and SVG outputs without changing the output tree", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const pathApi = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-brand-icons-" });
      const outputs = yield* Effect.promise(() =>
        renderNtpoIconOutputs(pathApi.resolve(import.meta.dirname, "..")),
      );
      for (const [directory, prefix] of [
        ["dev", "blueprint"],
        ["prod", "ntpo-black"],
      ] as const) {
        for (const size of [192, 512]) {
          const contents = outputs.get(
            `assets/${directory}/${prefix}-web-icon-${size}x${size}.png`,
          );
          assert.isDefined(contents);
          if (!contents) throw new Error("Missing web icon");
          assert.deepEqual(readPngDimensions(contents), { width: size, height: size });
        }
      }
      for (const size of [192, 512])
        assert.deepEqual(
          outputs.get(`apps/web/public/icon-${size}x${size}.png`),
          outputs.get(`assets/dev/blueprint-web-icon-${size}x${size}.png`),
        );
      for (const [path, size] of [
        ["apps/desktop/resources/tray/tray.png", 16],
        ["apps/desktop/resources/tray/tray@2x.png", 32],
        ["apps/desktop/resources/tray/tray-linux.png", 32],
        ["apps/desktop/resources/tray/trayTemplate.png", 18],
        ["apps/desktop/resources/tray/trayTemplate@2x.png", 36],
      ] as const) {
        const contents = outputs.get(path);
        if (!contents) throw new Error(`Missing tray icon ${path}`);
        assert.deepEqual(readPngDimensions(contents), { width: size, height: size });
      }
      for (const path of [
        "apps/desktop/resources/tray/trayTemplate.png",
        "apps/desktop/resources/tray/trayTemplate@2x.png",
      ]) {
        const contents = outputs.get(path);
        if (!contents) throw new Error(`Missing template icon ${path}`);
        const { data } = yield* Effect.promise(() =>
          sharp(contents).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
        );
        let ink = 0;
        for (let offset = 0; offset < data.length; offset += 4) {
          assert.deepEqual([...data.subarray(offset, offset + 3)], [0, 0, 0]);
          if ((data[offset + 3] ?? 0) > 0) ink++;
        }
        assert.isAbove(ink, 0);
      }
      assert.isFalse([...outputs.keys()].some((path) => path.startsWith("apps/mobile/")));
      assert.equal(
        yield* Effect.promise(() => applyIconOutputs(outputs, root, false, () => {})),
        0,
      );
      assert.equal(yield* Effect.promise(() => exportNtpoIcons(root, true, () => {})), 0);
      const paths = [
        "assets/dev/blueprint-universal-1024.png",
        "apps/desktop/resources/tray/trayTemplate.png",
        "assets/prod/logo.svg",
      ];
      for (const path of paths)
        yield* fs.writeFileString(pathApi.join(root, path), `stale ${path}`);
      const before = yield* Effect.forEach([...outputs.keys()], (path) =>
        fs.readFile(pathApi.join(root, path)),
      );
      const messages: string[] = [];
      assert.equal(
        yield* Effect.promise(() =>
          exportNtpoIcons(root, true, (message) => messages.push(message)),
        ),
        1,
      );
      for (const path of paths) assert.include(messages, `stale ${path}`);
      const after = yield* Effect.forEach([...outputs.keys()], (path) =>
        fs.readFile(pathApi.join(root, path)),
      );
      assert.deepEqual(after, before);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
