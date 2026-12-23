import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as DesktopEnvironment from "./DesktopEnvironment.ts";
import * as DesktopConfig from "./DesktopConfig.ts";

const defaultInput = {
  dirname: "/repo/apps/desktop/dist-electron",
  homeDirectory: "/Users/alice",
  platform: "darwin",
  processArch: "arm64",
  appVersion: "0.0.22",
  appPath: "/Applications/NTPO.app/Contents/Resources/app.asar",
  isPackaged: false,
  resourcesPath: "/Applications/NTPO.app/Contents/Resources",
  runningUnderArm64Translation: false,
} satisfies DesktopEnvironment.MakeDesktopEnvironmentInput;

const layerEnvironment = (
  overrides: Partial<DesktopEnvironment.MakeDesktopEnvironmentInput> = {},
  env: Record<string, string | undefined> = {},
) =>
  DesktopEnvironment.layer({
    ...defaultInput,
    ...overrides,
  }).pipe(
    Layer.provide(
      Layer.mergeAll(NodeServices.layer, NodePath.layerPosix, DesktopConfig.layerTest(env)),
    ),
  );

const makeEnvironment = (
  overrides: Partial<DesktopEnvironment.MakeDesktopEnvironmentInput> = {},
  env: Record<string, string | undefined> = {},
) => DesktopEnvironment.DesktopEnvironment.pipe(Effect.provide(layerEnvironment(overrides, env)));

