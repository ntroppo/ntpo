import { codexExecutionHome, readEffectiveBaseUrl } from "./codexExecutionConfig.ts";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Schedule from "effect/Schedule";
import * as Scope from "effect/Scope";
import { waitForCodexStartupWork } from "./CodexProbeShutdown.ts";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CodexClient from "effect-codex-app-server/client";
import * as CodexSchema from "effect-codex-app-server/schema";
import * as CodexErrors from "effect-codex-app-server/errors";

import type {
  CodexSettings,
  CustomModelSetting,
  ServerProvider,
  ModelCapabilities,
  ProviderOptionDescriptor,
  ServerProviderModel,
  ServerProviderSkill,
} from "@ntpo/contracts";
import { ServerSettingsError } from "@ntpo/contracts";
import { applyPreferredCodexDefaultModel } from "./codexModelDefaults.ts";
import {
  applyConfiguredCodexCyberAccess,
  applyConfiguredCodexServiceTier,
} from "./CodexModelOptionDefaults.ts";
import {
  accountProbeStatus,
  codexEndpoint,
  codexRoutesSpendNativeQuota,
  routesAwayFromOpenAi,
} from "./CodexProviderAccount.ts";
export { codexPlanLabel } from "./CodexProviderAccount.ts";
export { applyPreferredCodexDefaultModel } from "./codexModelDefaults.ts";

import {
  codexModelFamily,
  createModelCapabilities,
  formatCodexModelName,
} from "@ntpo/shared/model";
import { resolveSpawnCommand } from "@ntpo/shared/shell";
import { withLoginShellPathNote } from "@ntpo/shared/cliPath";
import { codexAppServerArgs, resolveCodexLaunchArgs } from "./codexLaunchArgs.ts";
import {
  buildServerProvider,
  classifySpawnFailure,
  COMPACT_SLASH_COMMAND,
  DEFAULT_TIMEOUT_MS,
  providerModelsFromSettings,
  providerProbeEnvironment,
  safeProcessCwd,
  spawnAndCollect,
  spawnFailureMessage,
  type ServerProviderDraft,
  resolveProviderProbeTimeoutMs,
} from "@ntpo/provider-core/server/snapshotProbe";
import { expandHomePath } from "@ntpo/provider-core/server/pathExpansion";
import { makeUnavailableUsageLimits } from "@ntpo/provider-core/server/usageLimits";
import {
  codexRateLimitsFailureMessage,
  codexRateLimitsToLimits,
  type CodexRateLimitSnapshot,
  type CodexResetCreditsSummary,
} from "./codexUsageLimits.ts";
import * as HostProcess from "@ntpo/shared/HostProcess";
import { parseCodexSkillsListResponse } from "./codexSkillsList.ts";
const isCodexAppServerSpawnError = Schema.is(CodexErrors.CodexAppServerSpawnError);

type CodexRateLimitsProbe =
  | {
      readonly snapshot: CodexRateLimitSnapshot;
      readonly rateLimitsByLimitId?:
        | Readonly<Record<string, CodexRateLimitSnapshot>>
        | null
        | undefined;
      readonly resetCredits: CodexResetCreditsSummary | null | undefined;
      readonly accountId?: string | null | undefined;
    }
  | { readonly failure: string };

const CodexCyberAccessConfig = Schema.Struct({
  daybreak: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
  features: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        api_key_cyber_access_programs: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
      }),
    ),
  ),
});
const decodeCodexCyberAccessConfig = Schema.decodeUnknownOption(CodexCyberAccessConfig);

const CODEX_APP_SERVER_PROBE_FORCE_KILL_AFTER = "2 seconds" as const;
const CODEX_CATALOG_REFRESH_TIMEOUT_MS = 3_000;
const CODEX_CONFIG_PROBE_TIMEOUT_MS = 3_000;
const CODEX_CATALOG_REFRESH_POLL = "100 millis" as const;
// Handshake plus account/models/skills requests can exceed the shared 10s probe budget.
const CODEX_AUTH_PROBE_TIMEOUT_MS = 20_000;
const CODEX_DISCOVERY_MARGIN_MS = 250;
// `codex-cli 0.159.0`, `codex-cli 0.160.0-alpha.1` or the npm CLI's bare `0.1.4161006`.
// Keep a prerelease suffix so compatibility stays unknown for it, as it does for `initialize`,
// and a build suffix so an exact pin can tell the builds apart.
const CODEX_CLI_VERSION_PATTERN =
  /(?:^|\s)v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)(?=\s|$)/u;

