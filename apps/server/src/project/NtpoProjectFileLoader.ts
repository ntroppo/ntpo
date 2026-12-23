import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { NTPO_PROJECT_FILE_NAME, type NtpoProjectFile } from "@ntpo/contracts";
import { NtpoProjectFileFromJson } from "@ntpo/shared/ntpoProjectFile";

const decodeNtpoProjectFileJson = Schema.decodeEffect(NtpoProjectFileFromJson);

export class NtpoProjectFileLoadError extends Schema.TaggedError<NtpoProjectFileLoadError>()(
  "NtpoProjectFileLoadError",
  {
    operation: Schema.Literals(["read", "decode"]),
    workspaceRoot: Schema.String,
    filePath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to ${this.operation} ${NTPO_PROJECT_FILE_NAME} at ${this.filePath}.`;
  }
}

export class NtpoProjectFileLoader extends Context.Service<
  NtpoProjectFileLoader,
  {
    /** Never fails; missing/unreadable/invalid files return none, with warnings for invalid files. */
    readonly load: (workspaceRoot: string) => Effect.Effect<Option.Option<NtpoProjectFile>>;
  }
>()("ntpo/project/NtpoProjectFileLoader") {}

const logNtpoProjectFileLoadError = (error: NtpoProjectFileLoadError) =>
  Effect.logWarning(error).pipe(
    Effect.annotateLogs({
      operation: error.operation,
      workspaceRoot: error.workspaceRoot,
      filePath: error.filePath,
      errorTag: error._tag,
    }),
  );

/** @public */
export const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const load: NtpoProjectFileLoader["Service"]["load"] = Effect.fn("NtpoProjectFileLoader.load")(
    function* (workspaceRoot) {
      const filePath = path.join(workspaceRoot, NTPO_PROJECT_FILE_NAME);
      const raw = yield* fileSystem.readFileString(filePath).pipe(
        Effect.asSome,
        Effect.catchTags({
          PlatformError: (error) =>
            error.reason._tag === "NotFound"
              ? Effect.succeed(Option.none<string>())
              : logNtpoProjectFileLoadError(
                  new NtpoProjectFileLoadError({
                    operation: "read",
                    workspaceRoot,
                    filePath,
                    cause: error,
                  }),
                ).pipe(Effect.as(Option.none<string>())),
        }),
      );
      if (Option.isNone(raw)) return Option.none<NtpoProjectFile>();
      return yield* decodeNtpoProjectFileJson(raw.value).pipe(
        Effect.asSome,
        Effect.catchTags({
          SchemaError: (error) =>
            logNtpoProjectFileLoadError(
              new NtpoProjectFileLoadError({
                operation: "decode",
                workspaceRoot,
                filePath,
                cause: error,
              }),
            ).pipe(Effect.as(Option.none<NtpoProjectFile>())),
        }),
      );
    },
  );

  return NtpoProjectFileLoader.of({ load });
});

export const layer = Layer.effect(NtpoProjectFileLoader, make);