describe("DesktopEnvironment", () => {
  it.effect("gives a preview the stable identity and keeps development apart", () =>
    Effect.gen(function* () {
      const stable = yield* makeEnvironment({ isPackaged: true, appVersion: "1.2.3" });
      const preview = yield* makeEnvironment({
        isPackaged: true,
        appVersion: "1.2.3-preview.20261011.1",
      });
      const dev = yield* makeEnvironment({}, { VITE_DEV_SERVER_URL: "http://localhost:5173" });
      assert.equal(stable.displayName, "ntpo");
      assert.equal(preview.displayName, "ntpo");
      assert.equal(dev.displayName, "ntpo (Dev)");
      assert.equal(stable.appUserModelId, "org.ntroppo.ntpo");
      assert.equal(preview.appUserModelId, "org.ntroppo.ntpo");
      assert.equal(dev.appUserModelId, "org.ntroppo.ntpo.dev");
    }),
  );
  it.effect("derives state paths and development identity inside Effect", () =>
    Effect.gen(function* () {
      const environment = yield* makeEnvironment(
        {},
        {
          NTPO_HOME: " /tmp/t3 ",
          NTPO_COMMIT_HASH: " 0123456789abcdef ",
          NTPO_PORT: "4949",
          VITE_DEV_SERVER_URL: "http://localhost:5173",
          NTPO_DEV_REMOTE_SERVER_ENTRY_PATH: " /remote/server.mjs ",
          NTPO_OTLP_TRACES_URL: " http://127.0.0.1:4318/v1/traces ",
          NTPO_OTLP_METRICS_URL: " http://127.0.0.1:4318/v1/metrics ",
          NTPO_OTLP_LOGS_URL: " http://127.0.0.1:4318/v1/logs ",
          NTPO_OTLP_EXPORT_INTERVAL_MS: "2500",
          NTPO_OTLP_HEADERS: "authorization=Basic%20abc%3D%3D,x-tenant=t3",
          NTPO_OTLP_PROTOCOL: "http/protobuf",
        },
      );

      assert.equal(environment.isDevelopment, true);
      assert.equal(environment.appDataDirectory, "/Users/alice/Library/Application Support");
      assert.equal(environment.baseDir, "/tmp/t3");
      assert.equal(environment.stateDir, "/tmp/t3/userdata");
      assert.equal(environment.desktopSettingsPath, "/tmp/t3/userdata/desktop-settings.json");
      assert.equal(environment.clientSettingsPath, "/tmp/t3/userdata/client-settings.json");
      assert.equal(
        environment.savedEnvironmentRegistryPath,
        "/tmp/t3/userdata/saved-environments.json",
      );
      assert.equal(environment.serverSettingsPath, "/tmp/t3/userdata/settings.json");
      assert.equal(environment.logDir, "/tmp/t3/userdata/logs");
      assert.equal(environment.browserArtifactsDir, "/tmp/t3/userdata/browser-artifacts");
      assert.equal(environment.rootDir, "/repo");
      assert.equal(environment.appRoot, "/repo");
      assert.equal(environment.serverRoot, "/repo");
      assert.equal(environment.backendEntryPath, "/repo/apps/server/dist/bin.mjs");
      assert.equal(environment.backendCwd, "/repo");
      assert.equal(environment.appUserModelId, "org.ntroppo.ntpo.dev");
      assert.equal(environment.linuxDesktopEntryName, "org.ntroppo.ntpo.dev.desktop");
      assert.deepEqual(
        Option.map(environment.devServerUrl, (url) => url.href),
        Option.some("http://localhost:5173/"),
      );
      assert.deepEqual(environment.devRemoteNtpoServerEntryPath, Option.some("/remote/server.mjs"));
      assert.deepEqual(environment.configuredBackendPort, Option.some(4949));
      assert.deepEqual(environment.commitHashOverride, Option.some("0123456789abcdef"));
      assert.deepEqual(environment.otlpTracesUrl, Option.some("http://127.0.0.1:4318/v1/traces"));
      assert.deepEqual(environment.otlpMetricsUrl, Option.some("http://127.0.0.1:4318/v1/metrics"));
      assert.deepEqual(environment.otlpLogsUrl, Option.some("http://127.0.0.1:4318/v1/logs"));
      assert.equal(environment.otlpExportIntervalMs, 2500);
      assert.deepEqual(
        environment.otlpHeaders,
        Option.some({
          authorization: "Basic abc==",
          "x-tenant": "t3",
        }),
      );
      assert.equal(environment.otlpProtocol, "http/protobuf");
    }),
  );

  it.effect(
    "serves a packaged app's renderer from inside that app, so the web calling its bridge is the same build",
    () =>
      Effect.gen(function* () {
        const mac = yield* makeEnvironment({ isPackaged: true });
        assert.equal(
          mac.clientAssetsDir,
          "/Applications/NTPO.app/Contents/Resources/app.asar/apps/server/dist/client",
        );
        assert.isTrue(mac.clientAssetsDir.startsWith(defaultInput.resourcesPath + "/"));
      }),
  );

  it.effect("uses the packaged Windows server sidecar as the backend root", () =>
    Effect.gen(function* () {
      const environment = yield* makeEnvironment({
        platform: "win32",
        isPackaged: true,
        appPath: "/install/resources/app.asar",
        resourcesPath: "/install/resources",
      });

      assert.equal(environment.appRoot, "/install/resources/app.asar");
      assert.equal(environment.serverRoot, "/install/resources/server.asar");
      assert.equal(
        environment.backendEntryPath,
        "/install/resources/server.asar/apps/server/dist/bin.mjs",
      );
      assert.equal(
        environment.clientAssetsDir,
        "/install/resources/server.asar/apps/server/dist/client",
      );
    }),
  );

  it.effect("keeps implicit development state separate from production state", () =>
    Effect.gen(function* () {
      const development = yield* makeEnvironment(
        {},
        { VITE_DEV_SERVER_URL: "http://localhost:5173" },
      );
      const production = yield* makeEnvironment();

      assert.equal(development.stateDir, "/Users/alice/.ntpo/dev");
      assert.equal(production.baseDir, "/Users/alice/.ntpo/desktop");
      assert.equal(production.stateDir, "/Users/alice/.ntpo/desktop/userdata");
    }),
  );

  it.effect(
    "gives stable and preview builds separate state, and an explicit NTPO_HOME still wins",
    () =>
      Effect.gen(function* () {
        const stable = yield* makeEnvironment({ isPackaged: true, appVersion: "1.2.3" });
        const preview = yield* makeEnvironment({
          isPackaged: true,
          appVersion: "1.2.3-preview.20261011.1",
        });
        const configuredPreview = yield* makeEnvironment(
          { isPackaged: true, appVersion: "1.2.3-preview.20261011.1" },
          { NTPO_HOME: "/isolated" },
        );

        assert.equal(stable.stateDir, "/Users/alice/.ntpo/desktop/userdata");
        assert.equal(preview.baseDir, "/Users/alice/.ntpo/desktop-nightly");
        assert.equal(preview.stateDir, "/Users/alice/.ntpo/desktop-nightly/userdata");
        assert.equal(preview.logDir, "/Users/alice/.ntpo/desktop-nightly/userdata/logs");
        assert.equal(configuredPreview.baseDir, "/isolated");
      }),
  );
});
