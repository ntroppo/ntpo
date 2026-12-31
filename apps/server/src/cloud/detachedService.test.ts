// @effect-diagnostics nodeBuiltinImport:off -- tests verify detached service file and process inspection helpers.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { assert, it } from "@effect/vitest";
import { guardChild } from "@ntpo/shared/errorGuards";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as Effect from "effect/Effect";
import { afterEach } from "vite-plus/test";
import {
  detachedServiceLogPath,
  detachedServiceRecordPath,
  detachedServiceTmuxName,
  detectKillUserProcesses,
  formatDetachedServiceStatus,
  getDetachedServiceStatus,
  isRecordedProcessAlive,
  readProcessStartTime,
  restartDetachedService,
  uninstallDetachedService,
} from "./detachedService.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-detached-svc-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

it("detects KillUserProcesses=yes across logind.conf and drop-ins", () => {
  assert.equal(
    detectKillUserProcesses(
      (file) => (file === "/etc/systemd/logind.conf" ? "[Login]\n#KillUserProcesses=yes\n" : null),
      () => [],
    ),
    false,
  );
  assert.equal(
    detectKillUserProcesses(
      (file) => (file === "/etc/systemd/logind.conf" ? "[Login]\nKillUserProcesses=yes\n" : null),
      () => [],
    ),
    true,
  );
  assert.equal(
    detectKillUserProcesses(
      (file) => {
        if (file === "/etc/systemd/logind.conf") return "[Login]\nKillUserProcesses=yes\n";
        if (file === "/etc/systemd/logind.conf.d/99-keep.conf") return "KillUserProcesses=no\n";
        return null;
      },
      () => ["/etc/systemd/logind.conf.d/99-keep.conf"],
    ),
    false,
  );
});

it.effect("verifies recorded process liveness with start-time guard against PID reuse", () =>
  Effect.gen(function* () {
    const platform = yield* HostProcess.Platform;
    const startTime = readProcessStartTime(process.pid, platform);
    assert.equal(isRecordedProcessAlive(process.pid, startTime, platform), true);
    if (platform === "linux") {
      assert.isNotNull(startTime);
      assert.equal(isRecordedProcessAlive(process.pid, "999999999999", platform), false);
    }
    assert.equal(isRecordedProcessAlive(999_999_999, null, platform), false);
  }),
);

it("formats detached service status for setsid and tmux bridge modes", () => {
  const setsidText = formatDetachedServiceStatus({
    installed: true,
    running: true,
    mode: "setsid",
    pid: 12345,
    installedVersion: "0.1.4",
    logPath: "/home/user/.ntpo/userdata/logs/detached-service.log",
    recordPath: "/home/user/.ntpo/userdata/detached-service.json",
    killUserProcessesWarning: true,
  });
  assert.include(setsidText, "detached (user-space daemon, no systemd/linger required)");
  assert.include(setsidText, "PID: 12345");
  assert.include(setsidText, "[kill-user-processes]");
  assert.include(setsidText, "--detached --tmux-bridge");

  const tmuxText = formatDetachedServiceStatus({
    installed: true,
    running: false,
    mode: "tmux",
    pid: 23456,
    installedVersion: "0.1.4",
    logPath: "/home/user/.ntpo/userdata/logs/detached-service.log",
    recordPath: "/home/user/.ntpo/userdata/detached-service.json",
    tmuxSession: "ntpo-svc-abcdef1234",
    killUserProcessesWarning: false,
  });
  assert.include(tmuxText, "tmux bridge: ntpo-svc-abcdef1234");
  assert.include(tmuxText, "Status: stopped");
  assert.notInclude(tmuxText, "[kill-user-processes]");
});

it("derives deterministic tmux session names per baseDir", () => {
  const a = detachedServiceTmuxName("/tmp/ntpo-a");
  const b = detachedServiceTmuxName("/tmp/ntpo-b");
  assert.match(a, /^ntpo-svc-[0-9a-f]{10}$/);
  assert.notEqual(a, b);
});