const CODEX_PRESENTATION = {
  displayName: "Codex",
  showInteractionModeToggle: true,
  reportsContextWindow: true,
} as const;

export interface CodexAppServerProviderSnapshot {
  readonly effectiveBaseUrl?: string;
  readonly account: CodexSchema.V2GetAccountResponse;
  readonly endpoint?: string | undefined;
  readonly nativeUsage?: boolean;
  readonly rateLimits?: CodexRateLimitsProbe;
  readonly version: string | undefined;
  readonly models: ReadonlyArray<ServerProviderModel> | undefined;
  readonly serviceTier?: string | undefined;
  /** Undefined when `config/read` failed, so ntpo cannot know Codex's default program. */
  readonly daybreakEnabled?: boolean | undefined;
  readonly cyberAccessProgramsUnavailable?: boolean | undefined;
  readonly skills: ReadonlyArray<ServerProviderSkill>;
}

const REASONING_EFFORT_LABELS: Readonly<Record<string, string>> = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  max: "Max",
  ultra: "Ultra",
};

const DEFAULT_SERVICE_TIER_ID = "default";

const SERVICE_TIER_DESCRIPTIONS: Readonly<Record<string, string>> = {
  ultrafast: "Even faster, more expensive",
};

const CYBER_ACCESS_PROGRAM_LABELS: Readonly<Record<string, string>> = {
  standard: "Standard",
  daybreakBlue: "Daybreak Blue",
  daybreakRed: "Daybreak Red",
};

function reasoningEffortLabel(reasoningEffort: string): string {
  return REASONING_EFFORT_LABELS[reasoningEffort] ?? reasoningEffort;
}

export function codexDefaultReasoningEffortOverride(model: string): "medium" | undefined {
  return codexModelFamily(model) === "gpt-6-astra" ? "medium" : undefined;
}

export function mapCodexModelCapabilities(
  model: CodexSchema.V2ModelListResponse__Model,
): ModelCapabilities {
  const reasoningOptions = model.supportedReasoningEfforts.map(({ reasoningEffort }) =>
    reasoningEffort ===
    (codexDefaultReasoningEffortOverride(model.model) ?? model.defaultReasoningEffort)
      ? {
          id: reasoningEffort,
          label: reasoningEffortLabel(reasoningEffort),
          isDefault: true,
        }
      : {
          id: reasoningEffort,
          label: reasoningEffortLabel(reasoningEffort),
        },
  );
  const defaultReasoning = reasoningOptions.find((option) => option.isDefault)?.id;
  const serviceTiers =
    model.serviceTiers && model.serviceTiers.length > 0
      ? model.serviceTiers
      : (model.additionalSpeedTiers ?? []).map((id) => ({
          id,
          name: id === "fast" ? "Fast" : id,
          description: "",
        }));
  const catalogDefaultServiceTier = serviceTiers.some(
    (tier) => tier.id === model.defaultServiceTier,
  )
    ? model.defaultServiceTier
    : null;
  const defaultServiceTier = catalogDefaultServiceTier ?? DEFAULT_SERVICE_TIER_ID;
  const optionDescriptors: ProviderOptionDescriptor[] = [];

  if (reasoningOptions.length > 0) {
    optionDescriptors.push({
      id: "reasoningEffort",
      label: "Reasoning",
      type: "select",
      options: reasoningOptions,
      ...(defaultReasoning ? { currentValue: defaultReasoning } : {}),
    });
  }
  if (serviceTiers.length > 0) {
    optionDescriptors.push({
      id: "serviceTier",
      label: "Service Tier",
      type: "select",
      options: [
        {
          id: DEFAULT_SERVICE_TIER_ID,
          label: "Standard",
          ...(defaultServiceTier === DEFAULT_SERVICE_TIER_ID ? { isDefault: true } : {}),
        },
        ...serviceTiers.map((tier) => {
          const description = SERVICE_TIER_DESCRIPTIONS[tier.id] ?? tier.description;
          return {
            id: tier.id,
            label: tier.name,
            ...(description ? { description } : {}),
            ...(defaultServiceTier === tier.id ? { isDefault: true } : {}),
          };
        }),
      ],
      currentValue: defaultServiceTier,
    });
  }
  const cyberAccessPrograms = model.availableAccessPrograms?.cyber ?? [];
  if (cyberAccessPrograms.length > 0) {
    const hasStandard = cyberAccessPrograms.includes("standard");
    const defaultProgram = hasStandard ? "standard" : cyberAccessPrograms[0];
    optionDescriptors.push({
      id: "cyberAccessProgram",
      label: "Cyber Access",
      type: "select",
      // Standard stays selectable as an opt-out; Codex rejects it visibly when the login cannot use it.
      options: (hasStandard ? cyberAccessPrograms : ["standard", ...cyberAccessPrograms]).map(
        (program) => ({
          id: program,
          label: CYBER_ACCESS_PROGRAM_LABELS[program] ?? program,
          ...(program === defaultProgram ? { isDefault: true } : {}),
        }),
      ),
      ...(defaultProgram === undefined ? {} : { currentValue: defaultProgram }),
    });
  }

  return createModelCapabilities({
    optionDescriptors,
  });
}

