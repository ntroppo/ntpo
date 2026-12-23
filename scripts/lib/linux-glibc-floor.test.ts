// @effect-diagnostics nodeBuiltinImport:off - Reads the real prebuilt binaries this patches.
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { lowerLinuxGlibcFloor } from "./linux-glibc-floor.ts";

const require = NodeModule.createRequire(
  NodePath.resolve(import.meta.dirname, "../../apps/server/package.json"),
);
const nodePty = NodePath.dirname(require.resolve("node-pty/package.json"));

describe("glibc floor of the Linux runtime", () => {
  it.each(["x64", "arm64"])("lets node-pty's %s prebuild load on glibc 2.27", (arch) => {
    const original = NodeFS.readFileSync(
      NodePath.join(nodePty, "prebuilds", `linux-${arch}`, "pty.node"),
    );
    const lowered = lowerLinuxGlibcFloor(original);

    expect(original.includes("fcntl64\0")).toBe(true);
    expect(Buffer.from(lowered).includes("fcntl64\0")).toBe(false);
    expect(lowered.length).toBe(original.length);
    // Nothing newer is left to lower.
    expect(Buffer.compare(lowerLinuxGlibcFloor(lowered), lowered)).toBe(0);
  });

  it("refuses a file that is not a Linux executable", () => {
    expect(() => lowerLinuxGlibcFloor(new Uint8Array(128))).toThrow(/ELF64/);
  });
});
