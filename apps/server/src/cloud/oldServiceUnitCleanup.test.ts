import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as ProcessRunner from "../processRunner.ts";
import { cleanupOldServiceUnits } from "./oldServiceUnitCleanup.ts";

interface Scenario {
  readonly platform?: NodeJS.Platform;
  readonly env?: Record<string, string>;
  readonly failing?: (command: string) => "exit" | "spawn" | undefined;
}

const makeFixture = Effect.fn("test.make_old_unit_cleanup_fixture")(function* (
  scenario: Scenario = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-old-unit-cleanup-" });
  const baseDir = path.join(home, ".ntpo");
  const unitDir = path.join(home, "manager-config", "systemd", "user");
  const agentsDir = path.join(home, "Library", "LaunchAgents");
  const platform = scenario.platform ?? "linux";
  const commands: string[] = [];
  const runner = ProcessRunner.ProcessRunner.of({
    run: (input) =>
      Effect.suspend(() => {
        const command = `${input.command} ${input.args.join(" ")}`;
        if (input.command !== "busctl") commands.push(command);
        const failure = scenario.failing?.(command);
        if (failure === "spawn") {
          return Effect.fail(
            new ProcessRunner.ProcessSpawnError({
              command: input.command,
              argumentCount: input.args.length,
              cause: new Error("spawn failed"),
            }),
          );
        }
        return Effect.succeed({
          stdout:
            input.command === "busctl"
              ? JSON.stringify({ type: "as", data: [`${unitDir}.control`, unitDir] })
              : "",
          stderr: "",
          code: ChildProcessSpawner.ExitCode(failure === "exit" ? 1 : 0),
          timedOut: false,
          stdoutTruncated: false,
          stderrTruncated: false,
          stdoutInvalidUtf8: false,
          stderrInvalidUtf8: false,
        });
      }),
  });
  const systemdUnit = (servedBaseDir: string, unitFile: string) =>
    [
      "[Unit]",
      "Description=ntpo server",
      "",
      "[Service]",
      `Environment=NTPO_HOME=${servedBaseDir}`,
      `Environment=NTPO_BOOT_SERVICE_UNIT=${unitFile}`,
      `ExecStart=${servedBaseDir}/runtime/ntpo/versions/0.9.0/ntpo __service-launcher`,
      "",
    ].join("\n");
  const plist = (servedBaseDir: string, label: string) =>
    [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<plist version="1.0">`,
      `<dict>`,
      `  <key>Label</key>`,
      `  <string>${label}</string>`,
      `  <key>ProgramArguments</key>`,
      `  <array>`,
      `    <string>${servedBaseDir}/runtime/ntpo/versions/0.9.0/ntpo</string>`,
      `    <string>__service-launcher</string>`,
      `  </array>`,
      `  <key>EnvironmentVariables</key>`,
      `  <dict>`,
      `    <key>NTPO_HOME</key>`,
      `    <string>${servedBaseDir}</string>`,
      `  </dict>`,
      `</dict>`,
      `</plist>`,
      ``,
    ].join("\n");
  const writeUnit = Effect.fn("test.write_old_unit")(function* (
    unitFile: string,
    contents: string,
  ) {
    const unitPath = path.join(unitDir, unitFile);
    yield* fs.makeDirectory(unitDir, { recursive: true });
    yield* fs.writeFileString(unitPath, contents);
    return unitPath;
  });
  const writePlist = Effect.fn("test.write_old_plist")(function* (label: string, contents: string) {
    const plistPath = path.join(agentsDir, `${label}.plist`);
    yield* fs.makeDirectory(agentsDir, { recursive: true });
    yield* fs.writeFileString(plistPath, contents);
    return plistPath;
  });
  const cleanup = cleanupOldServiceUnits({ baseDir }).pipe(
    Effect.provideService(ProcessRunner.ProcessRunner, runner),
    Effect.provideService(HostProcess.Platform, platform),
    Effect.provideService(HostProcess.UserId, 501),
    Effect.provideService(HostProcess.HomeDirectory, home),
    Effect.provide(
      ConfigProvider.layer(
        ConfigProvider.fromEnv({
          env: { HOME: home, XDG_RUNTIME_DIR: "/run/user/501", ...scenario.env },
        }),
      ),
    ),
  );
  return {
    fs,
    path,
    home,
    baseDir,
    unitDir,
    commands,
    cleanup,
    systemdUnit,
    plist,
    writeUnit,
    writePlist,
  };
});

it.layer(NodeServices.layer)("old service unit cleanup", (it) => {
  it.effect("removes this home's upstream-era t3code.service", () =>
    Effect.gen(function* () {
      const fixture = yield* makeFixture();
      const unitPath = yield* fixture.writeUnit(
        "t3code.service",
        fixture.systemdUnit(fixture.baseDir, "t3code.service"),
      );

      const removed = yield* fixture.cleanup;

      expect(removed.map((unit) => unit.unitPath)).toEqual([unitPath]);
      expect(yield* fixture.fs.exists(unitPath)).toBe(false);
      expect(fixture.commands).toEqual([
        "systemctl --user disable --now t3code.service",
        "systemctl --user daemon-reload",
        "systemctl --user reset-failed t3code.service",
      ]);
    }),
  );

  it.effect("leaves a unit that serves another home alone", () =>
    Effect.gen(function* () {
      const fixture = yield* makeFixture();
      const contents = fixture.systemdUnit("/home/someone-else/.ntpo", "t3code.service");
      const unitPath = yield* fixture.writeUnit("t3code.service", contents);

      expect(yield* fixture.cleanup).toEqual([]);
      expect(yield* fixture.fs.readFileString(unitPath)).toBe(contents);
      expect(fixture.commands).toEqual([]);
    }),
  );

  it.effect("leaves a unit that does not run the service launcher alone", () =>
    Effect.gen(function* () {
      const fixture = yield* makeFixture();
      const contents = fixture
        .systemdUnit(fixture.baseDir, "t3code.service")
        .replace(" __service-launcher", " serve");
      const unitPath = yield* fixture.writeUnit("t3code.service", contents);

      expect(yield* fixture.cleanup).toEqual([]);
      expect(yield* fixture.fs.readFileString(unitPath)).toBe(contents);
      expect(fixture.commands).toEqual([]);
    }),
  );

  it.effect("leaves a symlinked unit alone", () =>
    Effect.gen(function* () {
      const fixture = yield* makeFixture();
      const target = fixture.path.join(fixture.home, "dotfiles", "t3code.service");
      yield* fixture.fs.makeDirectory(fixture.path.dirname(target), { recursive: true });
      yield* fixture.fs.writeFileString(
        target,
        fixture.systemdUnit(fixture.baseDir, "t3code.service"),
      );
      yield* fixture.fs.makeDirectory(fixture.unitDir, { recursive: true });
      const unitPath = fixture.path.join(fixture.unitDir, "t3code.service");
      yield* fixture.fs.symlink(target, unitPath);

      expect(yield* fixture.cleanup).toEqual([]);
      expect(yield* fixture.fs.readLink(unitPath)).toBe(target);
      expect(yield* fixture.fs.exists(target)).toBe(true);
      expect(fixture.commands).toEqual([]);
    }),
  );

  it.effect.each(["NTPO_BOOT_SERVICE_UNIT"])(
    "leaves the unit this process runs inside alone ($0)",
    (name) =>
      Effect.gen(function* () {
        const fixture = yield* makeFixture({ env: { [name]: "t3code.service" } });
        const unitPath = yield* fixture.writeUnit(
          "t3code.service",
          fixture.systemdUnit(fixture.baseDir, "t3code.service"),
        );

        expect(yield* fixture.cleanup).toEqual([]);
        expect(yield* fixture.fs.exists(unitPath)).toBe(true);
        expect(fixture.commands).toEqual([]);
      }),
  );

  it.effect("does nothing on a second run", () =>
    Effect.gen(function* () {
      const fixture = yield* makeFixture();
      yield* fixture.writeUnit(
        "t3code.service",
        fixture.systemdUnit(fixture.baseDir, "t3code.service"),
      );
      expect(yield* fixture.cleanup).toHaveLength(1);
      fixture.commands.length = 0;

      expect(yield* fixture.cleanup).toEqual([]);
      expect(fixture.commands).toEqual([]);
    }),
  );

  it.effect("boots out and removes this home's launch agent on macOS", () =>
    Effect.gen(function* () {
      const fixture = yield* makeFixture({ platform: "darwin" });
      const plistPath = yield* fixture.writePlist(
        "com.t3tools.t3code.service",
        fixture.plist(fixture.baseDir, "com.t3tools.t3code.service"),
      );

      const removed = yield* fixture.cleanup;

      expect(removed.map((unit) => unit.unitPath)).toEqual([
        fixture.path.join(
          fixture.home,
          "Library",
          "LaunchAgents",
          "com.t3tools.t3code.service.plist",
        ),
      ]);
      expect(yield* fixture.fs.exists(plistPath)).toBe(false);
      expect(fixture.commands).toEqual(["launchctl bootout gui/501/com.t3tools.t3code.service"]);
    }),
  );

  it.effect("still removes the unit when systemctl fails, without failing", () =>
    Effect.gen(function* () {
      const fixture = yield* makeFixture({
        failing: (command) =>
          command === "systemctl --user daemon-reload"
            ? "spawn"
            : command.startsWith("systemctl ")
              ? "exit"
              : undefined,
      });
      const unitPath = yield* fixture.writeUnit(
        "t3code.service",
        fixture.systemdUnit(fixture.baseDir, "t3code.service"),
      );

      const removed = yield* fixture.cleanup;

      expect(removed.map((unit) => unit.unitPath)).toEqual([unitPath]);
      expect(yield* fixture.fs.exists(unitPath)).toBe(false);
      expect(fixture.commands).toEqual([
        "systemctl --user disable --now t3code.service",
        "systemctl --user daemon-reload",
        "systemctl --user reset-failed t3code.service",
      ]);
    }),
  );

  it.effect("does nothing on other platforms", () =>
    Effect.gen(function* () {
      const fixture = yield* makeFixture({ platform: "win32" });
      yield* fixture.writeUnit(
        "t3code.service",
        fixture.systemdUnit(fixture.baseDir, "t3code.service"),
      );

      expect(yield* fixture.cleanup).toEqual([]);
      expect(fixture.commands).toEqual([]);
    }),
  );
});