function parseCodexModelListResponse(
  response: CodexSchema.V2ModelListResponse,
): ReadonlyArray<ServerProviderModel> {
  return response.data.map((model) => ({
    slug: model.model,
    name: formatCodexModelName(model.displayName),
    isCustom: false,
    ...(model.isDefault ? { isDefault: true } : {}),
    capabilities: mapCodexModelCapabilities(model),
  }));
}

/**
 * Codex has no static default capability set, so a bare custom slug borrows
 * the first built-in's descriptors; an entry with its own capabilities keeps
 * them.
 */
function appendCustomCodexModels(
  models: ReadonlyArray<ServerProviderModel>,
  customModels: ReadonlyArray<CustomModelSetting>,
): ReadonlyArray<ServerProviderModel> {
  const fallbackCapabilities = models.find((model) => model.capabilities)?.capabilities ?? null;
  return providerModelsFromSettings(models, customModels, fallbackCapabilities);
}

const requestAllCodexModels = Effect.fn("requestAllCodexModels")(function* (
  client: CodexClient.CodexAppServerClient["Service"],
) {
  const models: ServerProviderModel[] = [];
  let cursor: string | null | undefined = undefined;

  do {
    const response: CodexSchema.V2ModelListResponse = yield* client.request(
      "model/list",
      cursor ? { cursor } : {},
    );
    models.push(...parseCodexModelListResponse(response));
    cursor = response.nextCursor;
  } while (cursor);

  return models;
});

const decodeCodexModelsCacheStamp = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ fetched_at: Schema.String })),
);

const readCodexModelsCacheFetchedAt = Effect.fn("readCodexModelsCacheFetchedAt")(function* (
  codexHome: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fileSystem
    .readFileString(path.join(codexHome, "models_cache.json"))
    .pipe(Effect.option);
  return Option.flatMap(text, decodeCodexModelsCacheStamp).pipe(
    Option.flatMap((stamp) => DateTime.make(stamp.fetched_at)),
    Option.match({ onNone: () => Number.NaN, onSome: DateTime.toEpochMillis }),
  );
});

const withCodexDiscoveryDeadline = Effect.fnUntraced(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  deadlineMs: number,
  timeoutMs = Infinity,
) {
  const remainingMs = Math.min(timeoutMs, deadlineMs - DateTime.toEpochMillis(yield* DateTime.now));
  if (remainingMs <= 0) return undefined;
  return yield* effect.pipe(
    Effect.timeoutOption(Duration.millis(remainingMs)),
    Effect.map(Option.getOrUndefined),
  );
});

/**
 * Every Codex client on the machine shares that file, and the backend tailors
 * the catalog to each client's originator: the plain CLI does not get Sol
 * Ultrafast. App-server refreshes the catalog online at startup, so wait until
 * a write newer than this process's spawn lands, then list again.
 */
