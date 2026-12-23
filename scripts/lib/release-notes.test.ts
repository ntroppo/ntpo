import { expect, it } from "vite-plus/test";
import { renderReleaseNotes, RELEASE_SIGNING_NOTICE } from "./release-notes.ts";

it("renders the version, UTC date, platform file table, and exact signing notice without source history", () => {
  const notes = renderReleaseNotes("0.1.1", "2026-10-12", [
    "NTPO-0.1.0-arm64.dmg",
    "NTPO-0.1.0-mac.zip",
    "NTPO-0.1.1-arm64.zip",
    "NTPO-0.1.1-arm64.zip.blockmap",
    "NTPO-Setup-arm64.exe",
    "NTPO-arm64.AppImage",
    "NTPO-arm64.deb",
    "ntpo-0.1.1-darwin-arm64.tar.gz",
    "ntpo-0.1.1-win32-x64.zip",
    "latest.yml",
    "latest-mac.yml",
    "latest-linux-arm64.yml",
    "SHA256SUMS",
    "THIRD_PARTY_NOTICES.md",
  ]);
  expect(notes).toContain("NTPO 0.1.1\n\nUTC date: 2026-10-12");
  expect(notes).toContain("| mac | `NTPO-0.1.0-arm64.dmg` |");
  expect(notes).toContain("| mac | `NTPO-0.1.1-arm64.zip` |");
  expect(notes).toContain("| mac | `NTPO-0.1.1-arm64.zip.blockmap` |");
  expect(notes).toContain("| win | `NTPO-Setup-arm64.exe` |");
  expect(notes).toContain("| win | `latest.yml` |");
  expect(notes).toContain("| linux | `NTPO-arm64.AppImage` |");
  expect(notes).toContain("| cli | `ntpo-0.1.1-darwin-arm64.tar.gz` |");
  expect(notes).toContain("| cli | `ntpo-0.1.1-win32-x64.zip` |");
  expect(notes).toContain("| other | `SHA256SUMS` |");
  expect(notes).toContain(RELEASE_SIGNING_NOTICE);
  expect(notes).not.toMatch(/https?:|commit|pull request|\/pull\//i);
});

it("keeps highlights as plain text above the platform table", () => {
  const notes = renderReleaseNotes(
    "0.1.14",
    "2026-11-26",
    ["NTPO.dmg"],
    ["Handle <offline> & @mentions", "Open [files](link)"],
  );
  expect(notes).toContain(
    "## What's changed\n\n- Handle &lt;offline&gt; &amp; &#64;mentions\n- Open &#91;files&#93;&#40;link&#41;\n\n| Platform | File |",
  );
});

it("identifies unsigned downloads without advertising a signing team", () => {
  const notes = renderReleaseNotes("0.1.3", "2026-12-21", ["ntpo-0.1.3-linux-arm64.tar.gz"]);
  expect(notes).toContain("unsigned");
  expect(notes).toContain("SHA256SUMS");
  expect(notes).not.toMatch(/signed and notarized|Developer ID|team [A-Z0-9]{10}/i);
});
