import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  CommandId,
  MessageId,
  ProviderInstanceId,
  TERMINAL_CHAT_TERMINAL_ID,
  ThreadId,
  type OrchestrationV2AppThread,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerSettings from "../../serverSettings.ts";
import { TerminalChatLauncher } from "../../terminal/TerminalChatLauncher.ts";
import * as ProjectionStoreV2 from "../ProjectionStore.ts";
import { makeHarness } from "../testkit/ThreadLaunchHarness.ts";
import { launchInput } from "../testkit/threadLaunchInput.ts";
import * as ThreadLaunch from "../ThreadLaunchService.ts";
import * as ThreadManagement from "../ThreadManagementService.ts";
import * as Launcher from "./terminalChatLauncher.ts";

const threadId = ThreadId.make("7f3a5c1e-2b4d-4e6f-8a9b-0c1d2e3f4a5b");

const launcher = (thread: Partial<OrchestrationV2AppThread>) =>
  Launcher.layer.pipe(
    Layer.provide(
      Layer.mock(ProjectionStoreV2.ProjectionStoreV2)({
        getThread: () =>
          Effect.succeed({
            id: threadId,
            createdAt: DateTime.makeUnsafe(0),
            runtimeMode: "auto-accept-edits",
            interactionMode: "default",
            modelSelection: {
              instanceId: ProviderInstanceId.make("claudeAgent"),
              model: "claude-haiku-5-5",
            },
            ...thread,
          } as OrchestrationV2AppThread),
      }),
    ),
    Layer.provide(ServerSettings.layerTest()),
    Layer.provideMerge(NodeServices.layer),
  );

const withClaude = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* fileSystem.makeTempDirectoryScoped();
  yield* fileSystem.writeFileString(path.join(home, "claude"), "#!/bin/sh\n", { mode: 0o755 });
  return { home, env: { PATH: home, CLAUDE_CONFIG_DIR: home, HOME: home } };
});

it.effect("starts Claude Code with the first message, then continues the same conversation", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const { resolve } = yield* TerminalChatLauncher;
    const { home, env } = yield* withClaude;
    const input = { threadId, terminalId: TERMINAL_CHAT_TERMINAL_ID, cwd: home };

    const first = yield* resolve(input, env);
    assert.equal(first?.shell, path.join(home, "claude"));
    assert.include(first?.args?.join(" "), "--permission-mode acceptEdits");
    assert.deepEqual(first?.args?.slice(-4), ["--session-id", threadId, "--", "hello"]);

    const project = path.join(home, "projects", "anywhere");
    yield* fileSystem.makeDirectory(project, { recursive: true });
    yield* fileSystem.writeFileString(path.join(project, `${threadId}.jsonl`), "{}\n");
    const again = yield* resolve(input, env);
    assert.deepEqual(again?.args?.slice(-2), ["--resume", threadId]);
    assert.notInclude(again?.args ?? [], "hello");
  }).pipe(
    Effect.scoped,
    Effect.provide(launcher({ terminalChat: { prompt: "hello", needsWorktree: false } })),
  ),
);

it.effect("leaves every other terminal to the shell", () =>
  Effect.gen(function* () {
    const { resolve } = yield* TerminalChatLauncher;
    const { home, env } = yield* withClaude;
    const input = { threadId, cwd: home };
    assert.isNull(yield* resolve({ ...input, terminalId: "term-1" }, env));
    assert.isNull(yield* resolve({ ...input, terminalId: TERMINAL_CHAT_TERMINAL_ID }, env));
  }).pipe(Effect.scoped, Effect.provide(launcher({}))),
);

it.effect("says when the agent is not installed", () =>
  Effect.gen(function* () {
    const { resolve } = yield* TerminalChatLauncher;
    const error = yield* resolve(
      { threadId, terminalId: TERMINAL_CHAT_TERMINAL_ID, cwd: "/" },
      { PATH: "/nowhere" },
    ).pipe(Effect.flip);
    assert.equal(error.message, "Claude Code is not installed on this computer.");
  }).pipe(Effect.provide(launcher({ terminalChat: { prompt: "hello", needsWorktree: false } }))),
);

it.effect("launches a terminal chat without a turn and refuses messages sent around it", () => {
  const harness = makeHarness({ runSetup: () => Effect.never });
  return Effect.gen(function* () {
    const launches = yield* ThreadLaunch.ThreadLaunchService;
    const threads = yield* ThreadManagement.ThreadManagementService;
    const launched = yield* launches.launch({
      ...launchInput({ command: "command:terminal", thread: "thread:terminal" }),
      workspaceStrategy: { type: "root" },
      terminalPrompt: "hello",
    });
    const projection = yield* threads.getThreadProjection(launched.threadId);
    assert.deepEqual(projection.thread.terminalChat, { prompt: "hello", needsWorktree: false });
    assert.lengthOf(projection.runs, 0);
    const shell = yield* threads.getThreadShell(launched.threadId);
    assert.deepEqual(shell?.terminalScreen, { needsWorktree: false });
    const refused = yield* threads
      .dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("command:around"),
        threadId: launched.threadId,
        messageId: MessageId.make("message:around"),
        text: "hi",
        attachments: [],
        createdBy: "user",
        creationSource: "web",
        modelSelection: projection.thread.modelSelection,
        dispatchMode: { type: "start_immediately" },
      })
      .pipe(Effect.exit);
    assert.equal(refused._tag, "Failure");
    assert.lengthOf((yield* threads.getThreadProjection(launched.threadId)).runs, 0);
  }).pipe(Effect.provide(harness.layer));
});
