import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as NetService from "@ntpo/shared/Net";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { Command } from "effect/cli";
import * as CliError from "effect/cli/CliError";
import * as TestConsole from "effect/testing/TestConsole";

import { cli } from "../binCli.ts";

const layer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  NetService.layer,
  TestConsole.layer,
);
const runCli = (args: ReadonlyArray<string>) => Command.runWith(cli, { version: "0.0.0" })(args);

const helpOf = (args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    yield* runCli([...args, "--help"]);
    return (yield* TestConsole.logLines).join("\n");
  });

describe("ntpo auth", () => {
  it.effect.each([
    { group: "pairing", message: "No active pairing credential found for does-not-exist." },
    { group: "session", message: "No active session found for does-not-exist." },
    { group: "client", message: "No active session found for does-not-exist." },
  ])("$group revoke fails with a non-zero exit when the id is not active", ({ group, message }) =>
    Effect.gen(function* () {
      const exit = yield* runCli([
        "auth",
        group,
        "revoke",
        "does-not-exist",
        "--base-dir",
        yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped()),
      ]).pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(exit), "revoking an id that is not active succeeded");
      if (Exit.isSuccess(exit)) return;
      const failure = Cause.squash(exit.cause);
      assert.instanceOf(failure, CliError.UserError);
      assert.include(failure.message, message);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("pairing revoke --json prints the revoked id as JSON on stdout", () =>
    Effect.gen(function* () {
      const baseDir = yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped());
      yield* runCli(["auth", "pairing", "create", "--json", "--base-dir", baseDir]);
      const issued = JSON.parse(String((yield* TestConsole.logLines).at(-1))) as { id: string };
      const before = (yield* TestConsole.logLines).length;
      yield* runCli(["auth", "pairing", "revoke", issued.id, "--json", "--base-dir", baseDir]);
      const printed = (yield* TestConsole.logLines).slice(before);
      assert.deepEqual(printed.map(String), [
        `${JSON.stringify({ id: issued.id, revoked: true }, null, 2)}\n`,
      ]);
      assert.deepEqual(JSON.parse(String(printed[0])), { id: issued.id, revoked: true });
      assert.deepEqual(yield* TestConsole.errorLines, []);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("pairing revoke --json of an unknown id fails with nothing on stdout", () =>
    Effect.gen(function* () {
      const baseDir = yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped());
      const exit = yield* runCli([
        "auth",
        "pairing",
        "revoke",
        "does-not-exist",
        "--json",
        "--base-dir",
        baseDir,
      ]).pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(exit), "revoking an id that is not active succeeded");
      if (Exit.isSuccess(exit)) return;
      const failure = Cause.squash(exit.cause);
      assert.instanceOf(failure, CliError.UserError);
      assert.include(failure.message, "No active pairing credential found for does-not-exist.");
      assert.deepEqual(yield* TestConsole.logLines, []);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("pairing revoke without --json keeps its sentence", () =>
    Effect.gen(function* () {
      const baseDir = yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped());
      yield* runCli(["auth", "pairing", "create", "--json", "--base-dir", baseDir]);
      const issued = JSON.parse(String((yield* TestConsole.logLines).at(-1))) as { id: string };
      const before = (yield* TestConsole.logLines).length;
      yield* runCli(["auth", "pairing", "revoke", issued.id, "--base-dir", baseDir]);
      assert.deepEqual((yield* TestConsole.logLines).slice(before).map(String), [
        `Revoked pairing credential ${issued.id}.\n`,
      ]);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("client help describes revoke as revoking an MCP client token", () =>
    Effect.gen(function* () {
      const clientHelp = yield* helpOf(["auth", "client"]);
      assert.match(clientHelp, /revoke\s+Revoke an MCP client token/u);
      assert.notInclude(clientHelp, "Revoke a session");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("session issue help describes --pen-member", () =>
    Effect.gen(function* () {
      assert.match(yield* helpOf(["auth", "session", "issue"]), /--pen-member string {2,}\S/u);
    }).pipe(Effect.provide(layer)),
  );
});
