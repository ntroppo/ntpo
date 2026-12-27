import { describe, expect, it } from "vite-plus/test";

import {
  evaluateDiskUsage,
  formatDiskFreeSummary,
  formatDiskWarningPill,
  isDiskSpaceError,
  notableDiskPath,
} from "./remoteDiskGuard";

const GIB = 1024 ** 3;
const disk = (availableGiB: number, totalGiB: number) => ({
  path: "/home/user/.ntpo",
  availableBytes: availableGiB * GIB,
  totalBytes: totalGiB * GIB,
});

describe("isDiskSpaceError", () => {
  it.each([
    "ENOSPC: no space left on device, write",
    "tar: write error: No space left on device",
    "mkdir: Disk quota exceeded",
    "EDQUOT",
    "write failed: filesystem quota exceeded",
    "Storage quota exceeded",
    "launch failed (disk_space)",
    "There is not enough free disk space on the environment server.",
    "Out of disk space",
  ])("recognizes %j", (message) => {
    expect(isDiskSpaceError(message)).toBe(true);
  });

  it.each([
    null,
    undefined,
    "",
    "Permission denied (publickey)",
    "XENOSPCX",
    "API quota exceeded",
    "429: quota exceeded for this model",
    "Connection timed out",
  ])("leaves %j alone", (message) => {
    expect(isDiskSpaceError(message)).toBe(false);
  });
});

describe("evaluateDiskUsage", () => {
  it.each([
    ["a large disk with 100 GiB left at 10%", disk(100, 1000), "ok"],
    ["a small disk with 10 GiB left at 31%", disk(10, 32), "ok"],
    ["under both elevated limits", disk(40, 400), "elevated"],
    ["under 15 GiB but above 5%", disk(10, 100), "elevated"],
    ["under both critical limits", disk(10, 400), "critical"],
    ["no space at all", disk(0, 32), "critical"],
  ] as const)("judges %s", (_, usage, level) => {
    expect(evaluateDiskUsage(usage)?.level).toBe(level);
  });

  it("reports used and free shares of the disk", () => {
    expect(evaluateDiskUsage(disk(25, 100))).toEqual({
      level: "ok",
      availableBytes: 25 * GIB,
      totalBytes: 100 * GIB,
      usedBytes: 75 * GIB,
      usedPercent: 75,
      freePercent: 25,
      path: "/home/user/.ntpo",
    });
  });

  it("never reports more free space than the disk holds", () => {
    expect(evaluateDiskUsage(disk(40, 32))).toMatchObject({ usedBytes: 0, freePercent: 100 });
  });

  it.each([null, undefined, disk(0, 0)])("has no reading for %j", (usage) => {
    expect(evaluateDiskUsage(usage)).toBeNull();
  });
});

it("writes free space in Korean and English", () => {
  expect(formatDiskFreeSummary(disk(12, 400), true)).toBe("남은 12.0 GB / 400 GB");
  expect(formatDiskFreeSummary(disk(12, 400), false)).toBe("12.0 GB free of 400 GB");
});

it("names each warning level in Korean and English", () => {
  expect(formatDiskWarningPill("critical", 2 * GIB, true)).toBe(
    "디스크 거의 가득 참 · 남은 2.00 GB",
  );
  expect(formatDiskWarningPill("critical", 2 * GIB, false)).toBe("Disk almost full · 2.00 GB free");
  expect(formatDiskWarningPill("elevated", 40 * GIB, true)).toBe("디스크 부족 · 남은 40.0 GB");
  expect(formatDiskWarningPill("elevated", 40 * GIB, false)).toBe("Low disk · 40.0 GB free");
});

it.each([
  ["/scratch", "/scratch"],
  ["/rootfs/data", "/rootfs/data"],
  ["D:\\ntpo", "D:\\ntpo"],
  ["/", null],
  ["/root/.ntpo", null],
  ["/home/user/.ntpo", null],
  ["C:\\Users\\user\\.ntpo", null],
  [undefined, null],
])("names the volume at %j as %j", (path, notable) => {
  expect(notableDiskPath(path)).toBe(notable);
});
