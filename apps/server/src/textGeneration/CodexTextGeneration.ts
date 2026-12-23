import { collectStreamAsString } from "@ntpo/provider-core/server/snapshotProbe";
import * as CodexRoutes from "../provider/CodexRouteService.ts";
import { ProviderDriverKind } from "@ntpo/contracts";
import {
  memoryRunnerCapabilities,
  withMemoryExecution,
  type MemoryGenerationRunnerContext,
} from "@ntpo/provider-core/server/memoryGenerationRunner";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import {
  type CodexSettings,
  DEFAULT_TEXT_GENERATION_REASONING_EFFORT,
  type ServerProviderModel,
  TextGenerationError,
} from "@ntpo/contracts";
import { resolveSpawnCommand } from "@ntpo/shared/shell";

import { resolveAttachmentPath } from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import { expandHomePath } from "@ntpo/provider-core/server/pathExpansion";
import {
  codexExecLaunchArgs,
  codexMcpListLaunchArgs,
  resolveCodexLaunchArgs,
} from "../provider/codexLaunchArgs.ts";
import { codexAppServerEnvironment } from "../provider/CodexProvider.ts";
import * as TextGenerationOperations from "@ntpo/provider-core/server/textGenerationOperations";
import {
  normalizeCliError,
  toStrictJsonSchemaObject,
} from "@ntpo/provider-core/server/textGenerationUtils";
import { getModelSelectionStringOptionValue } from "@ntpo/shared/model";
import { resolveTextGenerationModelSelection } from "@ntpo/shared/serverSettings";
import { getCodexServiceTierOptionValue } from "../codexModelOptions.ts";
import * as HostProcess from "@ntpo/shared/HostProcess";
import { MemoryGenerationRunnerError } from "@ntpo/provider-core/server/memoryGenerationRunner";

const isTextGenerationError = Schema.is(TextGenerationError);

const CODEX_TIMEOUT_MS = 180_000;
const CODEX_DRIVER = ProviderDriverKind.make("codex");
/**
 * Channel reception answers from its prompt alone: no user config (and so no configured MCP
 * servers), no exec rules, and no shell, apps, plugins, browser, computer, image, or hook tools.
 */
const CODEX_CHANNEL_RECEPTION_ARGS = [
  "--ignore-user-config",
  "--ignore-rules",
  "--disable",
  "shell_tool",
  "--disable",
  "unified_exec",
  "--disable",
  "apps",
  "--disable",
  "plugins",
  "--disable",
  "browser_use",
  "--disable",
  "computer_use",
  "--disable",
  "view_image",
  "--disable",
  "hooks",
] as const;
const CODEX_MCP_LIST_TIMEOUT_MS = 10_000;
// Plugins/apps add MCP servers; use trailing config overrides because --disable loses to user -c flags.
// Codex also reads the legacy connectors key for apps.
const CODEX_NO_PLUGIN_ARGS = [
  "--config",
  "features.connectors=false",
  "--config",
  "features.plugins=false",
  "--config",
  "features.apps=false",
] as const;
const CodexMcpServers = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ name: Schema.String, enabled: Schema.Boolean })),
);
const decodeCodexMcpServers = Schema.decodeEffect(CodexMcpServers);

// mcp_servers={} merges instead of replacing; disable named entries and quote dotted names.
const codexMcpServersOff = (names: ReadonlyArray<string>): string | null =>
  names.length === 0
    ? null
    : `mcp_servers={${names.map((name) => `${JSON.stringify(name)}={enabled=false}`).join(",")}}`;
// Codex splits -c keys at the first "=" and on every dot, so only those names take a dotted flag.
const codexMcpServerOffFlags = (names: ReadonlyArray<string>) =>
  names
    .filter((name) => !name.includes(".") && !name.includes("="))
    .flatMap((name) => ["--config", `mcp_servers.${name}.enabled=false`]);
