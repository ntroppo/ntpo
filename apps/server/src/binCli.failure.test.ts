// @effect-diagnostics nodeBuiltinImport:off globalTimers:off globalDate:off - Measures a child
// process fixture's own startup, outside any Effect program.
import { ORCHESTRATION_PROTOCOL_VERSION } from "@ntpo/contracts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NetService from "@ntpo/shared/Net";
import * as Layer from "effect/Layer";
import { SSH_RUNTIME_PROTOCOL_VERSION } from "@ntpo/shared/sshRuntimeProtocol";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { Command } from "effect/cli";
import { afterEach, describe, expect, it } from "vite-plus/test";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import * as NodeWorkerThreads from "node:worker_threads";
import { makeCli } from "./binCli.ts";
import { persistServerRuntimeState } from "./serverRuntimeState.ts";

const stackTrace = /^\s+at |file:\/\/|\.ts:\d+:\d+/mu;
const serverDirectory = NodeURL.fileURLToPath(new URL(".", import.meta.url));
const helperModule = NodeURL.pathToFileURL(
  NodePath.join(serverDirectory, "cli", "sshHelper.ts"),
).href;
const binPath = NodeURL.fileURLToPath(new URL("./bin.ts", import.meta.url));
const descriptorFixturePath = NodeURL.fileURLToPath(
  new URL("./testing/sshDescriptorFixture.ts", import.meta.url),
);
const serverPackage = JSON.parse(
  NodeFS.readFileSync(NodeURL.fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
) as { readonly version: string };
const version = serverPackage.version;
const versionToken = version.replaceAll(".", "\\.");
const instanceId = "failuretestinstance01";

const created: string[] = [];
const scratch = (prefix: string) => {
  const directory = NodeFS.mkdtempSync(
    NodePath.join(NodeOS.tmpdir(), `ntpo-cli-failure-${prefix}-`),
  );
  created.push(directory);
  return directory;
};

afterEach(() => {
  for (const directory of created.splice(0)) {
    NodeFS.rmSync(directory, { recursive: true, force: true });
  }
});

const runHelper = (subcommand: string, args: ReadonlyArray<string> = []) => {
  const script = `import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
import {Command} from ${JSON.stringify(import.meta.resolve("effect/cli"))};
import * as NodeRuntime from ${JSON.stringify(import.meta.resolve("@effect/platform-node/NodeRuntime"))};
import * as NodeServices from ${JSON.stringify(import.meta.resolve("@effect/platform-node/NodeServices"))};
const {sshHelperCommand} = await import(${JSON.stringify(helperModule)});
const root = Command.make("ntpo").pipe(Command.withSubcommands([sshHelperCommand]));
Command.runWith(root, {version: "test"})(["__ssh-helper", ${JSON.stringify(subcommand)}, ...process.argv.slice(1)]).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);`;
  return NodeChildProcess.spawnSync(
    process.execPath,
    ["--input-type=module", "-e", script, "--", ...args],
    { encoding: "utf8", cwd: serverDirectory },
  );
};

const runNtpo = (args: ReadonlyArray<string>, env: Record<string, string | undefined> = {}) =>
  NodeChildProcess.spawnSync(process.execPath, ["--experimental-strip-types", binPath, ...args], {
    cwd: serverDirectory,
    encoding: "utf8",
    env: {
      ...process.env,
      NTPO_HOME: undefined,
      NTPO_LOG_LEVEL: undefined,
      ...env,
    },
  });

const runCli = (args: ReadonlyArray<string>) =>
  // oxlint-disable-next-line ntpo/no-manual-effect-runtime-in-tests -- Runs the real CLI program with its real layers; it.effect would replace the runtime under test.
  Effect.runPromise(
    Effect.scoped(Command.runWith(makeCli(), { version })(args).pipe(Effect.exit)).pipe(
      Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer)),
    ),
  );

