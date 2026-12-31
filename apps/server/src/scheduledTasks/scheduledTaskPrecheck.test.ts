import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { runScheduledTaskPrecheck } from "./scheduledTaskPrecheck.ts";

const input = {
  runtimeMode: "full-access",
  cwd: process.cwd(),
  previousHash: null,
  previousOutput: null,
  trigger: "scheduled",
} as const;

it.live("normalizes line endings and includes stderr when deciding whether to skip", () =>
  Effect.gen(function* () {
    const first = yield* runScheduledTaskPrecheck({
      ...input,
      precheck: {
        command: `node -e "process.stdout.write('line\\r\\n'); console.error('warning')"`,
      },
    });
    if (first.status !== "changed") throw new Error("Expected a successful first check");
    expect(first.output).toContain("warning");
    const same = { ...input, previousHash: first.hash, previousOutput: first.output };
    expect(
      yield* runScheduledTaskPrecheck({
        ...same,
        precheck: { command: `node -e "console.log('line'); console.error('warning')"` },
      }),
    ).toEqual({ status: "no_change", hash: first.hash });
    expect(
      yield* runScheduledTaskPrecheck({
        ...same,
        precheck: { command: `node -e "console.log('line'); console.error('changed')"` },
      }),
    ).toMatchObject({ status: "changed", delta: expect.stringContaining("+ changed") });
  }),
);

it.live("bounds UTF-8 output and detects changes beyond the saved prefix", () =>
  Effect.gen(function* () {
    const command = (suffix: string) => `node -e "console.log('界'.repeat(30000) + '${suffix}')"`;
    const first = yield* runScheduledTaskPrecheck({
      ...input,
      precheck: { command: command("a") },
    });
    if (first.status !== "changed") throw new Error("Expected a successful first check");
    expect(Buffer.byteLength(first.output)).toBeLessThanOrEqual(65536);
    expect(Buffer.byteLength(first.delta)).toBeLessThanOrEqual(4096);
    expect(first.output).not.toContain("�");
    const changed = yield* runScheduledTaskPrecheck({
      ...input,
      precheck: { command: command("b") },
      previousHash: first.hash,
      previousOutput: first.output,
    });
    expect(changed).toMatchObject({
      status: "changed",
      delta: expect.stringContaining("beyond captured output"),
    });
  }),
);

it.live("rejects non-zero exits even when output matches the last success", () =>
  Effect.gen(function* () {
    const first = yield* runScheduledTaskPrecheck({
      ...input,
      precheck: { command: `node -e "console.log('error')"` },
    });
    if (first.status !== "changed") throw new Error("Expected a successful first check");
    const failed = yield* runScheduledTaskPrecheck({
      ...input,
      previousHash: first.hash,
      previousOutput: first.output,
      precheck: {
        command: `node -e "console.log('error'); process.exitCode=7"`,
      },
    });
    expect(failed).toMatchObject({
      status: "failed",
      error: expect.stringContaining("code 7"),
      outputExcerpt: first.output,
    });
  }),
);

it.live("fails on a missing working directory", () =>
  Effect.gen(function* () {
    const result = yield* runScheduledTaskPrecheck({
      ...input,
      cwd: process.cwd() + "/missing-precheck-workspace",
      precheck: { command: "echo test" },
    });
    expect(result).toMatchObject({ status: "failed", error: expect.stringContaining("precheck") });
  }),
);

it.live("times out a blocked process and reports failure", () =>
  Effect.gen(function* () {
    const result = yield* runScheduledTaskPrecheck({
      ...input,
      precheck: {
        command: `node -e "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0)"`,
        timeoutMs: 1000,
      },
    });
    expect(result).toMatchObject({
      status: "failed",
      error: expect.stringContaining("timed out after 1000 ms"),
    });
  }),
);