const requestCodexChatGptModels = Effect.fn("requestCodexChatGptModels")(function* (input: {
  readonly client: CodexClient.CodexAppServerClient["Service"];
  readonly codexHome: string;
  readonly spawnedAtMs: number;
  readonly deadlineMs: number;
}) {
  const models = yield* withCodexDiscoveryDeadline(
    requestAllCodexModels(input.client),
    input.deadlineMs,
  );
  if (models === undefined) return undefined;
  const refreshed = yield* withCodexDiscoveryDeadline(
    readCodexModelsCacheFetchedAt(input.codexHome).pipe(
      Effect.repeat({
        schedule: Schedule.spaced(CODEX_CATALOG_REFRESH_POLL),
        until: (fetchedAtMs) => fetchedAtMs >= input.spawnedAtMs,
      }),
    ),
    input.deadlineMs,
    CODEX_CATALOG_REFRESH_TIMEOUT_MS,
  );
  if (refreshed === undefined) {
    yield* Effect.logWarning(
      "Codex did not refresh its model catalog in time; using the cached catalog.",
    );
    return models;
  }
  return (
    (yield* withCodexDiscoveryDeadline(requestAllCodexModels(input.client), input.deadlineMs)) ??
    models
  );
});

import { codexAppServerEnvironment, buildCodexInitializeParams } from "./CodexClientIdentity.ts";
export { codexAppServerEnvironment, buildCodexInitializeParams } from "./CodexClientIdentity.ts";

const codexProcessEnvironment = Effect.fn("codexProcessEnvironment")(function* (input: {
  readonly homePath?: string | undefined;
  readonly environment?: NodeJS.ProcessEnv | undefined;
}) {
  // Expand CODEX_HOME explicitly: spawn passes a literal ~ that Codex rejects.
  const resolvedHomePath = input.homePath
    ? expandHomePath(input.homePath, yield* HostProcess.HomeDirectory)
    : undefined;
  return {
    ...codexAppServerEnvironment(input.environment),
    ...(resolvedHomePath ? { CODEX_HOME: resolvedHomePath } : {}),
  };
});

export const withCodexAppServerClient = Effect.fn("withCodexAppServerClient")(function* (input: {
  readonly binaryPath: string;
  readonly homePath?: string | undefined;
  readonly launchArgs?: string | undefined;
  readonly inspectEndpoint?: boolean;
  readonly cwd: string;
  readonly environment?: NodeJS.ProcessEnv | undefined;
  /** False spawns with `environment` alone, so nothing the host adds later reaches the process. */
  readonly extendEnv?: boolean;
}) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const environment = yield* codexProcessEnvironment(input);
  const extendEnv = input.extendEnv ?? true;
  const spawnCommand = yield* resolveSpawnCommand(
    input.binaryPath,
    codexAppServerArgs(input.launchArgs),
    { env: environment, extendEnv },
  );
  const child = yield* spawner
    .spawn(
      ChildProcess.make(spawnCommand.command, spawnCommand.args, {
        cwd: input.cwd,
        env: environment,
        extendEnv,
        forceKillAfter: CODEX_APP_SERVER_PROBE_FORCE_KILL_AFTER,
        shell: spawnCommand.shell,
      }),
    )
    .pipe(
      Effect.mapError(
        (cause) =>
          new CodexErrors.CodexAppServerSpawnError({
            command: `${input.binaryPath} app-server`,
            cause,
          }),
      ),
    );
  const clientContext = yield* Layer.build(CodexClient.layerChildProcess(child));
  const client = yield* Effect.service(CodexClient.CodexAppServerClient).pipe(
    Effect.provide(clientContext),
  );
  const initialize = yield* client.request("initialize", buildCodexInitializeParams());
  yield* client.notify("initialized", undefined);
  let effectiveBaseUrl: string | undefined;
  if (input.inspectEndpoint === true) {
    const read = yield* client
      .request("config/read", { cwd: input.cwd, includeLayers: false })
      .pipe(Effect.result);
    const config = Result.isSuccess(read) ? read.success.config : undefined;
    effectiveBaseUrl = readEffectiveBaseUrl(config, environment);
  }
  return { client, initialize, effectiveBaseUrl, pid: child.pid };
});

