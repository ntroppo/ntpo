import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

import { ThreadEnvMode, WorktreeSubmodules } from "./environment.ts";
import { ProjectScriptIcon } from "./project.ts";
import type { ProjectScopedServerSettingKey, ServerSettings } from "./settings.ts";

export const NTPO_PROJECT_FILE_NAME = "ntpo.json";

const NTPO_PROJECT_FILE_PATH_MAX_LENGTH = 512;
const NTPO_PROJECT_FILE_MAX_SCRIPTS = 50;

// Encoded-side annotations survive into JSON Schema; decoding still trims and rejects empty strings.
const trimmedNonEmpty = (annotations: { readonly description: string }, maxLength?: number) => {
  const annotated = Schema.String.annotate(annotations);
  const encoded =
    maxLength === undefined
      ? annotated.check(Schema.isNonEmpty())
      : annotated.check(Schema.isNonEmpty(), Schema.isMaxLength(maxLength));
  return encoded.pipe(Schema.decodeTo(encoded, SchemaTransformation.trim()));
};

export const NtpoProjectFileScript = Schema.Struct({
  name: trimmedNonEmpty({
    description: "Display name for the script, shown in the NTPO scripts menu.",
  }),
  command: trimmedNonEmpty({
    description: "Shell command executed in an NTPO terminal at the project root.",
  }),
  icon: Schema.optionalKey(
    ProjectScriptIcon.annotate({
      description: 'Icon shown next to the script in the scripts menu. Defaults to "play".',
    }),
  ),
  runOnWorktreeCreate: Schema.optionalKey(
    Schema.Boolean.annotate({
      description:
        "When true, the script runs automatically after a worktree is created for a new thread.",
    }),
  ),
  runOnSettle: Schema.optionalKey(
    Schema.Boolean.annotate({
      description:
        "When true, the script runs in the thread's worktree each time the thread settles, for example to delete build output. Threads without their own worktree skip it.",
    }),
  ),
  stopOnSettle: Schema.optionalKey(
    Schema.Boolean.annotate({
      description:
        "When true, NTPO stops this action's terminal and child processes when its thread settles.",
    }),
  ),
  runAsCheck: Schema.optionalKey(
    Schema.Boolean.annotate({
      description:
        "When true, the script runs in the thread's worktree each time a run completes, and NTPO stores its exit code beside the tests the agent reported. Threads in the shared checkout skip it unless checkInSharedCheckout is also true.",
    }),
  ),
  checkInSharedCheckout: Schema.optionalKey(
    Schema.Boolean.annotate({
      description:
        "Only for runAsCheck scripts. When true, the check also runs for threads in the project's shared checkout.",
    }),
  ),
  async: Schema.optionalKey(
    Schema.Boolean.annotate({
      description:
        "Only for runOnWorktreeCreate scripts. When true (the default), the agent starts while the script is still running. Set false to hold the agent until the script exits.",
    }),
  ),
  previewUrl: Schema.optionalKey(
    trimmedNonEmpty({
      description:
        "URL opened in the in-app browser preview when this script runs. Only honored on the desktop build.",
    }),
  ),
  autoOpenPreview: Schema.optionalKey(
    Schema.Boolean.annotate({
      description:
        "When true, automatically open the preview panel at `previewUrl` the moment the script starts.",
    }),
  ),
}).annotate({
  description: "A project script that team members can import into NTPO.",
});
export type NtpoProjectFileScript = typeof NtpoProjectFileScript.Type;

export const NtpoProjectFile = Schema.Struct({
  $schema: Schema.optionalKey(
    Schema.String.annotate({
      description: "URL of a JSON Schema for this file, for editors that validate it.",
    }),
  ),
  iconPath: Schema.optionalKey(
    trimmedNonEmpty(
      {
        description:
          'Workspace-relative path to the project icon (e.g. "assets/logo.svg"). Checked before NTPO\'s built-in icon locations.',
      },
      NTPO_PROJECT_FILE_PATH_MAX_LENGTH,
    ),
  ),
  defaultThreadEnvMode: Schema.optionalKey(
    ThreadEnvMode.annotate({
      description:
        'Where new threads start for this repository: "worktree" for a fresh git worktree, "local" for the current checkout. A per-project setting in NTPO overrides this; when neither is set, the global default applies.',
    }),
  ),
  worktreeSubmodules: Schema.optionalKey(
    WorktreeSubmodules.annotate({
      description:
        'How new worktrees populate git submodules: "recursive" (the default) initializes nested submodules too, "top-level" initializes only those declared by this repository, and "none" leaves every submodule empty for a setup script to handle. A project or environment setting in NTPO overrides this.',
    }),
  ),
  worktreeSparseExclude: Schema.optionalKey(
    Schema.Array(
      trimmedNonEmpty(
        { description: "A repository-relative directory." },
        NTPO_PROJECT_FILE_PATH_MAX_LENGTH,
      ),
    )
      .annotate({
        description:
          'Repository-relative directories that new worktrees leave out through sparse checkout, such as vendored reference code (e.g. [".repos/"]). Run "git sparse-checkout disable" in a worktree to bring them back.',
      })
      .check(Schema.isMaxLength(32)),
  ),
  scripts: Schema.optionalKey(
    Schema.Array(NtpoProjectFileScript)
      .annotate({
        description: "Project scripts shared with everyone who opens this repository in NTPO.",
      })
      .check(Schema.isMaxLength(NTPO_PROJECT_FILE_MAX_SCRIPTS)),
  ),
}).annotate({
  title: "NTPO project file",
  description:
    "Checked-in project configuration for NTPO (ntpo.json at the repository root). See NTPO documentation for project settings.",
});
export type NtpoProjectFile = typeof NtpoProjectFile.Type;

/** Keys must be nullable in ServerSettings so both environment and project overrides can inherit t3.json. */
export const PROJECT_FILE_BACKED_SETTINGS = {
  defaultThreadEnvMode: { field: "defaultThreadEnvMode", builtIn: "local" },
  worktreeSubmodules: { field: "worktreeSubmodules", builtIn: "recursive" },
} as const satisfies {
  // providerInstances overrides individual fields, so it cannot use whole-setting file inheritance.
  readonly [K in ProjectScopedServerSettingKey & keyof ServerSettings]?: {
    readonly field: {
      readonly [F in keyof NtpoProjectFile]: NtpoProjectFile[F] extends
        | Exclude<ServerSettings[K], null>
        | undefined
        ? F
        : never;
    }[keyof NtpoProjectFile];
    readonly builtIn: Exclude<ServerSettings[K], null>;
  };
};
export type ProjectFileBackedSettingKey = keyof typeof PROJECT_FILE_BACKED_SETTINGS;

export type ResolvedServerSettings = Omit<ServerSettings, ProjectFileBackedSettingKey> & {
  readonly [K in ProjectFileBackedSettingKey]: Exclude<ServerSettings[K], null>;
};
