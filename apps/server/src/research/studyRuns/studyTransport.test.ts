import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import { SpawnExecutableResolution } from "@ntpo/shared/shell";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { awaitFile, studyRepository } from "../ResearchStudyFlow.testkit.ts";
import {
  cancelScript,
  installScript,
  parseStatus,
  statusScript,
  type ChainSpec,
} from "./chainScript.ts";
import { preflightTarget, runOnTarget, type TransportTarget } from "./studyTransport.ts";

const local: TransportTarget = { mode: "local", sshHost: null, sshPort: null, sshConfigFile: null };
const tag = "NTPO_FEDCBA9876543210";
const spec: ChainSpec = {
  root: { kind: "absolute", path: "C:\\사용자\\Lee's 연구/research-runs" },
  runId: "sample-1",
  workspaceMode: "worktree",
  workDir: "d:\\프로젝트 폴더\\$test",
  steps: [{ index: 1, command: "set -e\r\necho metric=1\r\n" }],
  limit: 60000,
  metricKey: "metric",
};

it("keeps Windows drive paths quoted consistently for install, status and cancellation", () => {
  const script = installScript(spec, tag);
  for (const body of [script, statusScript(spec), cancelScript(spec)]) {
    assert.include(body, "R='C:/사용자/Lee'\\''s 연구/research-runs'");
  }
  assert.include(script, "SRC='d:/프로젝트 폴더/$test'");
  assert.include(script, "cd \"$W\" && git -C 'd:/프로젝트 폴더/$test' worktree remove");
  assert.include(
    installScript({ ...spec, workspaceMode: "project_cwd" }, tag),
    "cd 'd:/프로젝트 폴더/$test'",
  );
  assert.notInclude(script, "\r");
});

it("rejects relative or malformed roots and marker collisions after CRLF conversion", () => {
  for (const path of ["C:relative", "\\no-drive", "../runs", "/tmp\rpath", "D:/runs\n", "C:/\0"]) {
    assert.throws(() => statusScript({ ...spec, root: { kind: "absolute", path } }), /absolute/);
  }
  assert.throws(
    () =>
      installScript(
        {
          ...spec,
          root: { kind: "absolute", path: "/tmp" },
          steps: [{ index: 1, command: "echo hello\r\n" + tag + "\r\necho goodbye" }],
        },
        tag,
      ),
    /marker/,
  );
});

it("leaves POSIX filenames and SSH home-relative paths alone", () => {
  assert.include(
    statusScript({ ...spec, root: { kind: "absolute", path: "/mnt/file\\name" } }),
    "R='/mnt/file\\name'",
  );
  assert.include(
    statusScript({ ...spec, root: { kind: "home", relative: ".ntpo/research-runs" } }),
    "R=\"$HOME\"/'.ntpo/research-runs'",
  );
});

it.live("reports missing Git for Windows in preflight without launching a fallback shell", () =>
  Effect.gen(function* () {
    const result = yield* preflightTarget(local);
    assert.isFalse(result.ok);
    assert.include(result.error, "Git for Windows");
  }).pipe(
    Effect.provideService(HostProcess.Platform, "win32"),
    Effect.provideService(SpawnExecutableResolution, () => undefined),
    Effect.provide(NodeServices.layer),
  ),
);

const execute = Effect.fn("StudyTransportTest.execute")(function* (script: string) {
  const result = yield* runOnTarget(local, script);
  if (!result.ok) throw new Error(result.reason);
  return result.stdout;
});

it.live("counts CPU across samples and blocks the next step after an overrun", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-study-cpu-" });
    const run: ChainSpec = {
      root: { kind: "absolute", path: root },
      runId: "cpu",
      steps: [
        {
          index: 1,
          // Only the first repetition does material work.
          command: [
            'case "$NTPO_METRICS_FILE" in',
            "*.sample-1.*) i=0; while [ $i -lt 100000 ]; do i=$((i+1)); done;;",
            "esac",
            "echo metric=7",
          ].join("\n"),
        },
        { index: 2, command: "echo metric=9" },
      ],
      limit: 1,
      samples: 2,
      metricKey: "metric",
    };
    assert.include(yield* execute(installScript(run, tag)), "ntpo-install launched");
    yield* awaitFile(path.join(root, run.runId, "done"));
    const status = parseStatus(yield* execute(statusScript(run)));
    assert.isTrue(status?.done);
    assert.equal(status?.steps[1]?.code, 0);
    assert.equal(status?.steps[1]?.samplesJsonl, "metric=7\nmetric=7\n");
    assert.isAbove(status?.steps[1]?.cpuMs ?? 0, run.limit);
    assert.equal(status?.overrunAt, 2);
    assert.isNull(status?.steps[2]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live(
  "runs real local worktree and project commands under Korean paths with spaces and quotes",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { tmp, workDir, git } = yield* studyRepository;
      const root = path.join(tmp, "Lee's 실행 결과");
      const preflight = yield* preflightTarget(local);
      assert.isTrue(preflight.ok, preflight.error ?? "");
      assert.isTrue(preflight.gitAvailable);
      if (yield* HostProcess.isWindows) assert.match(preflight.platform ?? "", /^(MINGW|MSYS)/);
      for (const workspaceMode of ["worktree", "project_cwd"] as const) {
        const run: ChainSpec = {
          ...spec,
          runId: workspaceMode,
          // Even a one-millisecond reservation must reach the first declared
          // command. Preparing a Git worktree belongs to the launcher.
          limit: workspaceMode === "worktree" ? 1 : spec.limit,
          root: { kind: "absolute", path: root },
          workDir,
          workspaceMode,
          steps: [
            {
              index: 1,
              command: [
                "set -eu",
                'test "$(cat input.txt)" = original',
                'echo "$NTPO_STEP" > changed.txt',
                "node -e 'require(\"node:fs\").writeFileSync(process.env.NTPO_METRICS_FILE, JSON.stringify({value:9}))'",
                'echo "연구 완료"',
              ].join("\r\n"),
            },
          ],
        };
        assert.include(yield* execute(installScript(run, tag)), "ntpo-install launched");
        yield* awaitFile(path.join(root, run.runId, "done"));
        const status = parseStatus(yield* execute(statusScript(run)));
        assert.isTrue(status?.done);
        assert.equal(status?.steps[1]?.code, 0, status?.steps[1]?.stderr);
        assert.equal(status?.steps[1]?.stdout.trim(), "연구 완료");
        assert.equal(status?.steps[1]?.metricsJson, '{"value":9}');
        assert.equal(
          yield* fs.exists(path.join(workDir, "changed.txt")),
          workspaceMode === "project_cwd",
        );
        if (workspaceMode === "worktree")
          assert.isFalse(yield* fs.exists(path.join(root, run.runId, "work")));
        assert.equal(
          (yield* git("worktree", "list", "--porcelain")).match(/^worktree /gmu)?.length,
          1,
        );
      }
    }).pipe(Effect.provide(NodeServices.layer)),
);
