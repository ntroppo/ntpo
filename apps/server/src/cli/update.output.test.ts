import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as NetService from "@ntpo/shared/Net";
import {
  NTPO_RELEASE_REPOSITORY_ENV,
  RELEASE_CHECKSUMS_ASSET,
  releaseArchiveAssetName,
} from "@ntpo/shared/releaseAssets";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Runtime from "effect/Runtime";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as TestConsole from "effect/testing/TestConsole";

import { runCliWithArgs } from "../binCli.ts";
import * as ProcessRunner from "../processRunner.ts";
import { ReleaseChannelCredentials } from "../releaseUpdate/ReleaseChannelCredentials.ts";
import * as UpdateChannel from "./updateChannel.ts";

const api = "https://api.example.test";
const repository = "ntpo-test/releases";

const channelFor = (version: string, archiveStatus: number) => {
  const archive = releaseArchiveAssetName(version, "linux-x64");
  return UpdateChannel.testChannelLayer({
    client: HttpClient.make((request) =>
      Effect.sync(() => {
        const send = (response: Response) => HttpClientResponse.fromWeb(request, response);
        if (request.url.includes("/releases?")) {
          return send(
            new Response(
              JSON.stringify([
                {
                  tag_name: `v${version}`,
                  draft: false,
                  published_at: "2026-10-01T00:00:00Z",
                  assets: [archive, RELEASE_CHECKSUMS_ASSET].map((name, index) => ({
                    name,
                    url: `${api}/repos/${repository}/releases/assets/${index + 1}`,
                  })),
                },
              ]),
            ),
          );
        }
        if (new URL(request.url).pathname.endsWith("/assets/2")) {
          return send(new Response(`${"0".repeat(64)}  ${archive}\n`));
        }
        return send(new Response("unavailable", { status: archiveStatus }));
      }),
    ),
    runner: ProcessRunner.ProcessRunner.of({ run: () => Effect.die("unexpected run") }),
    credentials: ReleaseChannelCredentials.of({
      token: () => Effect.succeed(Redacted.make("test-token")),
    }),
    apiBaseUrl: api,
    platform: "linux",
    arch: "x64",
    environment: { [NTPO_RELEASE_REPOSITORY_ENV]: repository, GH_TOKEN: "test-token" },
  });
};

const runFailingUpdate = Effect.fn("test.runFailingUpdate")(
  function* (input: {
    readonly version: string;
    readonly archiveStatus: number;
    readonly args: (baseDir: string) => ReadonlyArray<string>;
    readonly corruptRuntimeState: boolean;
  }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-output-" });
    if (input.corruptRuntimeState) {
      yield* fs.makeDirectory(path.join(baseDir, "userdata"), { recursive: true });
      yield* fs.writeFileString(path.join(baseDir, "userdata", "server-runtime.json"), "{not json");
    }
    const exit = yield* runCliWithArgs(input.args(baseDir)).pipe(
      Effect.provideService(
        UpdateChannel.TestCommandChannelLayer,
        channelFor(input.version, input.archiveStatus),
      ),
      Effect.scoped,
      Effect.exit,
    );
    const exitCodes: Array<number> = [];
    Runtime.defaultTeardown(exit, (code) => exitCodes.push(code));
    return {
      exitCodes,
      stdout: (yield* TestConsole.logLines).map(String),
      stderr: (yield* TestConsole.errorLines).map(String),
    };
  },
  Effect.scoped,
  Effect.provide(Layer.fresh(TestConsole.layer)),
);

const nonInteractiveStdin = () => {
  const tty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: false });
  return {
    [Symbol.dispose]() {
      if (tty) Object.defineProperty(process.stdin, "isTTY", tty);
      else Reflect.deleteProperty(process.stdin, "isTTY");
    },
  };
};

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer))(
  "ntpo update failure output",
  (it) => {
    it.effect.each([
      {
        failure: "a refused downgrade",
        version: "0.0.1",
        archiveStatus: 200,
        args: (baseDir: string) => ["update", "0.0.1", "--base-dir", baseDir],
      },
      {
        failure: "a failed archive download",
        version: "9.9.9",
        archiveStatus: 500,
        args: (baseDir: string) => ["update", "9.9.9", "--base-dir", baseDir, "--yes"],
      },
    ])(
      "writes the runtime state warning to stderr, not stdout, on $failure",
      ({ version, archiveStatus, args }) =>
        Effect.gen(function* () {
          const output = yield* runFailingUpdate({
            version,
            archiveStatus,
            args,
            corruptRuntimeState: true,
          });
          assert.deepEqual(output.exitCodes, [1]);
          assert.deepEqual(output.stdout, []);
          assert.match(output.stderr.join("\n"), /Failed to decode server runtime state/);
        }),
    );

    it.effect("writes the preview notice to stderr, not stdout, when it refuses a preview", () =>
      Effect.gen(function* () {
        using _stdin = nonInteractiveStdin();
        const preview = "9.9.9-preview.20261001.1";
        const output = yield* runFailingUpdate({
          version: preview,
          archiveStatus: 200,
          args: (baseDir) => ["update", preview, "--channel", "preview", "--base-dir", baseDir],
          corruptRuntimeState: false,
        });
        assert.deepEqual(output.exitCodes, [1]);
        assert.deepEqual(output.stdout, []);
        assert.match(output.stderr.join("\n"), /is a preview build\./);
      }),
    );
  },
);
