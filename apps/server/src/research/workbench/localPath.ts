// @effect-diagnostics nodeBuiltinImport:off - Both the import worker and Electron folder watcher validate native filesystem entries.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

// Only use this key for comparisons. The file picker spelling is retained for display and I/O.
export const nameKey = (name: string) => name.normalize("NFC").toLowerCase();

export function checkedPath(path: string) {
  const absolute = NodePath.resolve(path);
  const stat = NodeFS.lstatSync(absolute);
  if (stat.isSymbolicLink()) throw Error("INVALID_PATH");
  const native = NodeFS.realpathSync.native(absolute);
  if (native === absolute) return stat;
  // APFS can decompose Hangul and Windows can return the on-disk casing. A string
  // comparison alone would also admit a symlink with a case-equivalent target.
  if (nameKey(native) !== nameKey(absolute)) throw Error("INVALID_PATH");
  const target = NodeFS.statSync(native);
  if (target.dev !== stat.dev || target.ino !== stat.ino) throw Error("INVALID_PATH");
  let dir = NodePath.dirname(absolute);
  while (dir !== NodePath.dirname(dir)) {
    if (NodeFS.lstatSync(dir).isSymbolicLink()) throw Error("INVALID_PATH");
    dir = NodePath.dirname(dir);
  }
  return stat;
}
