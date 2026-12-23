import "vite-plus/test/config";
import { defaultInclude, defineConfig } from "vite-plus";
import { type PackUserConfig } from "vite-plus/pack";

import { isDesktopRuntimeExternalDependency } from "../../scripts/lib/desktop-external-packages.ts";
import { resolveBuildCommitTime } from "../../scripts/lib/build-commit-time.ts";
import { loadRepoEnv } from "../../scripts/lib/public-config.ts";
import { withDevElectronLaunch } from "./scripts/dev-electron-pack.ts";

const repoEnv = loadRepoEnv();

const isMainProcessExternal = (id: string) =>
  id === "electron" || id.startsWith("electron/") || isDesktopRuntimeExternalDependency(id);
const shouldLaunchElectronAfterPack = process.env.NTPO_DESKTOP_DEV === "1";
const devElectronPack = (configs: PackUserConfig[]) =>
  shouldLaunchElectronAfterPack ? withDevElectronLaunch(import.meta.dirname, configs) : configs;
const publicConfigDefine = {
  __NTPO_BUILD_RELAY_URL__: JSON.stringify(repoEnv.NTPO_RELAY_URL?.trim() ?? ""),
  __NTPO_BUILD_HOSTED_APP_URL__: JSON.stringify(repoEnv.NTPO_HOSTED_APP_URL?.trim() ?? ""),
  __NTPO_BUILD_CLERK_PUBLISHABLE_KEY__: JSON.stringify(
    repoEnv.NTPO_CLERK_PUBLISHABLE_KEY?.trim() ?? "",
  ),
};
const mainProcessDefine = {
  ...publicConfigDefine,
  __NTPO_BUILD_COMMIT_TIME__: JSON.stringify(resolveBuildCommitTime(import.meta.dirname)),
};

const sandboxedPreload = {
  banner: { js: "(() => {" },
  footer: { js: "})();" },
} as const;

export default defineConfig({
  run: {
    tasks: {
      build: {
        command: "vp pack",
        dependsOn: ["ntpo#build"],
        cache: false,
      },
      dev: {
        command: "cross-env NTPO_DESKTOP_DEV=1 vp pack --watch",
        dependsOn: ["ntpo#build"],
        cache: false,
      },
      "dev:bundle": {
        command: "vp pack --watch",
        cache: false,
      },
      "dev:electron": {
        command: "node scripts/dev-electron.mjs",
        dependsOn: ["ntpo#build"],
        cache: false,
      },
      typecheck: {
        command: "tsc --noEmit",
        cache: { input: [{ auto: true }, "!*.tsbuildinfo"] },
      },
    },
  },
  pack: devElectronPack([
    {
      format: "cjs",
      outDir: "dist-electron",
      dts: false,
      sourcemap: true,
      outExtensions: () => ({ js: ".cjs" }),
      define: mainProcessDefine,
      outputOptions: { codeSplitting: false },
      entry: ["src/main.ts"],
      clean: true,
      deps: {
        alwaysBundle: (id) => !id.startsWith("node:") && !isMainProcessExternal(id),
        neverBundle: isMainProcessExternal,
        onlyBundle: false,
      },
    },
    {
      format: "cjs",
      outDir: "dist-electron",
      dts: false,
      sourcemap: true,
      outExtensions: () => ({ js: ".cjs" }),
      define: publicConfigDefine,
      entry: [
        "src/workbench/reviewWorker.ts",
        "src/electron/WindowsForegroundFocusWorker.ts",
        "src/snapShot/GlobalShiftShortcutWorker.ts",
        "src/snapShot/RegionSnapShotWorker.ts",
        "src/snapShot/SnapShotAccessibilityWorker.ts",
      ],
      clean: false,
      deps: {
        alwaysBundle: (id) => !id.startsWith("node:") && !isMainProcessExternal(id),
        neverBundle: isMainProcessExternal,
        onlyBundle: false,
      },
    },
    {
      format: "cjs",
      outDir: "dist-electron",
      dts: false,
      sourcemap: true,
      outExtensions: () => ({ js: ".cjs" }),
      entry: ["src/boot.ts", "src/compileCache.ts", "src/serverCompileCache.ts"],
      clean: false,
      deps: {
        neverBundle: (id) => id === "./main.cjs" || id === "./compileCache.cjs",
      },
    },
    {
      format: "cjs",
      outDir: "dist-electron",
      dts: false,
      sourcemap: true,
      outExtensions: () => ({ js: ".cjs" }),
      define: publicConfigDefine,
      entry: ["src/preload.ts"],
      ...sandboxedPreload,
      deps: {
        alwaysBundle: (id) =>
          id === "@clerk/electron" ||
          id.startsWith("@clerk/electron/") ||
          id === "@ntpo/shared/ntpoConnect" ||
          id === "@ntpo/contracts" ||
          id === "effect" ||
          id.startsWith("effect/") ||
          id === "@ntpo/contracts/legacyT3Names",
      },
    },
    {
      format: "cjs",
      outDir: "dist-electron",
      dts: false,
      sourcemap: true,
      outExtensions: () => ({ js: ".cjs" }),
      entry: ["src/mac-permission-preload.ts"],
      ...sandboxedPreload,
    },
  ]),
  test: {
    testTimeout: 15_000,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: [...defaultInclude],
          exclude: ["**/node_modules/**"],
          setupFiles: [
            "../../packages/shared/src/testing/longTempDir.ts",
            "../../packages/shared/src/testing/providerEnv.ts",
            "../../packages/shared/src/testing/gitEnv.setup.ts",
          ],
          globalSetup: [
            "../../scripts/lib/node-runtime.ts",
            "../../packages/shared/src/testing/gitConfigGuard.ts",
          ],
        },
      },
    ],
    alias: [
      {
        find: /^electron$/,
        replacement: `${import.meta.dirname}/src/testing/electronStub.ts`,
      },
    ],
  },
});
