import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import type { AgentSessionPane } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as ProcessRunner from "../processRunner.ts";
import * as AgentSessionScanner from "./AgentSessionScanner.ts";
import { layerScannerTest, makeTempDir, writeTranscript } from "./AgentSessionScanner.testkit.ts";

const NOW = Date.parse("2026-12-31T12:00:00.000Z");
const MINUTE = 60_000;
const TMUX_PID = 100;
const OPEN_SESSION = "020e7f00-dce6-406b-8ec6-ed90498945d6";
const OTHER_SESSION = "11111111-dce6-406b-8ec6-ed90498945d6";

// A shell in the pane started Claude two hours ago and Codex ten minutes ago.
const PROCESSES = `
  100     1  3-04:00:00 tmux new -s work
  200   100    05:00:00 -bash
  210   200    02:00:00 claude --dangerously-skip-permissions
  220   200       10:00 node /usr/bin/codex --yolo
  230     1    04:00:00 codex app-server
`;

const layerTmux = Layer.effect(
  ProcessRunner.ProcessRunner,
  Effect.gen(function* () {
    const runner = yield* ProcessRunner.ProcessRunner;
    const output = (stdout: string) =>
      Effect.succeed({
        stdout,
        stderr: "",
        code: null,
        timedOut: false,
        stdoutTruncated: false,
        stderrTruncated: false,
        stdoutInvalidUtf8: false,
        stderrInvalidUtf8: false,
      });
    return ProcessRunner.ProcessRunner.of({
      run: (input) => {
        if (input.command === "tmux") return output(`${TMUX_PID}|200\n`);
        return input.command === "ps" ? output(PROCESSES) : runner.run(input);
      },
    });
  }),
).pipe(
  Layer.provide(ProcessRunner.layer),
  Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

const claudeTranscript = (cwd: string, sessionId: string) =>
  [
    { type: "user", cwd, sessionId, message: { role: "user", content: "Hello" } },
    { type: "assistant", sessionId, message: { role: "assistant", content: "Hi" } },
  ]
    .map((line) => `${JSON.stringify(line)}\n`)
    .join("");

const codexTranscript = (cwd: string, id: string) =>
  [
    { type: "session_meta", payload: { id, cwd } },
    { type: "event_msg", payload: { type: "user_message", message: "Hello" } },
  ]
    .map((line) => `${JSON.stringify(line)}\n`)
    .join("");

const setup = Effect.gen(function* () {
  const path = yield* Path.Path;
  const claudeHomePath = yield* makeTempDir("ntpo-pane-claude-");
  const codexHomePath = yield* makeTempDir("ntpo-pane-codex-");
  const workspaceRoot = yield* makeTempDir("ntpo-pane-work-");
  yield* TestClock.setTime(NOW);
  const context = yield* Layer.build(
    layerScannerTest({ claudeHomePath, codexHomePath, processRunner: layerTmux }),
  );
  const scanner = yield* AgentSessionScanner.AgentSessionScanner.pipe(Effect.provide(context));
  const writeClaude = (sessionId: string, mtimeMs: number) =>
    writeTranscript({
      filePath: path.join(claudeHomePath, "projects", "-work", `${sessionId}.jsonl`),
      contents: claudeTranscript(workspaceRoot, sessionId),
      mtimeMs,
    });
  const writeCodex = (id: string, mtimeMs: number) =>
    writeTranscript({
      filePath: path.join(codexHomePath, "sessions", "2026", "12", "31", `rollout-${id}.jsonl`),
      contents: codexTranscript(workspaceRoot, id),
      mtimeMs,
    });
  const sessionsOf = Effect.fnUntraced(function* (provider: AgentSessionPane["provider"]) {
    const paneAgent = yield* scanner.findPaneAgent({ provider, paneId: "%3", tmuxPid: TMUX_PID });
    if (paneAgent === null) return yield* Effect.die("The pane's agent was not found");
    const outcomes = yield* scanner
      .recentThreads(workspaceRoot, [], { rescan: true, paneAgent })
      .pipe(Stream.runCollect);
    return Array.from(outcomes).flatMap((outcome) =>
      outcome._tag === "Importable" ? [outcome.thread.providerSessionId] : [],
    );
  });
  return { claudeHomePath, path, scanner, sessionsOf, workspaceRoot, writeClaude, writeCodex };
});

it.layer(NodeServices.layer)("tmux pane conversations", (it) => {
  it.effect("imports the conversation Claude Code has open, not a newer one beside it", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const test = yield* setup;
      yield* test.writeClaude(OPEN_SESSION, NOW - 90 * 24 * 60 * MINUTE);
      yield* test.writeClaude(OTHER_SESSION, NOW - MINUTE);
      yield* fileSystem.makeDirectory(test.path.join(test.claudeHomePath, "sessions"));
      yield* fileSystem.writeFileString(
        test.path.join(test.claudeHomePath, "sessions", "210.json"),
        JSON.stringify({ pid: 210, sessionId: OPEN_SESSION }),
      );
      expect(yield* test.sessionsOf("claudeAgent")).toEqual([OPEN_SESSION]);
    }),
  );

  it.effect("offers every Codex conversation written since the pane's Codex started", () =>
    Effect.gen(function* () {
      const test = yield* setup;
      yield* test.writeCodex("before", NOW - 30 * MINUTE);
      yield* test.writeCodex("first", NOW - 5 * MINUTE);
      yield* test.writeCodex("second", NOW - MINUTE);
      expect(yield* test.sessionsOf("codex")).toEqual(["second", "first"]);
    }),
  );

  it.effect("finds a conversation that started after an earlier scan", () =>
    Effect.gen(function* () {
      const test = yield* setup;
      yield* test.writeCodex("first", NOW - 5 * MINUTE);
      yield* test.scanner.recentThreads(test.workspaceRoot).pipe(Stream.runDrain);
      yield* test.writeCodex("second", NOW - MINUTE);
      expect(yield* test.sessionsOf("codex")).toEqual(["second", "first"]);
    }),
  );

  it.effect("finds no agent when the pane belonged to an earlier tmux server", () =>
    Effect.gen(function* () {
      const { scanner } = yield* setup;
      const stale = { provider: "codex", paneId: "%3", tmuxPid: 99 } as const;
      expect(yield* scanner.findPaneAgent(stale)).toBeNull();
    }),
  );
});
