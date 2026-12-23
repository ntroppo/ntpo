import { it, expect } from "vite-plus/test";
import {
  validWatchPattern,
  validMarkerName,
  isIgnoredWatchFile,
  isAllowedWatchFile,
  evaluateWatchStability,
  watchFingerprint,
} from "./watch.ts";
it("allows one literal prefix and one marker basename", () => {
  for (const bad of ["..", "a/b", "a\\b", "a\n", "\0"]) {
    expect(validWatchPattern(bad + "*")).toBe(false);
    expect(validMarkerName(bad)).toBe(false);
  }
  for (const bad of ["a*b*", "a".repeat(49) + "*", "*.md", ""])
    expect(validWatchPattern(bad)).toBe(false);
  for (const good of ["*", "결과-1_*"]) expect(validWatchPattern(good)).toBe(true);
  for (const good of [".done", "DONE"]) expect(validMarkerName(good)).toBe(true);
  for (const bad of [".", "", "a".repeat(65)]) expect(validMarkerName(bad)).toBe(false);
});
it("filters temporary files but recognizes an explicit hidden marker", () => {
  for (const name of [
    ".DS_Store",
    ".x.csv",
    "a.tmp",
    "a.part",
    "a.crdownload",
    "a.lock",
    "a.swp",
    "~$x.csv",
  ])
    expect(isIgnoredWatchFile(name)).toBe(true);
  expect(isIgnoredWatchFile(".done", ".done")).toBe(false);
  for (const name of [
    "a.MD",
    "b.markdown",
    "a.txt",
    "a.csv",
    "manifest.json",
    "ntpo-ui.json",
    "a.png",
    "a.jpg",
    "a.jpeg",
  ])
    expect(isAllowedWatchFile(name)).toBe(true);
  expect(isAllowedWatchFile("x.csv.exe")).toBe(false);
});
const file = { name: "a.md", size: 1, mtimeMs: 200 };
const files = [file, { ...file, name: "x.csv", mtimeMs: 100 }];
const fingerprint = watchFingerprint(files);
const previous = { fingerprint, observedAt: 100 };
it("requires two equal observations over a full interval, independent of order", () => {
  expect(evaluateWatchStability({ files, now: 100 })).toBe("writing");
  expect(evaluateWatchStability({ files, previous, now: 5099 })).toBe("writing");
  expect(evaluateWatchStability({ files: [...files].reverse(), previous, now: 5100 })).toBe(
    "ready",
  );
  for (const change of [{ size: 2 }, { mtimeMs: 201 }, { name: "b.md" }])
    expect(
      evaluateWatchStability({ files: [{ ...file, ...change }, files[1]!], previous, now: 5100 }),
    ).toBe("writing");
});
it("requires a marker at least as recent as every file", () => {
  const base = { files, now: 5100, previous, markerRequired: true };
  expect(evaluateWatchStability(base)).toBe("writing");
  expect(evaluateWatchStability({ ...base, markerMtimeMs: 199 })).toBe("writing");
  expect(evaluateWatchStability({ files, now: 200, markerMtimeMs: 200 })).toBe("ready");
});
it("suppresses empty and dismissed snapshots until files change and settle", () => {
  const base = { now: 5100, previous, dismissedFingerprint: fingerprint };
  expect(evaluateWatchStability({ ...base, files: [] })).toBe("idle");
  expect(evaluateWatchStability({ ...base, files })).toBe("idle");
  const changed = [file];
  expect(evaluateWatchStability({ ...base, files: changed })).toBe("writing");
  expect(
    evaluateWatchStability({
      ...base,
      files: changed,
      previous: { ...previous, fingerprint: watchFingerprint(changed) },
    }),
  ).toBe("ready");
});