const failureTexts = (exit: Exit.Exit<unknown, unknown>) => {
  if (exit._tag !== "Failure") return [];
  const cause = exit.cause as { readonly reason?: unknown };
  const error = cause.reason as {
    readonly errors?: unknown;
    readonly cause?: unknown;
    readonly message?: string;
  };
  const nested: Array<string> = Array.isArray(error?.errors)
    ? error.errors.flat().flatMap((inner) => {
        const value = inner as { readonly message?: string; readonly cause?: unknown };
        return [String(inner), value.message ?? "", String(value.cause ?? "")];
      })
    : [];
  return [String(cause), String(error), error?.message ?? "", ...nested];
};

const startDescriptorServer = async (drainRestart: boolean) => {
  const readyFile = NodePath.join(scratch("fixture"), "port");
  const thread = new NodeWorkerThreads.Worker(descriptorFixturePath, {
    env: {
      ...process.env,
      NTPO_TEST_DESCRIPTOR_DRAIN_RESTART: drainRestart ? "1" : "0",
      NTPO_TEST_DESCRIPTOR_INSTANCE_ID: instanceId,
      NTPO_TEST_DESCRIPTOR_VERSION: version,
      NTPO_TEST_DESCRIPTOR_READY_FILE: readyFile,
    },
  });
  thread.on("error", () => undefined);
  // oxlint-disable-next-line ntpo/no-wall-clock-in-tests -- Bounds a subprocess startup wait; nothing here asserts on elapsed time.
  const deadline = Date.now() + 10_000;
  // oxlint-disable-next-line ntpo/no-polling-loop-in-tests -- A thread's own startup has no test-side event to await; its ready file is the milestone.
  while (!NodeFS.existsSync(readyFile)) {
    // oxlint-disable-next-line ntpo/no-wall-clock-in-tests -- See the deadline above.
    if (Date.now() > deadline) {
      await thread.terminate();
      throw new Error("the descriptor fixture never reported its port");
    }
    // oxlint-disable-next-line ntpo/no-real-time-wait-in-tests -- Waiting on another thread's listen() callback.
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const port = Number(NodeFS.readFileSync(readyFile, "utf8").trim());
  return {
    port,
    origin: `http://127.0.0.1:${String(port)}`,
    close: () => {
      void thread.terminate();
    },
  };
};

const runtimeRecord = (port: number, pid = process.pid) => ({
  version: 1 as const,
  sshRuntimeProtocolVersion: SSH_RUNTIME_PROTOCOL_VERSION,
  orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
  instanceId,
  pid,
  host: "127.0.0.1",
  port,
  origin: `http://127.0.0.1:${String(port)}`,
  startedAt: "2026-01-01T00:00:00.000Z",
  serverVersion: version,
});

describe("human-mode failure reporting", () => {
  it("reports a handler failure as one message without a source stack trace", async () => {
    const result = await runCli(["theme", "set", "nope"]);
    expect(result._tag).toBe("Failure");
    const reported = failureTexts(result).join("\n");
    expect(reported).toContain('No theme named "nope".');
    expect(reported).not.toMatch(stackTrace);
  });

  it("fails a whole command run on stderr, with nothing on stdout", () => {
    const home = scratch("home");
    const result = runNtpo(["theme", "set", "nope"], {
      HOME: home,
      NTPO_HOME: NodePath.join(home, "ntpo"),
    });
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 1,
      stdout: "",
    });
    expect(result.stderr).toContain('No theme named "nope".');
    expect(result.stderr).not.toMatch(stackTrace);
  });

  it("prints a pairing URL on stdout and keeps its credential out of the failure value", async () => {
    const directory = scratch("pair");
    const baseDir = NodePath.join(directory, "base");
    const home = NodePath.join(directory, "home");
    NodeFS.mkdirSync(baseDir, { recursive: true });
    NodeFS.mkdirSync(home, { recursive: true });
    const server = await startDescriptorServer(false);
    try {
      // oxlint-disable-next-line ntpo/no-manual-effect-runtime-in-tests -- Writes the child process's fixture state before the CLI reads it.
      await Effect.runPromise(
        persistServerRuntimeState({
          path: NodePath.join(baseDir, "userdata", "server-runtime.json"),
          state: runtimeRecord(server.port),
        }).pipe(Effect.provide(NodeServices.layer)),
      );
      const child = runNtpo(["pair", "--base-dir", baseDir], {
        HOME: home,
        NTPO_HOME: NodePath.join(home, "ntpo"),
      });
      expect({ status: child.status, stderr: child.stderr }).toEqual({ status: 0, stderr: "" });
      const printed = child.stdout.match(/pair#token=([A-Z2-9]{12})/u)?.[1];
      expect(printed).toBeDefined();
      NodeFS.rmSync(NodePath.join(baseDir, "userdata", "server-runtime.json"));
      const reported = failureTexts(await runCli(["pair", "--base-dir", baseDir])).join("\n");
      expect(reported).toContain("No running ntpo server found");
      expect(reported).not.toContain(String(printed));
      expect(reported).not.toMatch(/[A-Z2-9]{12}/u);
      expect(reported).not.toMatch(stackTrace);
    } finally {
      server.close();
    }
  });
});

