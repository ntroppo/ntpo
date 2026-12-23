import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { make as makeProcessRunner } from "../processRunner.ts";

export interface LoopbackSsh {
  readonly alias: string;
  readonly configFile: string;
  readonly remoteHome: string;
  readonly start: Effect.Effect<void, unknown>;
  readonly stop: Effect.Effect<void>;
}

export const loopbackSsh = Effect.fn("ResearchStudyTest.loopbackSsh")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const runner = yield* makeProcessRunner();
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-ssh-loopback-" });
  const remoteHome = dir + "/remote-home";
  yield* fs.makeDirectory(remoteHome, { mode: 0o700 });
  for (const name of ["host", "id"])
    yield* runner.run({
      command: "/usr/bin/ssh-keygen",
      args: ["-q", "-t", "ed25519", "-N", "", "-C", "ntpo-loopback", "-f", dir + "/" + name],
    });
  yield* fs.copyFile(dir + "/id.pub", dir + "/authorized_keys");
  yield* fs.chmod(dir + "/authorized_keys", 0o600);
  const user = (yield* runner.run({ command: "/usr/bin/id", args: ["-un"] })).stdout.trim();
  const port = Number(
    (yield* runner.run({
      command: "/usr/bin/python3",
      args: [
        "-I",
        "-c",
        "import socket;s=socket.socket();s.bind(('127.0.0.1',0));print(s.getsockname()[1])",
      ],
    })).stdout.trim(),
  );
  const hostKey = (yield* fs.readFileString(dir + "/host.pub")).trim();
  yield* fs.writeFileString(
    dir + "/sshd_config",
    [
      "Port " + port,
      "ListenAddress 127.0.0.1",
      "HostKey " + dir + "/host",
      "PidFile none",
      "AuthorizedKeysFile " + dir + "/authorized_keys",
      "PasswordAuthentication no",
      "KbdInteractiveAuthentication no",
      "PubkeyAuthentication yes",
      "UsePAM no",
      "StrictModes no",
      "AllowUsers " + user,
      "SetEnv HOME=" + remoteHome,
      "LogLevel INFO",
      "",
    ].join("\n"),
  );
  yield* fs.writeFileString(dir + "/known_hosts", `[127.0.0.1]:${port} ${hostKey}\n`);
  const alias = "ntpo-loopback";
  yield* fs.writeFileString(
    dir + "/ssh_config",
    [
      "Host " + alias,
      "  HostName 127.0.0.1",
      "  Port " + port,
      "  User " + user,
      "  IdentityFile " + dir + "/id",
      "  IdentitiesOnly yes",
      "  UserKnownHostsFile " + dir + "/known_hosts",
      "  GlobalKnownHostsFile /dev/null",
      "  StrictHostKeyChecking yes",
      "  BatchMode yes",
      "",
    ].join("\n"),
  );
  let current: Scope.Closeable | null = null;
  const stop = Effect.suspend(() => {
    const scope = current;
    current = null;
    return scope ? Scope.close(scope, Exit.void) : Effect.void;
  });
  const start = Effect.gen(function* () {
    yield* stop;
    const scope = yield* Scope.make();
    current = scope;
    const child = yield* spawner
      .spawn(
        ChildProcess.make("/usr/sbin/sshd", ["-D", "-e", "-f", dir + "/sshd_config"], {
          stdin: "ignore",
          stdout: "ignore",
          stderr: "pipe",
        }),
      )
      .pipe(Scope.provide(scope));
    yield* child.stderr.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.filter((line) => line.includes("Server listening")),
      Stream.runHead,
    );
  });
  yield* Effect.addFinalizer(() => stop);
  return { alias, configFile: dir + "/ssh_config", remoteHome, start, stop } satisfies LoopbackSsh;
});
