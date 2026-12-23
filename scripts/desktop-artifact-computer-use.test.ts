import { vi } from "vite-plus/test";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as NtpoFeatures from "@ntpo/shared/ntpoFeatures";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { assert, describe, it } from "@effect/vitest";

import { PINNED_DRIVER_FILES } from "./build-computer-use-helper-windows.ts";
import {
  CuaDriverArtifactError,
  computerUseHelperEnvironment,
  computerUseHelperRefusal,
  embeddedHelperProblems,
  signedComputerUseHelper,
  stageWindowsComputerUseHelper,
  windowsHelperPayloadMissing,
  withComputerUseHelper,
} from "./desktop-artifact-computer-use.ts";

const signed = {
  bundle: "/stage/computer-use-helper/NTPO Computer Use.app",
  bundleId: "org.ntroppo.ntpo.computer-use",
  signed: true,
};

describe("desktop computer use payload", () => {
  it.effect("carries a Windows helper built on Windows in resources/computer-use-helper", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-win-helper-" });
      const helperDir = path.join(root, "built");
      yield* fs.makeDirectory(path.join(helperDir, "cua-driver"), { recursive: true });
      yield* fs.writeFileString(path.join(helperDir, "NTPO Computer Use.exe"), "helper");
      for (const file of PINNED_DRIVER_FILES)
        yield* fs.writeFileString(path.join(helperDir, "cua-driver", file), file);

      const crossBuild = {
        repoRoot: root,
        stageResourcesDir: path.join(root, "resources"),
        channel: "preview",
        arch: "x64",
        helperDir: undefined,
        signed: false,
      } as const;
      assert.isUndefined(yield* stageWindowsComputerUseHelper(crossBuild));
      assert.isFalse(yield* fs.exists(crossBuild.stageResourcesDir));
      using _enabled = vi
        .spyOn(NtpoFeatures, "isNtpoFeatureEnabled")
        .mockImplementation((name) => name === "computerUse");
      const required = yield* stageWindowsComputerUseHelper(crossBuild).pipe(
        Effect.provideService(HostProcess.Platform, "linux"),
        Effect.flip,
      );
      assert.match(required.message, /needs --computer-use-helper-dir/);
      const staged = yield* stageWindowsComputerUseHelper({
        repoRoot: root,
        stageResourcesDir: path.join(root, "resources"),
        channel: "preview",
        arch: "x64",
        helperDir,
        signed: false,
      });
      if (!staged) return yield* Effect.die("Windows helper was not staged");
      assert.equal(staged, path.join(root, "resources", "computer-use-helper"));
      assert.equal(yield* fs.readFileString(path.join(staged, "NTPO Computer Use.exe")), "helper");
      assert.equal(
        yield* fs.readFileString(path.join(staged, "cua-driver", "cua-driver.exe")),
        "cua-driver.exe",
      );

      const empty = path.join(root, "empty");
      yield* fs.makeDirectory(empty, { recursive: true });
      const error = yield* stageWindowsComputerUseHelper({
        repoRoot: root,
        stageResourcesDir: path.join(root, "other-resources"),
        channel: "preview",
        arch: "x64",
        helperDir: empty,
        signed: false,
      }).pipe(Effect.flip);
      assert.instanceOf(error, CuaDriverArtifactError);
      assert.match(error.message, /NTPO Computer Use\.exe is missing/);

      const withoutDriver = path.join(root, "without-driver");
      yield* fs.makeDirectory(path.join(withoutDriver, "cua-driver"), { recursive: true });
      yield* fs.writeFileString(path.join(withoutDriver, "NTPO Computer Use.exe"), "helper");
      const incomplete = yield* stageWindowsComputerUseHelper({
        repoRoot: root,
        stageResourcesDir: path.join(root, "incomplete-resources"),
        channel: "preview",
        arch: "x64",
        helperDir: withoutDriver,
        signed: false,
      }).pipe(Effect.flip);
      assert.instanceOf(incomplete, CuaDriverArtifactError);
      assert.match(incomplete.message, /cua-driver\/cua-driver\.exe/);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("names every file a Windows helper needs to start", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-win-helper-payload-" });
      const resourcesDir = path.join(root, "resources");
      const helperDir = path.join(resourcesDir, "computer-use-helper");
      const driverDir = path.join(helperDir, "cua-driver");
      const write = () =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(driverDir, { recursive: true });
          yield* fs.writeFileString(path.join(helperDir, "NTPO Computer Use.exe"), "helper");
          for (const file of PINNED_DRIVER_FILES)
            yield* fs.writeFileString(path.join(driverDir, file), file);
        });
      yield* write();
      assert.deepStrictEqual(yield* windowsHelperPayloadMissing(resourcesDir), []);

      for (const [missing, file] of [
        ["computer-use-helper/NTPO Computer Use.exe", "NTPO Computer Use.exe"],
        ["computer-use-helper/cua-driver/cua-driver.exe", "cua-driver/cua-driver.exe"],
        ["computer-use-helper/cua-driver/cua-driver-uia.exe", "cua-driver/cua-driver-uia.exe"],
        ["computer-use-helper/cua-driver/cua-cursor-theme.exe", "cua-driver/cua-cursor-theme.exe"],
      ] as const) {
        const target = path.join(helperDir, file);
        const content = yield* fs.readFileString(target);
        yield* fs.remove(target);
        assert.deepStrictEqual(yield* windowsHelperPayloadMissing(resourcesDir), [missing]);
        yield* fs.writeFileString(target, content);
      }

      yield* fs.remove(driverDir, { recursive: true });
      assert.deepStrictEqual(yield* windowsHelperPayloadMissing(resourcesDir), [
        "computer-use-helper/cua-driver",
        "computer-use-helper/cua-driver/cua-driver.exe",
        "computer-use-helper/cua-driver/cua-driver-uia.exe",
        "computer-use-helper/cua-driver/cua-cursor-theme.exe",
      ]);
      yield* write();
      assert.deepStrictEqual(yield* windowsHelperPayloadMissing(resourcesDir), []);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it("keeps the flag to unsigned mac builds; signed ones always carry the helper", () => {
    assert.isUndefined(computerUseHelperRefusal({ platform: "mac", signed: false }));
    assert.match(
      computerUseHelperRefusal({ platform: "mac", signed: true }) ?? "",
      /always carries the Developer ID helper/,
    );
    assert.isDefined(computerUseHelperRefusal({ platform: "win", signed: false }));
  });

  it("fails a build whose helper was re-signed or signed by another team than ntpo.app", () => {
    const built = { cdhash: "aa11" };
    const app = { team: "TESTTEAM01" };
    assert.deepEqual(
      embeddedHelperProblems({
        helper: signed,
        built,
        embedded: { cdhash: "aa11", team: "TESTTEAM01" },
        app,
      }),
      [],
    );
    assert.lengthOf(
      embeddedHelperProblems({
        helper: signed,
        built,
        embedded: { cdhash: "bb22", team: "TESTTEAM01" },
        app,
      }),
      1,
    );
    assert.match(
      embeddedHelperProblems({
        helper: signed,
        built,
        embedded: { cdhash: "aa11", team: "OTHERTEAM1" },
        app,
      }).join(" "),
      /would refuse its parent/,
    );
    const adHoc = { ...signed, signed: false };
    assert.deepEqual(
      embeddedHelperProblems({
        helper: adHoc,
        built,
        embedded: { cdhash: "aa11", team: undefined },
        app: { team: undefined },
      }),
      [],
    );
    assert.lengthOf(
      embeddedHelperProblems({
        helper: adHoc,
        built,
        embedded: { cdhash: "aa11", team: undefined },
        app,
      }),
      1,
    );
  });

  it("keeps ntpo.app's signer off the helper createBuildConfig places in Contents/Helpers", () => {
    const helper = signedComputerUseHelper(
      "/stage/computer-use-helper/NTPO Computer Use.app",
      "org.ntroppo.ntpo",
    );
    assert.deepEqual(helper, {
      bundle: "/stage/computer-use-helper/NTPO Computer Use.app",
      bundleId: "org.ntroppo.ntpo.computer-use",
      signed: true,
    });
    assert.isUndefined(signedComputerUseHelper(undefined, "org.ntroppo.ntpo"));
    const sign = "/repo/scripts/sign-macos.ts";
    const config = withComputerUseHelper({ appId: "org.ntroppo.ntpo", mac: { sign } }, helper);
    const mac = config.mac as { signIgnore: string[]; sign: string };
    assert.equal(mac.sign, sign);
    assert.notProperty(mac, "identity");
    const ignored = (file: string) =>
      mac.signIgnore.some((pattern) => new RegExp(pattern).test(file));
    const contents = "/dist/mac-arm64/ntpo.app/Contents";
    const placed = contents + "/Helpers/NTPO Computer Use.app";
    assert.isTrue(ignored(placed));
    assert.isTrue(ignored(placed + "/Contents/Resources/cua-driver/cua-driver"));
    assert.isFalse(ignored(contents + "/Frameworks/ntpo Helper (Renderer).app"));
    assert.isFalse(ignored(contents + "/Helpers/NTPO Computer Use Extra.app"));
    assert.isFalse(ignored("/dist/mac-arm64/ntpo.app"));
    assert.match(String(config.afterPack), /desktop-after-pack\.ts$/);
    assert.match(
      String(withComputerUseHelper({ mac: {} }, undefined).afterPack),
      /desktop-after-pack\.ts$/,
    );
    assert.notProperty(withComputerUseHelper({ linux: {} }, undefined), "afterPack");
    assert.deepEqual(computerUseHelperEnvironment(helper), {
      NTPO_DESKTOP_STAGED_COMPUTER_USE_HELPER: "/stage/computer-use-helper/NTPO Computer Use.app",
    });
    assert.deepEqual(computerUseHelperEnvironment(undefined), {});

    const adHoc = withComputerUseHelper({ mac: {} }, { ...signed, signed: false });
    assert.propertyVal(adHoc.mac, "identity", "-");
    assert.propertyVal(adHoc.mac, "notarize", false);
    assert.match(String((adHoc.mac as { sign: string }).sign), /sign-macos-ad-hoc\.ts$/);
    assert.deepEqual(withComputerUseHelper(config, undefined), config);
  });
});
