import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FileSystem from "effect/FileSystem";
import * as TestConsole from "effect/testing/TestConsole";
import { Command } from "effect/cli";

import { imessageCommand, readImessageFile } from "./imessage.ts";

it.layer(NodeServices.layer)("ntpo imessage command line", (it) => {
  // The handler tests cannot see flag parsing; the default ceiling must be reachable without flags.
  it.effect("enable without --full-access keeps the approval-required ceiling", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-imessage-cli-test-" });
      yield* Command.runWith(imessageCommand, { version: "0.0.0" })([
        "enable",
        "--base-dir",
        baseDir,
        "--allow",
        "+15550000000",
      ]).pipe(
        Effect.provideService(HostProcess.Environment, {}),
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} }))),
      );
      const settings = yield* Effect.promise(() => readImessageFile(baseDir + "/userdata"));
      expect(settings?.enabled).toBe(true);
      expect(settings?.owner.runtimeModeCeiling).toBe("approval-required");
    }),
  );

  it.effect("help describes every subcommand, flag and argument", () =>
    Effect.gen(function* () {
      const help = (args: ReadonlyArray<string>) =>
        Command.runWith(imessageCommand, { version: "0.0.0" })([...args, "--help"]).pipe(
          Effect.andThen(TestConsole.logLines),
          Effect.map((lines) => lines.join("\n")),
          Effect.provide(Layer.fresh(TestConsole.layer)),
        );
      const described = (text: string, name: string) =>
        expect(text, name).toMatch(new RegExp(`^ +${name}( [a-z]+)? {2,}\\S`, "m"));
      const root = yield* help([]);
      for (const name of ["enable", "disable", "status", "link-code", "unlink"])
        described(root, name);
      const enable = yield* help(["enable"]);
      for (const name of ["--allow", "--own", "--full-access"]) described(enable, name);
      described(yield* help(["link-code"]), "--ttl");
      described(yield* help(["unlink"]), "handle");
    }),
  );
});
