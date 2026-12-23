import * as AuxiliarySqlite from "./storage/AuxiliarySqlite.ts";

import { CHANNEL_STATE_COPY_MARKER_FILE_NAME } from "@ntpo/contracts";
import * as HostProcess from "@ntpo/shared/HostProcess";
import {
  PREVIEW_DESKTOP_HOME_DIR_NAME,
  STABLE_DESKTOP_HOME_DIR_NAME,
} from "@ntpo/shared/desktopAppServer";
import { NTPO_HOME_DIR_NAME } from "@ntpo/shared/ntpoHome";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

const localNtpoHomes = Effect.fnUntraced(function* () {
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  const env = yield* HostProcess.Environment;
  const ntpoHome = path.join(home, NTPO_HOME_DIR_NAME);
  return [
    ...new Set(
      [
        env.NTPO_HOME?.trim() ?? "",
        ntpoHome,
        path.join(ntpoHome, STABLE_DESKTOP_HOME_DIR_NAME),
        path.join(ntpoHome, PREVIEW_DESKTOP_HOME_DIR_NAME),
      ]
        .filter((value) => value !== "")
        .map((value) => path.resolve(value)),
    ),
  ];
});

const inside = (path: Path.Path, parent: string, child: string) => {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

/**
 * Drops worktree roots that belong to another ntpo home: a root inside another home and not inside
 * this server's own base directory. A preview copy keeps stable's settings, so a worktree folder
 * configured there would otherwise make the preview clean stable's worktrees.
 * A home seeded as a copy keeps only roots inside itself, since any folder its copied settings name
 * may hold stable's worktrees.
 */
export const ownWorktreeRoots = Effect.fnUntraced(function* (input: {
  readonly roots: ReadonlyArray<string>;
  readonly baseDir: string;
}) {
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const real = (value: string) =>
    fs.realPath(value).pipe(Effect.orElseSucceed(() => path.resolve(value)));
  const ownBase = yield* real(input.baseDir);
  // The caller passes realpath'd roots and gets them back as given; a link is judged by its target.
  const roots = yield* Effect.forEach(input.roots, (root) =>
    real(root).pipe(Effect.map((resolved) => ({ root, resolved }))),
  );
  // A marker that cannot be checked counts as present: the narrower roots are the safe side.
  const copied = yield* fs
    .exists(path.join(ownBase, CHANNEL_STATE_COPY_MARKER_FILE_NAME))
    .pipe(Effect.orElseSucceed(() => true));
  const others = copied ? [] : yield* Effect.forEach(yield* localNtpoHomes(), real);
  return roots
    .filter(
      ({ resolved }) =>
        inside(path, ownBase, resolved) ||
        (!copied && !others.some((other) => other !== ownBase && inside(path, other, resolved))),
    )
    .map(({ root }) => root);
});

export interface OtherHomeBindings {
  /** Every worktree path another home's threads record, whatever the thread's state. */
  readonly worktreePaths: ReadonlySet<string>;
  /** Databases that exist but could not be read; cleanup must then keep every worktree. */
  readonly unreadable: ReadonlyArray<string>;
}

/** Why another home keeps the worktree at realPath: it binds it or a folder inside it. */
export const otherHomeReason = (
  path: Path.Path,
  bindings: OtherHomeBindings,
  realPath: string,
): string | null => {
  if (bindings.unreadable.length > 0)
    return "another NTPO app's data on this machine could not be checked";
  for (const bound of bindings.worktreePaths)
    if (inside(path, realPath, bound)) return "another NTPO app on this machine uses this worktree";
  return null;
};

const readWorktreePaths = Effect.fn("otherNtpoHomes.readWorktreePaths")(function* (file: string) {
  const reader = yield* AuxiliarySqlite.AuxiliarySqlite;
  return yield* reader.read({ kind: "worktrees", file }).pipe(
    Effect.map((rows) => rows.worktreePaths),
    Effect.mapError((cause) => cause.message),
  );
});

/** What the other local ntpo homes' databases bind, so cleanup never removes their checkouts. */
export const readOtherHomeBindings = Effect.fn("otherNtpoHomes.readOtherHomeBindings")(
  function* (input: { readonly ownDatabase: string }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const real = (value: string) =>
      fs.realPath(value).pipe(Effect.orElseSucceed(() => path.resolve(value)));
    const own = yield* real(input.ownDatabase);
    const worktreePaths = new Set<string>();
    const unreadable: Array<string> = [];
    const seen = new Set<string>([own]);
    for (const home of yield* localNtpoHomes()) {
      for (const state of ["userdata", "dev"]) {
        const candidate = path.join(home, state, "statev2.sqlite");
        // Only a confirmed absence is skipped; a home that cannot be checked holds every worktree.
        const present = yield* fs.exists(candidate).pipe(Effect.result);
        if (present._tag === "Failure") {
          unreadable.push(candidate);
          continue;
        }
        if (!present.success) continue;
        const file = yield* real(candidate);
        if (seen.has(file)) continue;
        seen.add(file);
        const rows = yield* readWorktreePaths(file).pipe(Effect.result);
        if (rows._tag === "Failure") {
          unreadable.push(file);
          continue;
        }
        for (const worktreePath of rows.success) worktreePaths.add(yield* real(worktreePath));
      }
    }
    return { worktreePaths, unreadable } satisfies OtherHomeBindings;
  },
);