const probeCodexAppServerProvider = Effect.fn("probeCodexAppServerProvider")(function* (input: {
  readonly probeTimeoutMs: number;
  readonly binaryPath: string;
  readonly homePath?: string;
  readonly launchArgs?: string;
  readonly inspectEndpoint?: boolean;
  readonly cwd: string;
  readonly environment?: NodeJS.ProcessEnv;
  readonly skipNativeUsage?: boolean;
}) {
  const spawnedAtMs = DateTime.toEpochMillis(yield* DateTime.now);
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const platform = yield* HostProcess.Platform;
  const processScope = yield* Scope.make();
  let pid: number | undefined;
  yield* Effect.addFinalizer(() => {
    const close = Scope.close(processScope, Exit.void);
    if (pid === undefined || (platform !== "darwin" && platform !== "linux")) return close;
    const busy = spawnAndCollect("pgrep", ChildProcess.make("pgrep", ["-g", `${pid}`])).pipe(
      Effect.map(({ stdout }) =>
        stdout.split("\n").some((line) => line.trim() !== "" && Number(line) !== pid),
      ),
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    );
    return waitForCodexStartupWork(busy, close).pipe(Effect.forkDetach, Effect.asVoid);
  });
  const opened = yield* withCodexAppServerClient(input).pipe(Scope.provide(processScope));
  pid = opened.pid;
  const { client, initialize, effectiveBaseUrl } = opened;

  const versionMatch = initialize.userAgent.match(/\/([^\s]+)/);
  const version = versionMatch ? versionMatch[1] : undefined;

  const accountResponse = yield* client.request("account/read", {});
  if (
    !accountResponse.account &&
    accountResponse.requiresOpenaiAuth &&
    !routesAwayFromOpenAi(effectiveBaseUrl)
  ) {
    return {
      ...(effectiveBaseUrl ? { effectiveBaseUrl } : {}),
      account: accountResponse,
      version,
      models: [],
      skills: [],
    } satisfies CodexAppServerProviderSnapshot;
  }

  // Optional discovery must finish before the outer timeout can discard the account result.
  const deadlineMs = spawnedAtMs + input.probeTimeoutMs - CODEX_DISCOVERY_MARGIN_MS;
  const [skillsResponse, models, { config, nativeUsage, rateLimits }] = yield* Effect.all(
    [
      withCodexDiscoveryDeadline(client.request("skills/list", { cwds: [input.cwd] }), deadlineMs),
      accountResponse.account?.type === "chatgpt"
        ? requestCodexChatGptModels({
            client,
            codexHome: initialize.codexHome,
            spawnedAtMs,
            deadlineMs,
          })
        : withCodexDiscoveryDeadline(requestAllCodexModels(client), deadlineMs),
      // The shared catalog must exclude config from the server's launch project.
      withCodexDiscoveryDeadline(
        client.request("config/read", { includeLayers: false }),
        deadlineMs,
        CODEX_CONFIG_PROBE_TIMEOUT_MS,
      ).pipe(
        Effect.catch(() => Effect.logDebug("Codex config read failed.").pipe(Effect.as(undefined))),
        Effect.flatMap((config) => {
          const nativeUsage =
            !input.skipNativeUsage &&
            config !== undefined &&
            codexRoutesSpendNativeQuota(accountResponse, config.config);
          // Usage is an enrichment: a failure or a slow answer degrades to "no
          // usage this probe" rather than costing the account and models.
          const readUsage: Effect.Effect<CodexRateLimitsProbe | undefined> = !nativeUsage
            ? Effect.undefined
            : withCodexDiscoveryDeadline(
                client.request("account/rateLimits/read", null),
                deadlineMs,
              ).pipe(
                Effect.map((response): CodexRateLimitsProbe =>
                  response
                    ? {
                        snapshot: response.rateLimits,
                        rateLimitsByLimitId: response.rateLimitsByLimitId,
                        resetCredits: response.rateLimitResetCredits,
                        accountId: response.accountId,
                      }
                    : { failure: "Codex did not answer the usage request." },
                ),
                Effect.catch((error) =>
                  Effect.logDebug("Codex rate-limit read failed.", { cause: error }).pipe(
                    Effect.as<CodexRateLimitsProbe>({
                      failure: codexRateLimitsFailureMessage(error),
                    }),
                  ),
                ),
              );
          return readUsage.pipe(
            Effect.map((rateLimits) => ({
              config: config?.config,
              nativeUsage,
              rateLimits,
            })),
          );
        }),
      ),
    ],
    { concurrency: "unbounded" },
  );

  const cyberAccess = Option.getOrUndefined(decodeCodexCyberAccessConfig(config));
  return {
    ...(effectiveBaseUrl ? { effectiveBaseUrl } : {}),
    account: accountResponse,
    endpoint: codexEndpoint(config, effectiveBaseUrl),
    // A missing config is a transient probe failure. Only a known route can rule out native quota.
    ...(config === undefined ? {} : { nativeUsage }),
    ...(rateLimits ? { rateLimits } : {}),
    version,
    models,
    serviceTier: config?.service_tier ?? undefined,
    daybreakEnabled: config === undefined ? undefined : cyberAccess?.daybreak === true,
    // An unread config cannot rule out an API key with the programs turned off.
    cyberAccessProgramsUnavailable:
      accountResponse.account?.type === "apiKey" &&
      (config === undefined || cyberAccess?.features?.api_key_cyber_access_programs === false),
    skills: skillsResponse ? parseCodexSkillsListResponse(skillsResponse, input.cwd) : [],
  } satisfies CodexAppServerProviderSnapshot;
});

