import { assert, describe, it } from "@effect/vitest";
import { desktopAppServerStateDirs } from "@ntpo/shared/desktopAppServer";
import * as Option from "effect/Option";

import { resolveDesktopBaseDir, resolveDesktopStateDir } from "./DesktopStatePaths.ts";

const joinPath = (...segments: string[]) => segments.join("/");
const devBaseDir = (ntpoHome: Option.Option<string> = Option.none()) =>
  resolveDesktopBaseDir({
    homeDirectory: "/home/user",
    joinPath,
    ntpoHome,
    isDevelopment: true,
    appVersion: "1.2.3",
  });

const stateDir = (baseDir: string, isDevelopment: boolean) =>
  resolveDesktopStateDir({
    baseDir,
    isDevelopment,
    joinPath,
    ntpoHome: Option.none(),
  });

describe("resolveDesktopBaseDir", () => {
  it("puts a hand-launched dev build in the NTPO home unless a home is configured", () => {
    assert.equal(devBaseDir(), "/home/user/.ntpo");
    assert.equal(devBaseDir(Option.some(" /custom ")), "/custom");
  });

  it("packaged builds keep state where the app-server probe searches, and dev builds never do", () => {
    const home = "/home/user";
    const base = (appVersion: string, isDevelopment: boolean) =>
      resolveDesktopBaseDir({
        homeDirectory: home,
        joinPath,
        ntpoHome: Option.none(),
        isDevelopment,
        appVersion,
      });
    const searched = (dir: string) =>
      desktopAppServerStateDirs.some((relative) => dir === `${home}/${relative}`);
    const packaged = [
      stateDir(base("1.2.3-preview.20261027.1", false), false),
      stateDir(base("1.2.3-preview.20261027.1", false), false),
      stateDir(base("1.2.3-pr.1834.2", false), false),
      stateDir(base("1.2.3", false), false),
    ];
    for (const dir of packaged) assert.ok(searched(dir), dir);
    // A PR preview runs beside stable, so its migrations never touch stable's database.
    assert.equal(packaged[2], `${home}/.ntpo/desktop-nightly/userdata`);
    assert.equal(packaged[3], `${home}/.ntpo/desktop/userdata`);
    assert.ok(!searched(stateDir(base("1.2.3", true), true)));
  });
});