describe("SSH helper data lines", () => {
  it("stay on stdout with a clean stderr, for the host script that parses them", () => {
    const files = scratch("ssh");
    const runtimeFile = NodePath.join(files, "runtime.json");
    const portFile = NodePath.join(files, "port");
    const pidFile = NodePath.join(files, "pid");
    const cases: ReadonlyArray<{
      readonly subcommand: string;
      readonly args: ReadonlyArray<string>;
      readonly stdout: string | RegExp;
      readonly status: number;
    }> = [
      {
        subcommand: "capabilities",
        args: [],
        stdout: /^caps v1 facts wait-ready-report\n$/u,
        status: 0,
      },
      {
        subcommand: "protocol",
        args: ["--shell"],
        stdout: new RegExp(
          `^${versionToken} ${String(SSH_RUNTIME_PROTOCOL_VERSION)} ${String(ORCHESTRATION_PROTOCOL_VERSION)} 0 0\n$`,
          "u",
        ),
        status: 0,
      },
      {
        subcommand: "runtime-manifest",
        args: ["--shell"],
        stdout: `${version} ${String(SSH_RUNTIME_PROTOCOL_VERSION)} ${String(
          ORCHESTRATION_PROTOCOL_VERSION,
        )} 0 has\n`,
        status: 0,
      },
      { subcommand: "commit-time", args: [], stdout: /^(?:\d+\n|)$/u, status: 1 },
      {
        subcommand: "compare-version",
        args: ["1.0.0", "1.0.0"],
        stdout: /^equal\n$/u,
        status: 0,
      },
      { subcommand: "compat", args: ["--port", "1"], stdout: /^unknown 0 -\n$/u, status: 1 },
      {
        subcommand: "facts",
        args: [
          "--runtime-file",
          runtimeFile,
          "--port-file",
          portFile,
          "--pid-file",
          pidFile,
          "--version",
        ],
        stdout: new RegExp(`^begin v1 facts\nversion ok ntpo v${versionToken}\nend 1\n$`, "u"),
        status: 0,
      },
      {
        subcommand: "wait-ready",
        args: [
          "1",
          "0",
          "50",
          "--report",
          "--runtime-file",
          runtimeFile,
          "--port-file",
          portFile,
          "--pid-file",
          pidFile,
        ],
        stdout: /^begin v1 wait-ready\nready fail timeout\nlive fail unavailable\nend 2\n$/u,
        status: 0,
      },
      {
        subcommand: "pick-port",
        args: [NodePath.join(files, "missing"), "47990", "50"],
        stdout: /^\d+$/u,
        status: 0,
      },
      { subcommand: "launcher-capabilities", args: [], stdout: /^script-launcher\n$/u, status: 0 },
      {
        subcommand: "drain",
        args: [
          "--port",
          "1",
          "--instance-id",
          instanceId,
          "--target-version",
          "9.9.9",
          "--grace-seconds",
          "1",
          "--token-file",
          NodePath.join(files, "no-token"),
        ],
        stdout: /^unknown\n$/u,
        status: 0,
      },
      {
        subcommand: "home-owned",
        args: [files],
        stdout: /^(?:updating\n|inspection-error\n|)$/u,
        status: 1,
      },
    ];
    for (const expected of cases) {
      const result = runHelper(expected.subcommand, expected.args);
      expect({
        subcommand: expected.subcommand,
        status: result.status,
        stderr: result.stderr,
        stdout: result.stdout,
      }).toEqual({
        subcommand: expected.subcommand,
        status: expected.status,
        stderr: "",
        stdout: expect.stringMatching(expected.stdout),
      });
    }
  });

  it("answer the live-server questions on stdout, including the drain verdict", async () => {
    const directory = scratch("live");
    const server = await startDescriptorServer(true);
    const runtimeFile = NodePath.join(directory, "runtime.json");
    const portFile = NodePath.join(directory, "port");
    const pidFile = NodePath.join(directory, "pid");
    const tokenFile = NodePath.join(directory, "control-token");
    NodeFS.writeFileSync(runtimeFile, `${JSON.stringify(runtimeRecord(server.port))}\n`);
    NodeFS.writeFileSync(portFile, String(server.port));
    NodeFS.writeFileSync(pidFile, String(process.pid));
    NodeFS.writeFileSync(tokenFile, "control-token-value\n");
    try {
      const facts = runHelper("facts", [
        "--runtime-file",
        runtimeFile,
        "--port-file",
        portFile,
        "--pid-file",
        pidFile,
        "--live",
      ]);
      expect({ subcommand: "facts", status: facts.status, stderr: facts.stderr }).toEqual({
        subcommand: "facts",
        status: 0,
        stderr: "",
      });
      expect(facts.stdout).toBe(
        `begin v1 facts\nlive ok live ${version} ${String(SSH_RUNTIME_PROTOCOL_VERSION)} ${String(
          ORCHESTRATION_PROTOCOL_VERSION,
        )} ${String(process.pid)} ${String(server.port)}\ncompat ok compatible 1 ${instanceId}\nend 2\n`,
      );

      const drain = runHelper("drain", [
        "--port",
        String(server.port),
        "--instance-id",
        instanceId,
        "--target-version",
        "9.9.9",
        "--grace-seconds",
        "1",
        "--force",
        "--token-file",
        tokenFile,
      ]);
      expect({ subcommand: "drain", status: drain.status, stderr: drain.stderr }).toEqual({
        subcommand: "drain",
        status: 0,
        stderr: "",
      });
      expect(drain.stdout).toBe("drained\n");
    } finally {
      server.close();
    }
  });

  it("keep the pairing URL on stdout, where the caller reads it", async () => {
    const directory = scratch("url");
    const baseDir = NodePath.join(directory, "base");
    const home = NodePath.join(directory, "home");
    NodeFS.mkdirSync(baseDir, { recursive: true });
    NodeFS.mkdirSync(home, { recursive: true });
    const server = await startDescriptorServer(false);
    try {
      // oxlint-disable-next-line ntpo/no-manual-effect-runtime-in-tests -- Writes the child process's fixture state before the CLI reads it.
      await Effect.runPromise(
        persistServerRuntimeState({
          path: NodePath.join(baseDir, "userdata", "server-runtime.json"),
          state: runtimeRecord(server.port),
        }).pipe(Effect.provide(NodeServices.layer)),
      );
      const result = runNtpo(["pair", "--base-dir", baseDir], {
        HOME: home,
        NTPO_HOME: NodePath.join(home, "ntpo"),
      });
      expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
      expect(result.stdout).toContain(`Pairing URL: ${server.origin}/pair#token=`);
    } finally {
      server.close();
    }
  });
});