const encodeJsonString = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
export const makeCodexTextGeneration = Effect.fn("makeCodexTextGeneration")(function* (
  codexConfig: CodexSettings,
  environment?: NodeJS.ProcessEnv,
  getModels: Effect.Effect<ReadonlyArray<ServerProviderModel>> = Effect.succeed([]),
  resolveRuntime?: Effect.Effect<
    import("../provider/CodexManagedRuntime.ts").CodexEffectiveRuntime,
    import("@ntpo/contracts").ProviderSetupError,
    Scope.Scope
  >,
  memoryRunnerContext?: MemoryGenerationRunnerContext,
  currentEnvironment?: Effect.Effect<NodeJS.ProcessEnv>,
) {
  const routeState = yield* Effect.serviceOption(CodexRoutes.CodexRouteState);
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const commandSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const serverConfig = yield* Effect.service(ServerConfig.ServerConfig);
  const resolvedEnvironment = environment ?? process.env;
  const homeDirectory = yield* HostProcess.HomeDirectory;
  const configuredCodexHome = (config: CodexSettings) =>
    config.homePath ? expandHomePath(config.homePath, homeDirectory) : undefined;
  const defaultCodexHome = (environment: NodeJS.ProcessEnv) =>
    environment.CODEX_HOME || path.join(homeDirectory, ".codex");

  const findReceptionAuth = Effect.fn("CodexTextGeneration.findReceptionAuth")(function* (
    config: CodexSettings,
    userHome: string,
  ) {
    const auth = path.join(userHome, "auth.json");
    return (yield* fileSystem.exists(auth)) ? auth : undefined;
  });
  const linkReceptionAuth = (source: string, target: string) =>
    fileSystem.symlink(source, target).pipe(Effect.isSuccess);
  const requireMemorySettings = Effect.fn("CodexTextGeneration.requireMemorySettings")(function* (
    operation: TextGenerationOperations.Operation,
    config: CodexSettings,
  ) {
    if (!config.enabled)
      return yield* new TextGenerationError({
        operation,
        detail: "Codex is disabled in NTPO settings.",
      });
  });
  const memoryHomeFailure = (operation: TextGenerationOperations.Operation) =>
    new TextGenerationError({
      operation,
      detail: "Codex memory generation could not isolate its authentication home.",
      cause: new MemoryGenerationRunnerError({ code: "unavailable" }),
    });
  const canIsolateMemoryHome = Effect.gen(function* () {
    yield* requireMemorySettings("generateMemorySummary", codexConfig);
    const env = yield* currentEnvironment ?? Effect.succeed(resolvedEnvironment);
    const auth = yield* findReceptionAuth(
      codexConfig,
      configuredCodexHome(codexConfig) ?? defaultCodexHome(env),
    );
    if (auth === undefined) return true;
    const directory = yield* fileSystem.makeTempDirectoryScoped({
      prefix: "ntpo-codex-memory-home-",
    });
    return yield* linkReceptionAuth(auth, path.join(directory, "auth.json"));
  }).pipe(
    Effect.scoped,
    Effect.orElseSucceed(() => false),
  );

  const readStreamAsString = Effect.fn("CodexTextGeneration.readOutput")(
    <E>(operation: string, stream: Stream.Stream<Uint8Array, E>) =>
      collectStreamAsString(stream, { maxBytes: 8 * 1024 * 1024 }).pipe(
        Effect.mapError((cause) =>
          normalizeCliError("codex", operation, cause, "Failed to collect process output"),
        ),
      ),
  );

  const removeTempFileDir = (filePath: string): Effect.Effect<void, never> =>
    fileSystem.remove(path.dirname(filePath), { recursive: true }).pipe(Effect.ignore);

  /**
   * Holds the instance's route lease in the caller's scope, as conversations do, so a route or
   * Home authentication change waits for this Codex process to exit. A change admitted before the
   * lease means this instance's captured settings are stale; the rebuilt instance must run it.
   */
  const fenceRoute = Effect.fn("CodexTextGeneration.fenceRoute")(function* (operation: string) {
    const instanceId = memoryRunnerContext?.providerInstanceId;
    if (instanceId === undefined || Option.isNone(routeState)) return;
    yield* routeState.value
      .reserveUse(instanceId)
      .pipe(
        Effect.mapError(
          (cause) => new TextGenerationError({ operation, detail: cause.message, cause }),
        ),
      );
  });

  /**
   * Reception's own home keeps the user's global AGENTS.md out. Home routes get only a catalog
   * pointer, plus a link to auth.json unless they use None. Codex refreshes auth.json in place;
   * a replaced link is copied back so no rotated token is lost. Without a link, reception falls
   * back to the user's home and memory generation fails before spawning.
   */
  const makeReceptionCodexHome = Effect.fn("makeReceptionCodexHome")(function* (
    operation: TextGenerationOperations.Operation,
    userHome: string,
    route: { readonly settings: CodexSettings; readonly environment: NodeJS.ProcessEnv },
  ) {
    const receptionHome = yield* fileSystem
      .makeTempDirectoryScoped({ prefix: "ntpo-codex-reception-home-" })
      .pipe(
        Effect.mapError((cause) =>
          normalizeCliError("codex", operation, cause, "Failed to create reception Codex home"),
        ),
      );
    const userAuth = yield* findReceptionAuth(route.settings, userHome).pipe(
      Effect.catch(() =>
        TextGenerationOperations.isMemoryOperation(operation)
          ? Effect.fail(memoryHomeFailure(operation))
          : Effect.void,
      ),
    );
    if (userAuth === undefined) return receptionHome;
    const receptionAuth = path.join(receptionHome, "auth.json");
    const linked = yield* linkReceptionAuth(userAuth, receptionAuth);
    if (!linked) {
      if (TextGenerationOperations.isMemoryOperation(operation))
        return yield* memoryHomeFailure(operation);
      return userHome;
    }
    yield* Effect.addFinalizer(() =>
      fileSystem.readLink(receptionAuth).pipe(
        Effect.matchEffect({
          onSuccess: () => Effect.void,
          onFailure: () =>
            fileSystem
              .readFile(receptionAuth)
              .pipe(Effect.flatMap((auth) => fileSystem.writeFile(userAuth, auth))),
        }),
        Effect.ignore,
      ),
    );
    return receptionHome;
  });

  // Deliberately unscoped: text generation runs from background fibers whose
  // ambient scope may already be closed (a closed scope reaps the temp
  // directory the moment it is created).
  const writeTempFile = (
    operation: string,
    prefix: string,
    content: string,
  ): Effect.Effect<string, TextGenerationError> =>
    fileSystem
      .makeTempFile({
        prefix: `ntpo-${prefix}-${process.pid}-`,
      })
      .pipe(
        Effect.tap((filePath) =>
          fileSystem
            .writeFileString(filePath, content)
            .pipe(Effect.onError(() => removeTempFileDir(filePath))),
        ),
        Effect.mapError(
          (cause) =>
            new TextGenerationError({
              operation,
              detail: `Failed to write temp file`,
              cause,
            }),
        ),
      );

  const encodeJsonForOperation = (
    operation: TextGenerationOperations.Operation,
    value: unknown,
  ): Effect.Effect<string, TextGenerationError> =>
    encodeJsonString(value).pipe(
      Effect.mapError(
        (cause) =>
          new TextGenerationError({
            operation,
            detail: "Failed to encode structured output schema.",
            cause,
          }),
      ),
    );

  const materializeImageAttachments = Effect.fn("materializeImageAttachments")(function* (
    attachments: TextGenerationOperations.Request<Schema.Top>["attachments"],
  ) {
    if (!attachments || attachments.length === 0) {
      return [];
    }

    const imagePaths: string[] = [];
    for (const attachment of attachments) {
      if (attachment.type !== "image") {
        continue;
      }

      const resolvedPath = resolveAttachmentPath({
        attachmentsDir: serverConfig.attachmentsDir,
        attachment,
      });
      if (!resolvedPath || !path.isAbsolute(resolvedPath)) {
        continue;
      }
      const fileInfo = yield* fileSystem.stat(resolvedPath).pipe(Effect.orElseSucceed(() => null));
      if (!fileInfo || fileInfo.type !== "File") {
        continue;
      }
      imagePaths.push(resolvedPath);
    }
    return imagePaths;
  });

  const listEnabledMcpServers = Effect.fn("listEnabledMcpServers")(
    function* (input: {
      readonly binary: string;
      readonly cwd: string;
      readonly env: NodeJS.ProcessEnv;
      readonly launchArgs: ReadonlyArray<string>;
    }) {
      const spawnCommand = yield* resolveSpawnCommand(
        input.binary,
        [...input.launchArgs, ...CODEX_NO_PLUGIN_ARGS, "mcp", "list", "--json"],
        { env: input.env },
      );
      const child = yield* commandSpawner.spawn(
        ChildProcess.make(spawnCommand.command, spawnCommand.args, {
          env: input.env,
          cwd: input.cwd,
          shell: spawnCommand.shell,
          forceKillAfter: "1 second",
        }),
      );
      const [stdout, , exitCode] = yield* Effect.all(
        [
          readStreamAsString("mcp-list", child.stdout),
          child.stderr.pipe(Stream.runDrain),
          child.exitCode,
        ],
        { concurrency: "unbounded" },
      );
      if (exitCode !== 0) {
        yield* Effect.logWarning("codex mcp list failed; text generation keeps its MCP servers", {
          reason: "exit",
          exitCode,
        });
        return [];
      }
      const servers = yield* decodeCodexMcpServers(stdout).pipe(
        Effect.tapError(() =>
          Effect.logWarning("codex mcp list failed; text generation keeps its MCP servers", {
            reason: "decode",
          }),
        ),
      );
      return servers.filter((server) => server.enabled).map((server) => server.name);
    },
    Effect.scoped,
    Effect.timeoutOption(CODEX_MCP_LIST_TIMEOUT_MS),
    Effect.flatMap(
      Option.match({
        onNone: () =>
          Effect.logWarning("codex mcp list failed; text generation keeps its MCP servers", {
            reason: "timeout",
          }).pipe(Effect.as<ReadonlyArray<string>>([])),
        onSome: (names) => Effect.succeed(names),
      }),
    ),
    Effect.catch((cause) =>
      isTextGenerationError(cause) ? cause : Effect.succeed<ReadonlyArray<string>>([]),
    ),
  );

  const runCodexJson = Effect.fn("runCodexJson")(function* <S extends Schema.Top>({
    operation,
    cwd,
    prompt,
    outputSchema: outputSchemaJson,
    modelSelection,
    attachments,
    investigate,
  }: TextGenerationOperations.Request<S, string | Effect.Effect<string>>): Effect.fn.Return<
    { readonly result: S["Type"]; readonly effectiveModel: string },
    TextGenerationError,
    S["DecodingServices"]
  > {
    const imagePaths = yield* materializeImageAttachments(attachments);
    const schemaJson = yield* encodeJsonForOperation(
      operation,
      yield* toStrictJsonSchemaObject(operation, outputSchemaJson),
    );
    const schemaPath = yield* writeTempFile(operation, "codex-schema", schemaJson);
    const outputPath = yield* writeTempFile(operation, "codex-output", "").pipe(
      Effect.onError(() => removeTempFileDir(schemaPath)),
    );

    const runCodexCommand = Effect.fn("runCodexJson.runCodexCommand")(function* () {
      yield* fenceRoute(operation);
      const resolved = resolveRuntime
        ? yield* resolveRuntime.pipe(
            Effect.mapError(
              // The setup error stays as the cause so memory can pause a model it cannot run.
              (cause) => new TextGenerationError({ operation, detail: cause.detail, cause }),
            ),
          )
        : undefined;
      const effectiveConfig = resolved?.config ?? codexConfig;
      if (TextGenerationOperations.isMemoryOperation(operation))
        yield* requireMemorySettings(operation, effectiveConfig);
      const effectiveEnvironment =
        resolved?.environment ??
        (currentEnvironment ? yield* currentEnvironment : resolvedEnvironment);
      const { selection: effectiveSelection } = resolveTextGenerationModelSelection(
        modelSelection,
        CODEX_DRIVER,
        yield* getModels,
        effectiveConfig.customModels,
      );
      const { model } = effectiveSelection;
      const isChannelReception =
        operation === "generateChannelReception" ||
        TextGenerationOperations.isMemoryOperation(operation);
      // Reception runs in an empty directory so nothing in a checkout reaches the model.
      const workingDirectory = isChannelReception
        ? yield* fileSystem
            .makeTempDirectoryScoped({ prefix: "ntpo-codex-reception-" })
            .pipe(
              Effect.mapError((cause) =>
                normalizeCliError(
                  "codex",
                  operation,
                  cause,
                  "Failed to create reception directory",
                ),
              ),
            )
        : cwd;
      const configuredHome = configuredCodexHome(effectiveConfig);
      const codexHome = isChannelReception
        ? yield* makeReceptionCodexHome(
            operation,
            configuredHome ?? defaultCodexHome(effectiveEnvironment),
            { settings: effectiveConfig, environment: effectiveEnvironment },
          )
        : configuredHome;
      const launchArgs = resolveCodexLaunchArgs(effectiveConfig.launchArgs, effectiveEnvironment);
      const reasoningEffort =
        getModelSelectionStringOptionValue(effectiveSelection, "reasoningEffort") ??
        DEFAULT_TEXT_GENERATION_REASONING_EFFORT;
      const serviceTier = resolved ? undefined : getCodexServiceTierOptionValue(effectiveSelection);
      const binary = effectiveConfig.binaryPath || "codex";
      const env = {
        ...codexAppServerEnvironment(effectiveEnvironment),
        ...(codexHome ? { CODEX_HOME: codexHome } : {}),
      };
      const execEnvironment = env;
      const execLaunchArgs = isChannelReception
        ? [...CODEX_CHANNEL_RECEPTION_ARGS]
        : codexExecLaunchArgs(launchArgs);
      const enabledMcpServers = yield* listEnabledMcpServers({
        binary,
        cwd: workingDirectory,
        env: execEnvironment,
        launchArgs: codexMcpListLaunchArgs(execLaunchArgs),
      });
      const mcpServersOff = codexMcpServersOff(enabledMcpServers);
      // A launch-arg mcp_servers={...} table replaces ours and can re-enable dotted names.
      const launchArgsSetMcpTable = execLaunchArgs.some((arg) => /\bmcp_servers\s*=/.test(arg));
      const spawnCommand = yield* resolveSpawnCommand(
        binary,
        [
          "exec",
          // Before launch args: a later table would replace servers their -c flags define.
          ...(mcpServersOff ? ["--config", mcpServersOff] : []),
          ...execLaunchArgs,
          // A user's MCP server could act on the text-generation prompt.
          ...CODEX_NO_PLUGIN_ARGS,
          ...(mcpServersOff && launchArgsSetMcpTable ? ["--config", mcpServersOff] : []),
          // After launch args, so a launch arg's enabled=true cannot turn a server back on.
          ...codexMcpServerOffFlags(enabledMcpServers),
          "--ephemeral",
          "--skip-git-repo-check",
          "-s",
          "read-only",
          "--model",
          model,
          "--config",
          `model_reasoning_effort="${reasoningEffort}"`,
          ...(serviceTier ? ["--config", `service_tier="${serviceTier}"`] : []),
          "--config",
          "features.codex_hooks=false",
          "--config",
          "features.hooks=false",
          "--output-schema",
          schemaPath,
          "--output-last-message",
          outputPath,
          ...imagePaths.flatMap((imagePath) => ["--image", imagePath]),
          "-",
        ],
        { env: effectiveEnvironment },
      );
      const command = ChildProcess.make(spawnCommand.command, spawnCommand.args, {
        env: execEnvironment,
        cwd: workingDirectory,
        shell: spawnCommand.shell,
        stdin: {
          stream: Stream.encodeText(
            typeof prompt === "string" ? Stream.make(prompt) : Stream.fromEffect(prompt),
          ),
        },
        forceKillAfter: "1 second",
      });

      const child = yield* commandSpawner
        .spawn(command)
        .pipe(
          Effect.mapError((cause) =>
            normalizeCliError("codex", operation, cause, "Failed to spawn Codex CLI process"),
          ),
        );

      const [stdout, stderr, exitCode] = yield* Effect.all(
        [
          readStreamAsString(operation, child.stdout),
          readStreamAsString(operation, child.stderr),
          child.exitCode.pipe(
            Effect.mapError((cause) =>
              normalizeCliError("codex", operation, cause, "Failed to read Codex CLI exit code"),
            ),
          ),
        ],
        { concurrency: "unbounded" },
      );

      if (exitCode !== 0) {
        const stderrDetail = stderr.trim();
        const stdoutDetail = stdout.trim();
        const detail = stderrDetail.length > 0 ? stderrDetail : stdoutDetail;
        return yield* new TextGenerationError({
          operation,
          detail:
            detail.length > 0
              ? `Codex CLI command failed: ${detail}`
              : `Codex CLI command failed with code ${exitCode}.`,
        });
      }
      return model;
    });

    const cleanup = Effect.all([removeTempFileDir(schemaPath), removeTempFileDir(outputPath)], {
      concurrency: "unbounded",
    }).pipe(Effect.asVoid);

    return yield* Effect.gen(function* () {
      const effectiveModel = yield* runCodexCommand().pipe(
        Effect.scoped,
        Effect.timeoutOption(investigate?.timeoutMs ?? CODEX_TIMEOUT_MS),
        Effect.flatMap(
          Option.match({
            onNone: () =>
              Effect.fail(
                new TextGenerationError({ operation, detail: "Codex CLI request timed out." }),
              ),
            onSome: Effect.succeed,
          }),
        ),
      );

      const decodeOutput = (json: string) =>
        Schema.decodeEffect(Schema.fromJsonString(outputSchemaJson))(
          json,
          TextGenerationOperations.outputDecodeOptions(operation),
        );

      const result = yield* fileSystem.readFileString(outputPath).pipe(
        Effect.mapError(
          (cause) =>
            new TextGenerationError({
              operation,
              detail: "Failed to read Codex output file.",
              cause,
            }),
        ),
        Effect.flatMap(decodeOutput),
        Effect.catchTags({
          SchemaError: (cause) =>
            Effect.fail(
              new TextGenerationError({
                operation,
                detail: "Codex returned invalid structured output.",
                cause,
              }),
            ),
        }),
      );
      return { result, effectiveModel };
    }).pipe(Effect.ensuring(cleanup));
  });

  const run: TextGenerationOperations.Runner<string | Effect.Effect<string>> = (request) =>
    runCodexJson(request).pipe(Effect.map((selected) => selected.result));
  return TextGenerationOperations.fromRunner("CodexTextGeneration", run, {
    memory: {
      capabilities: memoryRunnerCapabilities("codex", memoryRunnerContext, {
        available: canIsolateMemoryHome,
      }),
      run: withMemoryExecution(memoryRunnerContext, CODEX_DRIVER, runCodexJson),
    },
    channelReception: run,
  });
});
