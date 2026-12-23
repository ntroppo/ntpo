import { describe, expect, it } from "vite-plus/test";

import {
  resolveDesktopAppControlAddress,
  resolveDesktopAppControlAddresses,
} from "./desktopAppControl.ts";

describe("resolveDesktopAppControlAddress", () => {
  it.each([
    ["linux", "/tmp", "/tmp/ntpo-1000", 107],
    ["linux", "/var/tmp/custom", "/var/tmp/custom/ntpo-1000", 107],
    ["linux", `/tmp/${"x".repeat(120)}`, "/tmp/ntpo-1000", 107],
    ["darwin", `/tmp/${"é".repeat(30)}`, "/tmp/ntpo-1000", 103],
    ["darwin", `/tmp/${"x".repeat(56)}`, `/tmp/${"x".repeat(56)}/ntpo-1000`, 103],
  ] as const)("keeps %s sockets short under %s", (platform, tempDir, directory, maxBytes) => {
    const first = resolveDesktopAppControlAddress({
      stateDir: `/home/user/${"long/".repeat(40)}userdata`,
      platform,
      tempDir,
      userId: 1000,
      joinPath: (...segments) => segments.join("/"),
    });
    const second = resolveDesktopAppControlAddress({
      stateDir: "/home/user/.t3/other/userdata",
      platform,
      tempDir,
      userId: 1000,
      joinPath: (...segments) => segments.join("/"),
    });

    expect(new TextEncoder().encode(first.address).byteLength).toBeLessThanOrEqual(maxBytes);
    expect(first.directory).toBe(directory);
    expect(first.address).not.toBe(second.address);
  });

  it("uses a Windows named pipe", () => {
    const result = resolveDesktopAppControlAddress({
      stateDir: "C:\\Users\\user\\.ntpo\\userdata",
      platform: "win32",
      tempDir: "C:\\Temp",
      userId: undefined,
      joinPath: (...segments) => segments.join("\\"),
    });

    expect(result.directory).toBeNull();
    expect(result.address).toMatch(/^\\\\\.\\pipe\\ntpo-app-[a-f0-9]{24}$/);
  });

  it.each(["linux", "darwin", "win32"] as const)("resolves one %s address", (platform) => {
    const addresses = resolveDesktopAppControlAddresses({
      stateDir: "/home/user/.ntpo/userdata",
      platform,
      tempDir: "/tmp",
      userId: 1000,
      joinPath: (...segments) => segments.join("/"),
    });
    expect(addresses).toHaveLength(1);
    const [primary] = addresses;
    if (platform === "win32") {
      expect(primary.directory).toBeNull();
    } else {
      expect(primary.directory).toBe("/tmp/ntpo-1000");
      expect(primary.address.length).toBeLessThan(108);
    }
  });

  it("derives the user directory from the state hash when a uid is unavailable", () => {
    const [primary] = resolveDesktopAppControlAddresses({
      stateDir: "/custom/userdata",
      platform: "linux",
      tempDir: "/tmp",
      userId: undefined,
      joinPath: (...segments) => segments.join("/"),
    });
    expect(primary.directory).toMatch(/^\/tmp\/ntpo-[a-f0-9]{12}$/);
  });
});
