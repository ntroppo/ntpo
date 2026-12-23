import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { collectUint8StreamText } from "@ntpo/shared/collectStreamText";

import {
  ownRuntimeManifest,
  decodeRuntimeManifest,
  RUNTIME_MANIFEST_ARCHIVE_ENTRY,
} from "@ntpo/shared/runtimeManifest";
import { stageCliRuntimeManifest, stageCliResourceMonitor } from "./build-cli-archive.ts";

it.effect.each(["", ".exe"])("stages cached CLI monitors%s", (suffix) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-cli-monitor-" });
    const source = path.join(root, "source", "linux-x64");
    const current = `ntpo-resource-monitor${suffix}`;
    yield* fs.makeDirectory(source, { recursive: true });
    yield* fs.writeFileString(path.join(source, current), "current");
    const destination = path.join(root, "destination");
    yield* stageCliResourceMonitor(path.join(root, "source"), destination);
    const staged = path.join(destination, "linux-x64");
    assert.deepEqual(yield* fs.readDirectory(staged), [current]);
    assert.equal(yield* fs.readFileString(path.join(staged, current)), "current");
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect.each(["darwin-arm64", "linux-x64", "linux-arm64", "win32-x64", "win32-arm64"])(
  "stages a runtime manifest beside the executable for %s",
  (platform) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-cli-manifest-" });
      const contentDir = path.join(root, `ntpo-1.2.3-${platform}`);
      yield* fs.makeDirectory(contentDir);
      yield* fs.writeFileString(
        path.join(contentDir, platform.startsWith("win32") ? "ntpo.exe" : "ntpo"),
        "binary",
      );
      const input = { version: "1.2.3", commit: "abc123", commitTime: 123456 };
      yield* stageCliRuntimeManifest(contentDir, input);
      const text = yield* fs.readFileString(path.join(contentDir, RUNTIME_MANIFEST_ARCHIVE_ENTRY));
      assert.deepEqual(decodeRuntimeManifest(text), ownRuntimeManifest(input));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect.each(["absent-default", "explicit-invalid", "present"] as const)(
  "assembles CLI archives with optional monitor input: %s",
  (mode) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const repo = yield* path.fromFileUrl(new URL("..", import.meta.url));
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-cli-optional-monitor-" });
      for (const directory of ["scripts", "apps/server/dist-exe", "apps/server/dist/client", "bin"])
        yield* fs.makeDirectory(path.join(root, directory), { recursive: true });
      for (const file of [
        "package.json",
        "pnpm-workspace.yaml",
        "LICENSE",
        "apps/server/package.json",
        "scripts/build-cli-archive.ts",
      ])
        yield* fs.copyFile(path.join(repo, file), path.join(root, file));
      for (const entry of [
        "scripts/lib",
        "scripts/build-desktop-artifact.ts",
        "scripts/node_modules",
        "apps/server/node_modules",
        "patches",
      ])
        yield* fs.symlink(path.join(repo, entry), path.join(root, entry));
      // A real Linux x64 binary that asks for glibc 2.28, standing in for the executable too.
      const linuxBinary = path.join(
        repo,
        "apps/server/node_modules/node-pty/prebuilds/linux-x64/pty.node",
      );
      assert.isTrue((yield* fs.readFileString(linuxBinary)).includes("fcntl64\0"));
      yield* fs.copyFile(linuxBinary, path.join(root, "apps/server/dist-exe/ntpo-linux-x64"));
      yield* fs.writeFileString(
        path.join(root, "apps/server/dist/client/index.html"),
        "fixture client",
      );
      const installer = path.join(root, "bin/vp");
      yield* fs.writeFileString(
        installer,
        `#!${process.execPath}\nconst fs = await import('node:fs');\nif (JSON.stringify(process.argv.slice(2)) !== JSON.stringify(['install', '--prod'])) process.exit(2);\nfs.mkdirSync('node_modules/node-pty/prebuilds/linux-x64', { recursive: true });\nfs.copyFileSync(${JSON.stringify(linuxBinary)}, 'node_modules/node-pty/prebuilds/linux-x64/pty.node');\n`,
      );
      yield* fs.chmod(installer, 0o755);
      yield* fs.writeFileString(installer + ".cmd", `@"${process.execPath}" "${installer}" %*\r\n`);
      const monitor = path.join(
        root,
        "apps/server/dist/resource-monitor/linux-x64/ntpo-resource-monitor",
      );
      if (mode === "present") {
        yield* fs.makeDirectory(path.dirname(monitor), { recursive: true });
        yield* fs.writeFileString(monitor, "fixture monitor");
      }
      const output = path.join(root, "output");
      const child = yield* spawner.spawn(
        ChildProcess.make(
          process.execPath,
          [
            path.join(root, "scripts/build-cli-archive.ts"),
            "--platform",
            "linux",
            "--arch",
            "x64",
            "--version",
            "1.2.3",
            "--output-dir",
            output,
            ...(mode === "explicit-invalid"
              ? ["--resource-monitor-dir", path.join(root, "missing-monitor")]
              : []),
          ],
          {
            cwd: root,
            env: {
              ...process.env,
              PATH: `${path.join(root, "bin")}${path.sep === "\\" ? ";" : ":"}${process.env.PATH ?? ""}`,
            },
          },
        ),
      );
      const [stdout, stderr, code] = yield* Effect.all(
        [
          collectUint8StreamText({ stream: child.stdout }),
          collectUint8StreamText({ stream: child.stderr }),
          child.exitCode,
        ],
        { concurrency: "unbounded" },
      );
      const archive = path.join(output, "ntpo-1.2.3-linux-x64.tar.gz");
      if (mode === "explicit-invalid") {
        assert.notEqual(Number(code), 0);
        assert.include(stdout.text + stderr.text, "CliArchiveInputMissingError");
        assert.include(stdout.text + stderr.text, `Missing ${path.join(root, "missing-monitor")}`);
        assert.isFalse(yield* fs.exists(archive));
        return;
      }
      assert.equal(Number(code), 0, stdout.text + stderr.text);
      const extracted = path.join(root, "extracted");
      yield* fs.makeDirectory(extracted);
      const tar = yield* spawner.spawn(
        ChildProcess.make("tar", ["-xzf", archive, "-C", extracted]),
      );
      assert.equal(Number(yield* tar.exitCode), 0);
      const content = path.join(extracted, "ntpo-1.2.3-linux-x64");
      for (const binary of ["ntpo", "node_modules/node-pty/prebuilds/linux-x64/pty.node"])
        assert.isFalse(
          (yield* fs.readFileString(path.join(content, binary))).includes("fcntl64\0"),
          binary,
        );
      assert.equal(
        yield* fs.readFileString(path.join(content, "client/index.html")),
        "fixture client",
      );
      assert.equal(
        decodeRuntimeManifest(
          yield* fs.readFileString(path.join(content, RUNTIME_MANIFEST_ARCHIVE_ENTRY)),
        )?.version,
        "1.2.3",
      );
      const stagedMonitor = path.join(content, "resource-monitor/linux-x64/ntpo-resource-monitor");
      assert.equal(yield* fs.exists(stagedMonitor), mode === "present");
      if (mode === "present")
        assert.equal(yield* fs.readFileString(stagedMonitor), "fixture monitor");
      else assert.isFalse(yield* fs.exists(path.join(content, "resource-monitor")));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
