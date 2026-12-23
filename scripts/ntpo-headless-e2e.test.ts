import { expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import {
  checkDisplay,
  mergeConsoleErrors,
  settings,
  verifyProof,
  WIZARD_CLOSE_NAME,
  withPrivateDisplay,
  withWorkspace,
} from "./ntpo-headless-e2e.mjs";

const paths = { NTPO_LINUX_SANDBOX_HELPER: "/sandbox", NTPO_XVFB: "/Xvfb" };
it("closes the first-run wizard by its Korean or English close, skip or finish button", () => {
  for (const name of ["Close", "닫기", "건너뛰기", "설정 마치기"])
    expect(WIZARD_CLOSE_NAME.test(name)).toBe(true);
  for (const name of ["Close tab", "닫기 버튼", "다음", "Next"])
    expect(WIZARD_CLOSE_NAME.test(name)).toBe(false);
});
it("counts failed resource loads the renderer console never reports, and each error once", () => {
  const bounded = "http://127.0.0.1:3773/api/orchestration/threads/t/bounded";
  const failed = "Failed to load resource: the server responded with a status of 404 (Not Found)";
  const merged = mergeConsoleErrors(
    ["boom"],
    [
      { text: "boom", url: "ntpo://app/assets/index.js" },
      { text: failed, url: bounded + "?compactTurnItems=1" },
      { text: failed, url: bounded },
    ],
  );
  expect(merged).toEqual(["boom", failed + " " + bounded, failed + " " + bounded]);
  expect(() =>
    verifyProof({
      sandbox: {
        preference: true,
        disabled: false,
        renderer: { seccomp: 2, noNewPrivs: 1, filters: 2 },
        browser: { filters: 1 },
      },
      consoleErrors: merged.slice(1),
      pageErrors: [],
    }),
  ).toThrow("Unexpected renderer console or page errors");
});
it.each([":1", ":01", ":1.0", "unix:1", "localhost:1.0"])(
  "refuses the founder display %s",
  (display) => {
    expect(() => settings({ ...paths, DISPLAY: display }, ["out"])).toThrow(/:1/);
  },
);
it.each(["NTPO_XVFB", "NTPO_LINUX_SANDBOX_HELPER"] as const)(
  "requires an explicit absolute %s",
  (key) => {
    for (const value of [undefined, "", "relative"])
      expect(() => settings({ ...paths, [key]: value }, ["out"])).toThrow(key);
  },
);
it.effect("rejects sandbox-disabling arguments before launch", () =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(
      ChildProcess.make(
        process.execPath,
        [new URL("./ntpo-headless-e2e.mjs", import.meta.url).pathname, "--no-sandbox"],
        { env: paths, extendEnv: false },
      ),
    );
    const stderr = yield* Stream.mkString(Stream.decodeText(child.stderr));
    expect(yield* child.exitCode).toBe(1);
    expect(stderr).toContain("Refusing --no-sandbox");
    expect(() => settings(paths, ["out", "--no-sandbox=true"])).toThrow(/--no-sandbox/);
    expect(() => checkDisplay(":10")).not.toThrow();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("rejects an executable without setuid before creating proof or launching Electron", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const temp = yield* fs.makeTempDirectoryScoped();
    const helper = path.join(temp, "chrome-sandbox");
    const output = path.join(temp, "proof");
    yield* fs.writeFileString(helper, "");
    yield* fs.chmod(helper, 0o755);
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(
      ChildProcess.make(
        process.execPath,
        [new URL("./ntpo-headless-e2e.mjs", import.meta.url).pathname, output],
        { env: { NTPO_LINUX_SANDBOX_HELPER: helper, NTPO_XVFB: "/bin/false" }, extendEnv: false },
      ),
    );
    const error = yield* Stream.mkString(Stream.decodeText(child.stderr));
    expect(yield* child.exitCode).toBe(1);
    expect(error).toContain("root-owned setuid sandbox helper");
    expect(yield* fs.exists(output)).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "creates private homes and an X authority and removes only its workspace on failure",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const parent = yield* fs.makeTempDirectoryScoped();
      const shellHome = process.env.HOME;
      yield* fs.writeFileString(path.join(parent, "unrelated"), "keep");
      const opened = Promise.withResolvers<{ work: string; env: Record<string, string> }>();
      const finish = Promise.withResolvers<void>();
      const closed = withWorkspace((work, env) => {
        opened.resolve({ work, env });
        return finish.promise;
      }, parent);
      yield* Effect.gen(function* () {
        const { work, env } = yield* Effect.promise(() =>
          Promise.race([
            opened.promise,
            closed.then(() => {
              throw Error("Workspace closed before inspection");
            }),
          ]),
        );
        expect(process.env.HOME).toBe(shellHome);
        for (const key of ["HOME", "XDG_CONFIG_HOME", "NTPO_HOME", "XDG_RUNTIME_DIR", "TMPDIR"]) {
          const directory = env[key] ?? "";
          expect(path.dirname(directory)).toBe(work);
          expect((yield* fs.stat(directory)).mode & 0o777).toBe(0o700);
        }
        expect(env).not.toHaveProperty("DISPLAY");
        expect(env).not.toHaveProperty("SSH_AUTH_SOCK");
        expect((yield* fs.stat(env.XAUTHORITY ?? "")).mode & 0o777).toBe(0o600);
      }).pipe(
        Effect.ensuring(
          Effect.promise(async () => {
            finish.reject(new Error("launch failed"));
            await expect(closed).rejects.toThrow("launch failed");
          }),
        ),
      );
      expect(yield* fs.readDirectory(parent)).toEqual(["unrelated"]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect.each(["1", "00", "broken"])(
  "reaps its X process after refusal or capture failure (%s)",
  (number) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const work = yield* fs.makeTempDirectoryScoped();
      const executable = path.join(work, "Xvfb");
      const env = { XAUTHORITY: path.join(work, "xauth") };
      yield* fs.writeFileString(
        executable,
        [
          "echo $$ > pid",
          "printf '%s\\n' \"$@\" > args",
          "echo " + number,
          "exec /bin/sleep 60",
        ].join("\n"),
      );
      yield* fs.chmod(executable, 0o700);
      let ran = false;
      yield* Effect.promise(() =>
        expect(
          withPrivateDisplay(
            work,
            executable,
            env,
            new AbortController().signal,
            async (display) => {
              ran = true;
              expect(display).toBe(":0");
              throw new Error("capture failed");
            },
          ),
        ).rejects.toThrow(
          number === "1"
            ? /Refusing display :1/
            : number === "broken"
              ? /Invalid Xvfb/
              : /capture failed/,
        ),
      );
      expect(ran).toBe(number === "00");
      expect((yield* fs.readFileString(path.join(work, "args"))).trim().split("\n")).toEqual([
        "-displayfd",
        "1",
        "-screen",
        "0",
        "1600x1000x24",
        "-nolisten",
        "tcp",
        "-auth",
        env.XAUTHORITY,
      ]);
      const pid = Number(yield* fs.readFileString(path.join(work, "pid")));
      expect(pid).toBeGreaterThan(0);
      expect(yield* fs.exists("/proc/" + pid)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
it("fails when the private X server never starts", async () => {
  await withWorkspace(async (work: string, env: Record<string, string>) => {
    await expect(
      withPrivateDisplay(work, "/bin/false", env, new AbortController().signal, async () => {
        throw Error("unexpected capture");
      }),
    ).rejects.toThrow("Xvfb exited");
  });
});

it("requires a renderer filter beyond the browser and rejects errors even with sandbox proof", () => {
  const sandbox = {
    preference: true,
    disabled: false,
    renderer: { seccomp: 2, filters: 2, noNewPrivs: 1 },
    browser: { seccomp: 2, filters: 1 },
  };
  const proof = { sandbox, consoleErrors: [], pageErrors: [] };
  expect(() => verifyProof(proof)).not.toThrow();
  for (const override of [
    { disabled: true },
    { preference: false },
    { renderer: { ...sandbox.renderer, filters: 1 } },
    { renderer: { ...sandbox.renderer, seccomp: 0 } },
    { renderer: { ...sandbox.renderer, noNewPrivs: 0 } },
  ])
    expect(() => verifyProof({ ...proof, sandbox: { ...sandbox, ...override } })).toThrow(
      /OS sandbox/,
    );
  for (const kind of ["consoleErrors", "pageErrors"])
    expect(() => verifyProof({ ...proof, [kind]: ["unexpected"] })).toThrow(/console or page/);
});
