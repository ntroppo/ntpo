import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@ntpo/contracts";
import { layerTestLoopback } from "@ntpo/shared/testing/loopbackHttpServer";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServer, HttpServerResponse } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import packageJson from "../package.json" with { type: "json" };
import { exitCodeOf } from "./cli/agentSurfaceCommand.ts";
import {
  makePersistedServerRuntimeState,
  persistServerRuntimeState,
} from "./serverRuntimeState.ts";

const runNtpo = Effect.fn("binCli.stream.test.runNtpo")(function* (
  args: ReadonlyArray<string>,
  env: Record<string, string | undefined> = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const binPath = yield* path.fromFileUrl(new URL("./bin.ts", import.meta.url));
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-cli-stream-home-" });
  const child = yield* spawner.spawn(
    ChildProcess.make(process.execPath, ["--experimental-strip-types", binPath, ...args], {
      env: {
        HOME: home,
        NTPO_HOME: path.join(home, ".ntpo"),
        NTPO_LOG_LEVEL: undefined,
        ...env,
      },
    }),
  );
  return yield* Effect.all(
    {
      stdout: child.stdout.pipe(Stream.decodeText(), Stream.mkString),
      stderr: child.stderr.pipe(Stream.decodeText(), Stream.mkString),
      exitCode: child.exitCode.pipe(Effect.map(Number)),
    },
    { concurrency: "unbounded" },
  );
}, Effect.scoped);

const tempDir = (prefix: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    return yield* fs.makeTempDirectoryScoped({ prefix });
  });

const stackLine = /^\s+at |file:\/\/|\.ts:\d+:\d+/mu;