// Old CLIs can exit before initialize reports the version needed for compatibility advice.
const probeCodexCliVersion = Effect.fn("probeCodexCliVersion")(
  function* (input: {
    readonly binaryPath: string;
    readonly homePath?: string | undefined;
    readonly cwd: string;
    readonly environment?: NodeJS.ProcessEnv | undefined;
  }) {
    const environment = yield* codexProcessEnvironment(input);
    const spawnCommand = yield* resolveSpawnCommand(input.binaryPath, ["--version"], {
      env: environment,
      extendEnv: true,
    });
    const result = yield* spawnAndCollect(
      input.binaryPath,
      ChildProcess.make(spawnCommand.command, spawnCommand.args, {
        cwd: input.cwd,
        env: environment,
        extendEnv: true,
        forceKillAfter: CODEX_APP_SERVER_PROBE_FORCE_KILL_AFTER,
        shell: spawnCommand.shell,
      }),
    );
    if (result.code !== 0) return null;
    return CODEX_CLI_VERSION_PATTERN.exec(result.stdout)?.[1] ?? null;
  },
  (effect, input) =>
    effect.pipe(
      Effect.timeoutOption(
        resolveProviderProbeTimeoutMs("codex", DEFAULT_TIMEOUT_MS, input.environment),
      ),
    ),
  Effect.map(Option.getOrNull),
  // "Not found" is also what a vanished cwd or a missing interpreter gives; only a missing command counts.
  (effect, input) =>
    Effect.catch(effect, (cause) =>
      Effect.logDebug("Codex --version fallback failed.", { cause }).pipe(
        Effect.as(
          classifySpawnFailure(cause, input.cwd, undefined, {
            binary: input.binaryPath,
            env: { ...process.env, ...input.environment },
          }) === "missing"
            ? ("missing" as const)
            : null,
        ),
      ),
    ),
);

export const probeCodexSkillsForCwd = Effect.fn("probeCodexSkillsForCwd")(function* (input: {
  readonly binaryPath: string;
  readonly homePath?: string;
  readonly launchArgs?: string;
  readonly inspectEndpoint?: boolean;
  readonly cwd: string;
  readonly environment?: NodeJS.ProcessEnv;
}) {
  const { client } = yield* withCodexAppServerClient({
    ...input,
    environment: providerProbeEnvironment(input.environment ?? process.env),
  });
  const skillsResponse = yield* client.request("skills/list", { cwds: [input.cwd] });
  return parseCodexSkillsListResponse(skillsResponse, input.cwd);
});

const emptyCodexModelsFromSettings = (codexSettings: CodexSettings): ServerProvider["models"] =>
  appendCustomCodexModels([], codexSettings.customModels);

const makePendingCodexProvider = Effect.fn("CodexProvider.makePendingCodexProvider")(function* (
  codexSettings: CodexSettings,
): Effect.fn.Return<ServerProviderDraft> {
  const checkedAt = yield* Effect.map(DateTime.now, DateTime.formatIso);
  const models = emptyCodexModelsFromSettings(codexSettings);

  if (!codexSettings.enabled) {
    return buildServerProvider({
      presentation: CODEX_PRESENTATION,
      enabled: false,
      checkedAt,
      models,
      skills: [],
      probe: {
        installed: false,
        version: null,
        status: "warning",
        auth: { status: "unknown" },
        message: "Codex is disabled in NTPO settings.",
      },
    });
  }

  return buildServerProvider({
    presentation: CODEX_PRESENTATION,
    enabled: true,
    checkedAt,
    models,
    skills: [],
    probe: {
      installed: false,
      version: null,
      status: "warning",
      auth: { status: "unknown" },
      message: "Codex provider status has not been checked in this session yet.",
    },
  });
});

