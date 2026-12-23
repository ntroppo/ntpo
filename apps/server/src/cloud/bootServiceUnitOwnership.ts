import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as Path from "effect/Path";

import { BootServiceCommandError } from "./bootServiceErrors.ts";
import { bootServiceBaseDirOf } from "./systemdValues.ts";

export function makeBootServiceUnitOwnership(
  fs: FileSystem.FileSystem,
  path: Path.Path,
  baseDir: string,
) {
  const servesThisHome = (servedBaseDir: string | undefined) =>
    servedBaseDir !== undefined && path.resolve(servedBaseDir) === path.resolve(baseDir);

  const readUnit = Effect.fn("cloud.boot_service.read_unit")(function* (unitPath: string) {
    const contents = yield* fs.readFileString(unitPath).pipe(Effect.option);
    return classifyUnit(Option.getOrUndefined(contents));
  });

  const classifyUnit = (contents: string | undefined) => {
    if (contents === undefined) return { _tag: "Absent" as const };
    const servedBaseDir = bootServiceBaseDirOf(contents);
    return servesThisHome(servedBaseDir)
      ? { _tag: "Owned" as const, contents }
      : { _tag: "Foreign" as const, baseDir: servedBaseDir };
  };

  const checkUnitOwner = (unit: ReturnType<typeof classifyUnit>) =>
    unit._tag === "Foreign"
      ? Effect.fail(
          new BootServiceCommandError({
            step: `the service for this user belongs to ${unit.baseDir ?? "another NTPO home"}`,
          }),
        )
      : Effect.succeed(unit._tag === "Owned");

  const checkInstallDestination = Effect.fn("cloud.boot_service.check_install_destination")(
    function* (destination: string) {
      const contents = yield* fs.readFileString(destination).pipe(
        Effect.asSome,
        Effect.catchIf(
          (cause) => cause.reason._tag === "NotFound",
          (cause) =>
            fs.readLink(destination).pipe(
              Effect.matchEffect({
                onSuccess: () => Effect.fail(cause),
                onFailure: (linkError) =>
                  linkError.reason._tag === "NotFound"
                    ? Effect.succeedNone
                    : Effect.fail(linkError),
              }),
            ),
        ),
        Effect.mapError(
          (cause) =>
            new BootServiceCommandError({ step: `reading the unit at ${destination}`, cause }),
        ),
      );
      return yield* checkUnitOwner(classifyUnit(Option.getOrUndefined(contents)));
    },
  );

  return { servesThisHome, readUnit, checkInstallDestination, checkUnitOwner };
}
