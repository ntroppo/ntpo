import { unquoteGitPatchPath } from "@ntpo/shared/gitPatchPath";
import { countUnifiedDiffLines } from "../../../orchestration-v2/fileChangeLineCounts.ts";
import { bytesOf, clipJsonText } from "./readBudget.ts";

export function textWindow(text: string, offset = 0) {
  const totalBytes = Buffer.byteLength(text);
  const boundary = (bytes: Buffer, position: number) => {
    let index = Math.min(position, bytes.length);
    while (index > 0 && ((bytes[index] ?? 0) & 0xc0) === 0x80) index--;
    return index;
  };
  return {
    totalBytes,
    read(maxBytes: number, jsonBudget: number) {
      const limit = Math.min(maxBytes, jsonBudget);
      // One extra code unit keeps a surrogate pair at the right edge intact.
      const bytes = Buffer.from(text.slice(0, offset + limit + 1));
      const start = boundary(bytes, offset);
      const raw = bytes.toString("utf8", start, boundary(bytes, start + limit));
      const cut = clipJsonText(raw, jsonBudget);
      const size = Buffer.byteLength(cut.text);
      const end = start + size;
      return {
        text: cut.text,
        bytes: size,
        jsonBytes: bytesOf(cut.text) - 2,
        end,
        truncated: end < totalBytes,
      };
    },
  };
}

export interface FileStat {
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
  readonly bytes: number;
}

function* sections(diff: string) {
  const headers = /^diff --git (.+)$/gm;
  let header = headers.exec(diff);
  while (header !== null) {
    const next = headers.exec(diff);
    const patch = diff.slice(header.index, next?.index);
    const names = header[1] ?? "";
    // A name may contain " b/". Equal paths meet at the midpoint, renames have explicit headers.
    const middle = (names.length - 1) / 2;
    const prefix = names.startsWith('"') ? 3 : 2;
    if (names[middle] === " " && names.slice(prefix, middle) === names.slice(middle + 1 + prefix)) {
      const path = unquoteGitPatchPath(names.slice(middle + 1)).slice(2);
      yield { oldPath: path, path, patch };
    } else {
      const moved = /^(?:rename|copy) from (.+)\r?\n(?:rename|copy) to (.+)$/m.exec(patch);
      const split = names.search(/ "?b\//);
      if (moved?.[1] && moved[2]) {
        yield {
          oldPath: unquoteGitPatchPath(moved[1]),
          path: unquoteGitPatchPath(moved[2]),
          patch,
        };
      } else if (split >= 0) {
        const oldPath = unquoteGitPatchPath(names.slice(0, split)).slice(2);
        const path = unquoteGitPatchPath(names.slice(split + 1)).slice(2);
        yield { oldPath, path, patch };
      }
    }
    header = next;
  }
}

export function selectDiff(diff: string, path: string | undefined) {
  if (path === undefined) return diff;
  const matches: string[] = [];
  for (const file of sections(diff)) {
    if (file.path === path || file.oldPath === path) matches.push(file.patch);
  }
  return matches.join("");
}

export function summarizeDiff(diff: string, offset: number, budget: number) {
  const files: FileStat[] = [];
  let position = 0;
  for (const { path, patch } of sections(diff)) {
    const bytes = Buffer.byteLength(patch);
    if (position + bytes > offset) {
      const counts = countUnifiedDiffLines(patch) ?? { additions: 0, deletions: 0 };
      const row = { path, ...counts, bytes };
      budget -= bytesOf(row) + 1;
      if (budget < 0) return { files, truncated: true, nextOffset: position };
      files.push(row);
    }
    position += bytes;
  }
  return { files, truncated: false };
}
