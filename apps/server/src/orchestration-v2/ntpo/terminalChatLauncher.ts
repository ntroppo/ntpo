import {
  ClaudeSettings,
  CodexSettings,
  TERMINAL_CHAT_TERMINAL_ID,
  ThreadId,
  type OrchestrationV2AppThread,
} from "@ntpo/contracts";
import * as HostProcess from "@ntpo/shared/HostProcess";
import { sha256Hex } from "@ntpo/shared/researchDirectionContext";
import { npmShimExecutable, resolveCommandPath } from "@ntpo/shared/shell";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { withCodexAppServerClient } from "../../provider/CodexProvider.ts";
import { resolveCodexLaunchArgs } from "../../provider/codexLaunchArgs.ts";
import { deriveProviderInstanceConfigMap } from "../../provider/ProviderInstanceRegistryHydration.ts";
import * as ServerSettings from "../../serverSettings.ts";
import {
  claudeTerminalChatArgs,
  codexTerminalChatArgs,
  findCodexTerminalChat,
} from "../../terminal/terminalChatArgs.ts";
import * as TerminalChatLauncher from "../../terminal/TerminalChatLauncher.ts";
import { windowsShimScript } from "../../terminal/windowsScriptShim.ts";
import { locateClaudeTranscript } from "../Adapters/ClaudeExternalMessages.ts";
import * as ProjectionStoreV2 from "../ProjectionStore.ts";

const UUID = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/iu;
// A chat this new has no earlier session to look for, so its first start skips the lookup.
const FRESH_CHAT_MILLIS = 60_000;

const decodeClaudeSettings = Schema.decodeUnknownEffect(ClaudeSettings);
const decodeCodexSettings = Schema.decodeUnknownEffect(CodexSettings);

/** Claude Code accepts only a UUID, which every thread a client creates already has. */
function claudeSessionId(threadId: string): string {
  if (UUID.test(threadId)) return threadId;
  const hex = sha256Hex(threadId);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const fail = (message: string, cause?: unknown) =>
  new TerminalChatLauncher.TerminalChatLaunchError({
    message,
    ...(cause === undefined ? {} : { cause }),
  });

export const layer = Layer.effect(
  TerminalChatLauncher.TerminalChatLauncher,
  Effect.gen(function* () {
    const projection = yield* ProjectionStoreV2.ProjectionStoreV2;
    const serverSettings = yield* ServerSettings.ServerSettingsService;
    const services = yield* Effect.context<
      FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
    >();

    const launchedCodexChats = new Set<string>();

    const executable = Effect.fn("TerminalChatLauncher.executable")(function* (
      binaryPath: string,
      args: string[],
      env: NodeJS.ProcessEnv,
      agent: string,
    ) {
      const command = yield* resolveCommandPath(binaryPath, { env });
      if (command === null) return yield* fail(`${agent} is not installed on this computer.`);
      if ((yield* HostProcess.Platform) !== "win32" || !/\.(?:cmd|bat)$/iu.test(command))
        return { shell: command, args };
      const native = npmShimExecutable(command);
      if (native !== undefined) return { shell: native, args };
      const script = yield* windowsShimScript(command);
      const node = script === null ? null : yield* resolveCommandPath("node", { env });
      if (script === null || node === null)
        return yield* fail(`ntpo could not start ${agent} from ${command}.`);
      return { shell: node, args: [script, ...args] };
    });

    const launch = Effect.fn("TerminalChatLauncher.launch")(function* (
      thread: OrchestrationV2AppThread,
      prompt: string,
      input: TerminalChatLauncher.TerminalChatLaunchInput,
      env: NodeJS.ProcessEnv,
    ) {
      const settings = yield* serverSettings.getSettings;
      const instance = deriveProviderInstanceConfigMap(settings)[thread.modelSelection.instanceId];
      const shared = {
        modelSelection: thread.modelSelection,
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        prompt,
      };
      if (instance?.driver === "claudeAgent") {
        const config = yield* decodeClaudeSettings(instance.config ?? {});
        const sessionId = claudeSessionId(thread.id);
        const transcript = yield* locateClaudeTranscript({
          nativeThreadId: sessionId,
          environment: env,
          cwd: input.cwd,
          fileSystem: yield* FileSystem.FileSystem,
          path: yield* Path.Path,
        }).pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.void));
        return yield* executable(
          config.binaryPath,
          claudeTerminalChatArgs({
            ...shared,
            launchArgs: config.launchArgs,
            sessionId,
            resume: transcript !== undefined,
          }),
          env,
          "Claude Code",
        );
      }
      if (instance?.driver === "codex") {
        const config = yield* decodeCodexSettings(instance.config ?? {});
        const launchArgs = resolveCodexLaunchArgs(config.launchArgs, env);
        const now = yield* DateTime.now;
        const createdAt = DateTime.toEpochMillis(thread.createdAt);
        const fresh =
          !launchedCodexChats.has(thread.id) &&
          DateTime.toEpochMillis(now) - createdAt < FRESH_CHAT_MILLIS;
        launchedCodexChats.add(thread.id);
        const resumeThreadId = fresh
          ? null
          : yield* Effect.gen(function* () {
              const { client } = yield* withCodexAppServerClient({
                binaryPath: config.binaryPath,
                homePath: env.CODEX_HOME,
                launchArgs,
                cwd: input.cwd,
                environment: env,
                extendEnv: false,
              });
              const { data } = yield* client.request("thread/list", {
                cwd: input.cwd,
                sourceKinds: ["cli"],
                sortKey: "created_at",
                limit: 100,
              });
              return findCodexTerminalChat(data, {
                createdAtSeconds: createdAt / 1000,
                prompt,
              });
            }).pipe(Effect.scoped, Effect.timeout("20 seconds"));
        return yield* executable(
          config.binaryPath,
          codexTerminalChatArgs({ ...shared, launchArgs, resumeThreadId }),
          env,
          "Codex",
        );
      }
      return yield* fail("This chat's agent is no longer set up. Check Settings → Agents.");
    });

    return {
      resolve: Effect.fn("TerminalChatLauncher.resolve")(
        function* (input: TerminalChatLauncher.TerminalChatLaunchInput, env: NodeJS.ProcessEnv) {
          if (input.terminalId !== TERMINAL_CHAT_TERMINAL_ID) return null;
          const thread = yield* projection.getThread(ThreadId.make(input.threadId));
          return thread.terminalChat === undefined
            ? null
            : yield* launch(thread, thread.terminalChat.prompt, input, env);
        },
        Effect.mapError((cause) =>
          cause._tag === "TerminalChatLaunchError"
            ? cause
            : fail("ntpo could not open this chat's terminal. Try again.", cause),
        ),
        Effect.provide(services),
      ),
    };
  }),
);
