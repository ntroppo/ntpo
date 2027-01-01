import * as NodeServices from "@ntpo/shared/testing/nodeServicesWithCrypto";
import { assert, it } from "@effect/vitest";
import * as McpProviderSessions from "@ntpo/provider-core/server/McpProviderSessions";
import {
  ProviderInstanceId,
  TERMINAL_CHAT_TERMINAL_ID,
  type ModelSelection,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ProcessRunner from "../processRunner.ts";

import { createManager, openInput } from "./Manager.testkit.ts";
import { codexTerminalChatArgs, findCodexTerminalChat } from "./terminalChatArgs.ts";
import { TerminalChatLauncher, TerminalChatLaunchError } from "./TerminalChatLauncher.ts";
import { windowsShimScript } from "./windowsScriptShim.ts";

const layer = ProcessRunner.layer.pipe(
  Layer.merge(McpProviderSessions.layer),
  Layer.provideMerge(NodeServices.layer),
);

it.live("runs the agent, not a shell, in a terminal chat's own terminal", () =>
  Effect.gen(function* () {
    const { manager, ptyAdapter } = yield* createManager();
    yield* manager.open({ ...openInput(), terminalId: TERMINAL_CHAT_TERMINAL_ID });
    yield* manager.open({ ...openInput(), terminalId: "term-2" });
    assert.deepEqual(
      ptyAdapter.spawnInputs.map(({ shell }) => shell === "/bin/agent"),
      [true, false],
    );
    assert.deepEqual(ptyAdapter.spawnInputs[0]?.args, ["--", "hello"]);
  }).pipe(
    Effect.provideService(TerminalChatLauncher, {
      resolve: ({ terminalId }) =>
        Effect.succeed(
          terminalId === TERMINAL_CHAT_TERMINAL_ID
            ? { shell: "/bin/agent", args: ["--", "hello"] }
            : null,
        ),
    }),
    Effect.provide(layer),
  ),
);

it.live("starts no shell when the agent cannot be started", () =>
  Effect.gen(function* () {
    const { manager, ptyAdapter } = yield* createManager();
    yield* Effect.exit(manager.open({ ...openInput(), terminalId: TERMINAL_CHAT_TERMINAL_ID }));
    assert.lengthOf(ptyAdapter.spawnInputs, 0);
  }).pipe(
    Effect.provideService(TerminalChatLauncher, {
      resolve: () =>
        Effect.fail(new TerminalChatLaunchError({ message: "Codex is not installed." })),
    }),
    Effect.provide(layer),
  ),
);

const modelSelection: ModelSelection = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "gpt-6-luna",
};

it("passes a message that looks like an option as text", () => {
  const args = codexTerminalChatArgs({
    modelSelection,
    runtimeMode: "approval-required",
    interactionMode: "default",
    launchArgs: "",
    prompt: "--yolo",
    resumeThreadId: null,
  });
  assert.deepEqual(args.slice(-2), ["--", "--yolo"]);
  assert.include(args.join(" "), "--sandbox read-only");
});

it("continues only the Codex session that this chat started", () => {
  const session = (id: string, createdAt: number, preview = "compare the results") => ({
    id,
    createdAt,
    preview,
  });
  const chat = { createdAtSeconds: 100.4, prompt: "compare  the\nresults" };
  assert.equal(
    findCodexTerminalChat(
      [
        session("same words, typed later", 300),
        session("this chat", 101),
        session("another question", 101, "compare"),
        session("before this chat", 90),
      ],
      chat,
    ),
    "this chat",
  );
  assert.isNull(findCodexTerminalChat([session("before this chat", 90)], chat));
});

it.effect.each([
  [
    "npm",
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\x\\cli.js" %*',
  ],
  [
    "pnpm",
    '@IF EXIST "%~dp0\\node.exe" ( "%~dp0\\node.exe"  "%~dp0\\node_modules\\x\\cli.js" %* )',
  ],
] as const)("finds the script behind an %s command file", ([, text]) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fileSystem.makeTempDirectoryScoped();
    const shim = path.join(directory, "codex.cmd");
    yield* fileSystem.writeFileString(shim, text);
    assert.match((yield* windowsShimScript(shim)) ?? "", /cli\.js$/u);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);