describe("ntpo command failures", () => {
  it.live("report one human message on stderr without a stack trace and leave stdout empty", () =>
    Effect.gen(function* () {
      const theme = yield* runNtpo(["theme", "set", "nope"]);
      expect(theme.exitCode).toBe(1);
      expect(theme.stdout).toBe("");
      expect(theme.stderr).toContain('No theme named "nope".');
      expect(theme.stderr).not.toMatch(stackLine);

      const baseDir = yield* tempDir("ntpo-cli-stream-rename-");
      const rename = yield* runNtpo(["project", "rename", "nope", "X", "--base-dir", baseDir]);
      expect(rename.exitCode).toBe(1);
      expect(rename.stdout).toBe("");
      expect(rename.stderr).toContain("No active project found for 'nope'.");
      expect(rename.stderr).not.toMatch(stackLine);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("keep the stack trace on stderr when NTPO_LOG_LEVEL is Debug", () =>
    Effect.gen(function* () {
      const result = yield* runNtpo(["theme", "set", "nope"], { NTPO_LOG_LEVEL: "Debug" });
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain('No theme named "nope".');
      expect(result.stderr).toMatch(/theme\.ts:\d+:\d+/u);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});

describe("exit codes in docs/user/outside-agents.md", () => {
  it.live("match what a mistyped command returns and which stream gets the help", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const guidePath = yield* path.fromFileUrl(
        new URL("../../../docs/user/outside-agents.md", import.meta.url),
      );
      const guide = (yield* fs.readFileString(guidePath)).replace(/\s+/gu, " ");
      const baseDir = yield* tempDir("ntpo-cli-stream-exit-");
      const cases = [
        { args: ["auth"], exitCode: 0, usage: "ntpo auth <subcommand> [flags]", stderr: "" },
        { args: ["thread"], exitCode: 0, usage: "ntpo thread <subcommand> [flags]", stderr: "" },
        {
          args: ["project", "add"],
          exitCode: 1,
          usage: "ntpo project add [flags] <path>",
          error: "Missing required argument: path",
        },
        {
          args: ["thread", "send", "--bogus"],
          exitCode: 1,
          usage: "ntpo thread send [flags] <thread> <message>",
          error: "Unrecognized flag: --bogus in command ntpo thread send",
        },
        {
          args: ["project", "bogus"],
          exitCode: 1,
          usage: "ntpo project <subcommand> [flags]",
          error: 'Unknown subcommand "bogus" for "ntpo project"',
        },
        { args: ["thread", "read", "--bogus"], exitCode: 2, stderr: "Unknown flag --bogus.\n" },
        {
          args: ["project", "list", "--base-dir", baseDir],
          exitCode: 2,
          stderr: "Unknown flag --base-dir.\n",
        },
        { args: ["call", "--bogus"], exitCode: 2, stderr: "Unknown flag --bogus.\n" },
      ];
      const results = yield* Effect.forEach(
        cases,
        (entry) => runNtpo(entry.args).pipe(Effect.map((result) => ({ entry, result }))),
        { concurrency: 4 },
      );
      for (const { entry, result } of results) {
        const label = `ntpo ${entry.args.join(" ")}`;
        expect(result.exitCode, label).toBe(entry.exitCode);
        expect(result.stdout, label).toEqual(
          entry.usage === undefined ? "" : expect.stringContaining(`USAGE\n  ${entry.usage}\n`),
        );
        expect(result.stderr, label).toEqual(
          entry.error === undefined ? entry.stderr : expect.stringContaining(entry.error),
        );
      }

      const sendHelp = yield* runNtpo(["thread", "send", "--help"]);
      expect(sendHelp.exitCode).toBe(0);
      expect(sendHelp.stdout).toContain(
        "Exits 1 if the run fails and 2 if it waits for an answer.",
      );

      const waited = (state: string) =>
        exitCodeOf({ status: "ok", value: { operation: { state } } }, "operation.wait");
      expect(waited("cancelled")).toBe(waited("failed"));
      expect(waited("queued")).toBe(waited("running"));

      for (const sentence of [
        "They reject `--base-dir` with exit code 2, no stdout, and `Unknown flag --base-dir.` on stderr.",
        "prints help and exits 0, and so does a command group run without a subcommand, such as `ntpo auth` or `ntpo thread`.",
        "The operator commands end with **exit 1** when you mistype them: a missing argument, an unknown subcommand, or an unrecognized flag all exit 1, not 2, with the command's help on stdout and the error on stderr.",
        "such as `ntpo project add` or `ntpo thread send`, and any subcommand it does not know.",
        "A 2 for a mistyped command comes only from the registry path: `ntpo call`, `ntpo describe`, and the other commands `ntpo describe` lists,",
        "such as `ntpo thread read`, `ntpo project list`, or `ntpo operation wait`.",
        'Under `ntpo project`, `ntpo thread`, and `ntpo provider`, `ntpo <command> --help` names them after "Also from the registry".',
        "An unknown flag, an extra argument, or arguments that are not valid JSON exit 2. A missing required argument is checked by the server and exits 1. Either way the error goes to stderr and nothing to stdout.",
        "`--wait` prints the agent's reply. It exits 1 when the run fails or stops, and 2 when the agent waits for an answer you give in the app.",
        "From `ntpo thread start` or `send` with `--wait`, a 2 means the agent waits for you, as above.",
        `exits ${waited("succeeded")} when it succeeded, ${waited("failed")} when it failed or was cancelled, ${waited("waiting_human")} when it waits for you, ${waited("unknown")} when ntpo cannot tell what became of it, and ${waited("running")} when it is still queued or running at the deadline.`,
      ])
        expect(guide).toContain(sentence);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});

describe("human-mode auth and project output", () => {
  it.live("keeps migration and shutdown logs off stdout, on stderr", () =>
    Effect.gen(function* () {
      const sessionDir = yield* tempDir("ntpo-cli-stream-session-");
      const sessions = yield* runNtpo(["auth", "session", "list", "--base-dir", sessionDir]);
      expect(sessions.exitCode).toBe(0);
      expect(sessions.stdout.trim()).toBe("No active sessions.");
      expect(sessions.stderr).toContain("Running database migrations");
      expect(sessions.stderr).toContain("Server shutdown phase");

      const revokeDir = yield* tempDir("ntpo-cli-stream-revoke-");
      const revoke = yield* runNtpo([
        "auth",
        "pairing",
        "revoke",
        "does-not-exist",
        "--base-dir",
        revokeDir,
      ]);
      expect(revoke.stdout).not.toMatch(/\bINFO\b|migrations/u);
      expect(revoke.stderr).toContain("Running database migrations");

      const listDir = yield* tempDir("ntpo-cli-stream-list-");
      const listed = yield* runNtpo(["auth", "pairing", "list", "--json", "--base-dir", listDir]);
      expect(listed.exitCode).toBe(0);
      expect(JSON.parse(listed.stdout)).toEqual([]);

      const projectDir = yield* tempDir("ntpo-cli-stream-project-");
      const workspace = yield* tempDir("ntpo-cli-stream-workspace-");
      const added = yield* runNtpo(["project", "add", workspace, "--base-dir", projectDir]);
      expect(added.exitCode).toBe(0);
      expect(added.stdout).toMatch(/^Added project \S+ \(.+\) at .+\.\n$/u);
      expect(added.stderr).toContain("Running database migrations");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});

describe("machine-read data lines", () => {
  it.live("stay on stdout with nothing on stderr, for the SSH host to parse", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const files = yield* tempDir("ntpo-cli-stream-ssh-");
      const runtimeFiles = [
        "--runtime-file",
        path.join(files, "runtime.json"),
        "--port-file",
        path.join(files, "port"),
        "--pid-file",
        path.join(files, "pid"),
      ];
      const expectations: ReadonlyArray<{
        readonly args: ReadonlyArray<string>;
        readonly stdout: RegExp;
        readonly exitCode: number;
      }> = [
        {
          args: ["capabilities"],
          stdout: /^caps v1 facts wait-ready-report\n$/u,
          exitCode: 0,
        },
        {
          args: ["facts", ...runtimeFiles, "--version"],
          stdout: new RegExp(
            `^begin v1 facts\\nversion ok ntpo v${packageJson.version.replaceAll(".", "\\.")}\\nend 1\\n$`,
            "u",
          ),
          exitCode: 0,
        },
        {
          args: ["wait-ready", "1", "0", "50", "--report", ...runtimeFiles],
          stdout: /^begin v1 wait-ready\nready fail timeout\nlive fail unavailable\nend 2\n$/u,
          exitCode: 0,
        },
        { args: ["protocol", "--shell"], stdout: /^\S+ \d+ \d+ \d+ \d+\n$/u, exitCode: 0 },
        { args: ["compare-version", "1.0.0", "1.0.0"], stdout: /^equal\n$/u, exitCode: 0 },
        { args: ["compat", "--port", "1"], stdout: /^unknown 0 -\n$/u, exitCode: 1 },
        {
          args: ["pick-port", path.join(files, "missing"), "47990", "50"],
          stdout: /^\d+$/u,
          exitCode: 0,
        },
        { args: ["launcher-capabilities"], stdout: /^script-launcher\n$/u, exitCode: 0 },
      ];
      for (const expected of expectations) {
        const result = yield* runNtpo(["__ssh-helper", ...expected.args]);
        expect({ args: expected.args, stderr: result.stderr, exitCode: result.exitCode }).toEqual({
          args: expected.args,
          stderr: "",
          exitCode: expected.exitCode,
        });
        expect(result.stdout).toMatch(expected.stdout);
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("keep the pairing URL on stdout and its diagnostics on stderr", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const descriptor = HttpRouter.add(
        "GET",
        "/.well-known/ntpo/environment",
        HttpServerResponse.json({
          environmentId: "stream-test-environment",
          label: "stream-test",
          platform: { os: "linux", arch: "x64" },
          serverVersion: "0.0.1",
          orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
          capabilities: { repositoryIdentity: true },
        }),
      );
      const services = yield* Layer.build(
        HttpRouter.serve(descriptor, { disableListenLog: true }).pipe(
          Layer.provideMerge(layerTestLoopback),
        ),
      );
      const origin = HttpServer.formatAddress(Context.get(services, HttpServer.HttpServer).address);
      const port = Number(new URL(origin).port);
      const baseDir = yield* tempDir("ntpo-cli-stream-pair-");
      yield* persistServerRuntimeState({
        path: path.join(baseDir, "userdata", "server-runtime.json"),
        state: yield* makePersistedServerRuntimeState({
          config: { host: "127.0.0.1", devUrl: undefined },
          port,
        }),
      });
      const result = yield* runNtpo(["pair", "--base-dir", baseDir]);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(`Pairing URL: ${origin}/pair#token=`);
      expect(result.stdout).not.toMatch(/\bINFO\b|migrations/u);
      expect(result.stderr).not.toContain("Pairing URL");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
