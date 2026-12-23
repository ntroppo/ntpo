import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as NodeModule from "node:module";

import { createBuildConfig } from "./build-desktop-artifact.ts";

it.layer(NodeServices.layer)("desktop Linux packages", (it) => {
  it.effect("the deb installs only /usr/bin/ntpo and never replaces t3code or ntpo", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const desktopRequire = NodeModule.createRequire(
        path.join(import.meta.dirname, "../apps/desktop/package.json"),
      );
      const builderRequire = NodeModule.createRequire(
        desktopRequire.resolve("electron-builder/package.json"),
      );
      const config = yield* createBuildConfig(
        "linux",
        "AppImage",
        "0.1.2",
        false,
        false,
        undefined,
        undefined,
      );
      const linux = config.linux as { executableName?: string };
      const deb = config.deb as Record<string, unknown> & { fpm: ReadonlyArray<string> };
      assert.strictEqual(linux.executableName, "ntpo");
      assert.strictEqual(deb.packageName, "ntpo");
      assert.notProperty(deb, "afterInstall");
      assert.notProperty(deb, "afterRemove");
      for (const arg of deb.fpm) {
        assert.notMatch(arg, /^--(replaces|conflicts|provides|breaks)$/);
        assert.notMatch(arg, /t3code|ntpo/);
      }

      const render = (template: string) =>
        template.replace(/\$\{([a-zA-Z]+)\}/g, (_, name: string) => {
          const macros: Record<string, string> = {
            executable: linux.executableName ?? "",
            sanitizedProductName: "NTPO",
          };
          if (!(name in macros)) throw new Error(`Macro ${name} is not defined`);
          return macros[name] ?? "";
        });
      const postinst = render(
        yield* fs.readFileString(
          builderRequire.resolve("app-builder-lib/templates/linux/after-install.tpl"),
        ),
      );
      const postrm = render(
        yield* fs.readFileString(
          builderRequire.resolve("app-builder-lib/templates/linux/after-remove.tpl"),
        ),
      );
      assert.include(
        postinst,
        "update-alternatives --install '/usr/bin/ntpo' 'ntpo' '/opt/NTPO/ntpo' 100",
      );
      assert.include(postrm, "update-alternatives --remove 'ntpo' '/opt/NTPO/ntpo'");
      assert.notMatch(`${postinst}\n${postrm}`, /t3code|ntpo/);
    }).pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })))),
  );
});
