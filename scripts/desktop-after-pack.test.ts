// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import desktopAfterPack from "./desktop-after-pack.ts";

it("adds no t3code or ntpo alias beside the packaged Linux executable", async () => {
  const directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-after-pack-"));
  try {
    await desktopAfterPack({
      appOutDir: directory,
      electronPlatformName: "linux",
      arch: -1,
      packager: { appInfo: { productFilename: "NTPO" }, executableName: "ntpo" },
    });
    expect(NodeFS.readdirSync(directory)).toEqual([]);
  } finally {
    NodeFS.rmSync(directory, { recursive: true, force: true });
  }
});