export const checkCodexProviderStatus = Effect.fn("checkCodexProviderStatus")(function* (
  codexSettings: CodexSettings,
  probe: (input: {
    readonly probeTimeoutMs: number;
    readonly binaryPath: string;
    readonly homePath?: string;
    readonly launchArgs?: string;
    readonly inspectEndpoint?: boolean;
    readonly cwd: string;
    readonly environment?: NodeJS.ProcessEnv;
    readonly skipNativeUsage?: boolean;
  }) => Effect.Effect<
    CodexAppServerProviderSnapshot,
    CodexErrors.CodexAppServerError,
    ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
  > = probeCodexAppServerProvider,
  environment?: NodeJS.ProcessEnv,
  managedAuth?: ServerProvider["auth"],
): Effect.fn.Return<
  ServerProviderDraft,
  ServerSettingsError,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> {
  const resolvedEnvironment = providerProbeEnvironment(environment ?? process.env);
  const checkedAt = DateTime.formatIso(yield* DateTime.now);
  const buildStatus = buildServerProvider;
  const emptyModels = emptyCodexModelsFromSettings(codexSettings);

  if (!codexSettings.enabled) {
    return buildStatus({
      presentation: CODEX_PRESENTATION,
      enabled: false,
      checkedAt,
      models: emptyModels,
      skills: [],
      probe: {
        installed: false,
        version: null,
        status: "warning",
        auth: { status: "unknown" },
        message: "Codex is disabled in NTPO settings.",
      },
    });
  }

  const processCwd = safeProcessCwd();
  if (processCwd === undefined)
    return buildStatus({
      presentation: CODEX_PRESENTATION,
      enabled: true,
      checkedAt,
      models: emptyModels,
      skills: [],
      probe: {
        installed: true,
        version: null,
        status: "error",
        auth: { status: "unknown" },
        message: "The NTPO server process cannot access its working directory.",
      },
    });
  const pathService = yield* Path.Path;
  const probeCwd = pathService.resolve(processCwd);
  const executionEnvironment = {
    ...resolvedEnvironment,
    CODEX_HOME: codexExecutionHome(pathService, yield* HostProcess.HomeDirectory, {
      home: codexSettings.homePath,
      cwd: processCwd,
      environment: resolvedEnvironment,
    }),
  };
  const probeTimeoutMs = resolveProviderProbeTimeoutMs(
    "codex",
    CODEX_AUTH_PROBE_TIMEOUT_MS,
    resolvedEnvironment,
  );
  const probeResult = yield* probe({
    probeTimeoutMs,
    binaryPath: codexSettings.binaryPath,
    homePath: codexSettings.homePath,
    launchArgs: resolveCodexLaunchArgs(codexSettings.launchArgs, resolvedEnvironment),
    cwd: probeCwd,
    environment: executionEnvironment,
    inspectEndpoint: true,
    ...(managedAuth ? { skipNativeUsage: true } : {}),
  }).pipe(
    // Process teardown can outlast the work budget without discarding a completed snapshot.
    Effect.timeoutOption(Duration.millis(probeTimeoutMs)),
    Effect.scoped,
    Effect.result,
  );

  if (Result.isFailure(probeResult)) {
    const error = probeResult.failure;
    const failure = isCodexAppServerSpawnError(error)
      ? classifySpawnFailure(error, probeCwd, undefined, {
          binary: codexSettings.binaryPath,
          env: { ...process.env, ...executionEnvironment },
        })
      : "unknown";
    const maybeInstalled = failure !== "missing";
    const versionProbe =
      maybeInstalled && failure === "unknown"
        ? yield* probeCodexCliVersion({
            binaryPath: codexSettings.binaryPath,
            homePath: codexSettings.homePath,
            cwd: probeCwd,
            environment: executionEnvironment,
          })
        : null;
    const installed = maybeInstalled && versionProbe !== "missing";
    const version = versionProbe === "missing" ? null : versionProbe;
    // Missing only when the command was not found; a version answer proves it is there.
    const cli = !installed ? "missing" : typeof versionProbe === "string" ? "present" : undefined;
    return buildStatus({
      presentation: CODEX_PRESENTATION,
      enabled: codexSettings.enabled,
      checkedAt,
      models: emptyModels,
      skills: [],
      probe: {
        installed,
        ...(cli === undefined ? {} : { cli }),
        version,
        status: "error",
        auth: { status: "unknown" },
        message: installed
          ? (spawnFailureMessage(failure, probeCwd, codexSettings.binaryPath) ??
            `Codex app-server provider probe failed: ${error.message}.`)
          : withLoginShellPathNote(
              `Could not start Codex CLI (\`${codexSettings.binaryPath}\`). Check Settings → Providers → Codex → Binary path on the server.` +
                (codexSettings.binaryPath === "codex"
                  ? " Installing ChatGPT or Codex desktop may not add codex to PATH."
                  : " Make sure the configured executable exists and can be run."),
              { env: resolvedEnvironment, platform: yield* HostProcess.Platform },
            ),
      },
    });
  }

  if (Option.isNone(probeResult.success)) {
    return buildStatus({
      presentation: CODEX_PRESENTATION,
      enabled: codexSettings.enabled,
      checkedAt,
      models: emptyModels,
      skills: [],
      probe: {
        installed: true,
        version: null,
        status: "error",
        auth: { status: "unknown" },
        message: "Timed out while checking Codex app-server provider status.",
      },
    });
  }

  const snapshot = probeResult.success.value;
  const accountStatus = managedAuth
    ? { status: "ready" as const, auth: managedAuth, message: undefined }
    : accountProbeStatus(
        snapshot,
        codexSettings.homePath
          ? expandHomePath(codexSettings.homePath, yield* HostProcess.HomeDirectory)
          : undefined,
      );
  // Sign-in guidance still applies when Codex itself says it needs an OpenAI login.
  const usageLimits =
    snapshot.nativeUsage === false && !accountStatus.message
      ? makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" })
      : snapshot.rateLimits === undefined || "failure" in snapshot.rateLimits
        ? makeUnavailableUsageLimits({
            checkedAt,
            reason: "probeFailed",
            ...(accountStatus.message ? { message: accountStatus.message } : {}),
            ...(snapshot.rateLimits ? { message: snapshot.rateLimits.failure } : {}),
          })
        : codexRateLimitsToLimits({
            snapshot: snapshot.rateLimits.snapshot,
            rateLimitsByLimitId: snapshot.rateLimits.rateLimitsByLimitId,
            resetCredits: snapshot.rateLimits.resetCredits,
            checkedAt,
          });

  return buildStatus({
    presentation: CODEX_PRESENTATION,
    enabled: codexSettings.enabled,
    checkedAt,
    models: applyConfiguredCodexCyberAccess(
      applyConfiguredCodexServiceTier(
        applyPreferredCodexDefaultModel(
          appendCustomCodexModels(snapshot.models ?? [], codexSettings.customModels),
        ),
        snapshot.serviceTier,
      ),
      snapshot,
    ),
    skills: snapshot.skills,
    slashCommands: [
      COMPACT_SLASH_COMMAND,
      {
        name: "goal",
        description: "Set a goal Codex keeps working toward until it is done",
        input: { hint: "Objective, or pause, resume, clear" },
      },
      {
        name: "feedback",
        description: "Send this thread and Codex logs to OpenAI",
        input: { hint: "Describe the issue (optional)" },
      },
    ],
    probe: {
      cli: "present",
      installed: true,
      version: snapshot.version ?? null,
      status: snapshot.models === undefined ? "warning" : accountStatus.status,
      auth: snapshot.endpoint
        ? { ...accountStatus.auth, endpoint: snapshot.endpoint }
        : accountStatus.auth,
      ...(accountStatus.message
        ? { message: accountStatus.message }
        : snapshot.models === undefined
          ? { message: "Codex did not return its model catalog in time." }
          : {}),
      ...(managedAuth ? {} : { usageLimits }),
    },
  });
});

export { makePendingCodexProvider };