it.effect("reports not-installed cleanly and cleans up stale detached records on uninstall", () =>
  Effect.gen(function* () {
    const baseDir = makeTempDir();
    const logsDir = NodePath.join(baseDir, "userdata", "logs");
    const initial = yield* getDetachedServiceStatus({ baseDir, logsDir });
    assert.equal(initial.installed, false);
    assert.equal(initial.running, false);
    assert.equal(initial.logPath, detachedServiceLogPath(logsDir));

    // Write a stale record pointing to a non-existent PID.
    const recordPath = detachedServiceRecordPath(baseDir);
    NodeFS.mkdirSync(NodePath.dirname(recordPath), { recursive: true });
    NodeFS.writeFileSync(
      recordPath,
      JSON.stringify({
        version: 1,
        mode: "setsid",
        pid: 999_999_999,
        pidStart: "123",
        cliVersion: "0.1.4",
        entryPath: "/usr/local/bin/ntpo",
        logPath: detachedServiceLogPath(logsDir),
        baseDir,
        startedAt: "2026-12-30T00:00:00.000Z",
      }),
    );

    const stale = yield* getDetachedServiceStatus({ baseDir, logsDir });
    assert.equal(stale.installed, true);
    assert.equal(stale.running, false);

    const removed = yield* uninstallDetachedService(baseDir);
    assert.equal(removed, true);
    assert.equal(NodeFS.existsSync(recordPath), false);
    assert.equal(yield* uninstallDetachedService(baseDir), false);
  }),
);

it.effect("marks a restart only while the previous detached server stops", () =>
  Effect.gen(function* () {
    const platform = yield* HostProcess.Platform;
    const baseDir = makeTempDir();
    const logsDir = NodePath.join(baseDir, "userdata", "logs");
    const marker = NodePath.join(baseDir, "runtime", "desktop-update-restart");
    const seenAtStop = NodePath.join(baseDir, "seen-at-stop");
    const previousEntry = NodePath.join(baseDir, "previous.cjs");
    const nextEntry = NodePath.join(baseDir, "next.cjs");
    NodeFS.writeFileSync(
      previousEntry,
      `const fs = require("node:fs");
process.on("SIGTERM", () => {
  fs.writeFileSync(${JSON.stringify(seenAtStop)}, String(fs.existsSync(${JSON.stringify(marker)})));
  process.exit(0);
});
setInterval(() => {}, 1000);
process.stdout.write("ready");
`,
    );
    NodeFS.writeFileSync(nextEntry, "");

    const previous = yield* Effect.acquireRelease(
      Effect.sync(() =>
        guardChild(
          NodeChildProcess.spawn(process.execPath, [previousEntry], {
            detached: true,
            stdio: ["ignore", "pipe", "ignore"],
          }),
          () => {},
        ),
      ),
      (child) => Effect.sync(() => child.kill("SIGKILL")),
    );
    yield* Effect.promise(() => new Promise((resolve) => previous.stdout!.once("data", resolve)));
    const pid = previous.pid ?? 0;
    const recordPath = detachedServiceRecordPath(baseDir);
    NodeFS.mkdirSync(NodePath.dirname(recordPath), { recursive: true });
    NodeFS.writeFileSync(
      recordPath,
      JSON.stringify({
        version: 1,
        mode: "setsid",
        pid,
        pidStart: readProcessStartTime(pid, platform),
        cliVersion: "0.1.4",
        entryPath: previousEntry,
        logPath: detachedServiceLogPath(logsDir),
        baseDir,
        startedAt: "2026-12-30T00:00:00.000Z",
      }),
    );

    const restarted = yield* restartDetachedService({
      baseDir,
      logsDir,
      cliVersion: "0.1.5",
      entryPath: nextEntry,
    });

    assert.equal(restarted?.installedVersion, "0.1.5");
    assert.equal(NodeFS.readFileSync(seenAtStop, "utf8"), "true");
    assert.equal(NodeFS.existsSync(marker), false);
  }),
);
