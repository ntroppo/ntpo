import { describe, expect, it } from "vite-plus/test";

import {
  cliArchiveTarCommand,
  cliReleaseDownloadBaseUrl,
  isPublishableCliReleaseVersion,
  newestCliReleaseVersion,
  parseChecksums,
} from "./cliRelease.ts";

describe("cliRelease", () => {
  it("treats only stable and preview versions as publishable", () => {
    expect(isPublishableCliReleaseVersion("0.1.0")).toBe(true);
    expect(isPublishableCliReleaseVersion("1.2.3-preview.20260911.4")).toBe(true);
    expect(isPublishableCliReleaseVersion("0.1.0-dev.1792420473.g7b523f265")).toBe(false);
    expect(isPublishableCliReleaseVersion("0.1.0-pr.412.3")).toBe(false);
    expect(isPublishableCliReleaseVersion("0.1.0-preview.2026.1")).toBe(false);
  });

  it("resolves download URLs only under an explicitly configured mirror", () => {
    expect(cliReleaseDownloadBaseUrl("1.2.3", undefined)).toBeUndefined();
    expect(cliReleaseDownloadBaseUrl("1.2.3", "  ")).toBeUndefined();
    expect(cliReleaseDownloadBaseUrl("1.2.3", "https://mirror.example/ntpo/")).toBe(
      "https://mirror.example/ntpo/v1.2.3",
    );
  });

  it("parses sha256sum output including binary-mode markers", () => {
    const checksums = parseChecksums(
      [
        `${"a".repeat(64)}  ntpo-1.2.3-linux-x64.tar.gz`,
        `${"B".repeat(64)} *ntpo-1.2.3-win32-x64.zip`,
        "not a checksum line",
        "",
      ].join("\n"),
    );
    expect(checksums.get("ntpo-1.2.3-linux-x64.tar.gz")).toBe("a".repeat(64));
    expect(checksums.get("ntpo-1.2.3-win32-x64.zip")).toBe("b".repeat(64));
    expect(checksums.size).toBe(2);
  });

  it("extracts with the System32 bsdtar on Windows and plain tar elsewhere", () => {
    expect(cliArchiveTarCommand("linux", {})).toBe("tar");
    expect(cliArchiveTarCommand("win32", { SystemRoot: "D:\\Win" })).toBe(
      "D:\\Win\\System32\\tar.exe",
    );
    expect(cliArchiveTarCommand("win32", {})).toBe("C:\\Windows\\System32\\tar.exe");
  });

  it("picks the newest non-draft release on the requested channel", () => {
    const releases = [
      { tag_name: "v1.2.4-preview.20260912.9", draft: true },
      { tag_name: "v1.2.4-preview.20260912.8" },
      { tag_name: "desktop-preview" },
      { tag_name: "v1.2.3" },
    ];
    expect(newestCliReleaseVersion(releases, "preview")).toBe("1.2.4-preview.20260912.8");
    expect(newestCliReleaseVersion(releases, "stable")).toBe("1.2.3");
    expect(newestCliReleaseVersion([{ tag_name: "v1.2.3" }], "preview")).toBeUndefined();
  });
});
