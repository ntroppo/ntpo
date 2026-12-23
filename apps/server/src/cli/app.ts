// @effect-diagnostics globalTimers:off -- The Node socket client owns its response deadline and clears it on every completion path.
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Socket ownership validation needs lstat to reject symlinks.
import * as NodeFSP from "node:fs/promises";
import * as NodeNet from "node:net";
import { guardErrors } from "@ntpo/shared/errorGuards";
import * as NodeOS from "node:os";

import {
  DESKTOP_APP_ACTIVATION_PROTOCOL_VERSION,
  LocalSyncCommand,
  DesktopAppActivationErrorCode,
  DesktopAppActivationResponse,
  type DesktopAppActivationPlatform,
  type DesktopAppActivationRequest,
} from "@ntpo/contracts";
import {
  resolveDesktopAppControlAddresses,
  type DesktopAppControlAddress,
} from "@ntpo/shared/desktopAppControl";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Argument, Command, Flag } from "effect/cli";

import { expandHomePath, resolveBaseDir } from "../os-jank.ts";
import { baseDirFlag } from "./config.ts";

const CLI_RESPONSE_TIMEOUT_MS = 17_000;
const MAX_RESPONSE_BYTES = 64 * 1024;
const isDesktopAppActivationResponse = Schema.is(DesktopAppActivationResponse);

export class DesktopAppSshUnsupportedError extends Schema.TaggedError<DesktopAppSshUnsupportedError>()(
  "DesktopAppSshUnsupportedError",
  {},
) {
  override get message(): string {
    return "`ntpo app` only controls a desktop app on the same machine. It cannot run over SSH.";
  }
}

export class DesktopAppPlatformUnsupportedError extends Schema.TaggedError<DesktopAppPlatformUnsupportedError>()(
  "DesktopAppPlatformUnsupportedError",
  { platform: Schema.String },
) {
  override get message(): string {
    return `\`ntpo app\` is not supported on ${this.platform}.`;
  }
}

export class DesktopAppUnreachableError extends Schema.TaggedError<DesktopAppUnreachableError>()(
  "DesktopAppUnreachableError",
  {
    candidateAddresses: Schema.Array(Schema.String),
    requestId: Schema.String,
    workspaceRoot: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return "Could not reach the ntpo desktop app. Start or update the desktop app on this machine, then run `ntpo app` again. A running ntpo server is not enough.";
  }
}

export class DesktopAppRequestFailedError extends Schema.TaggedError<DesktopAppRequestFailedError>()(
  "DesktopAppRequestFailedError",
  {
    code: DesktopAppActivationErrorCode,
    personalSync: Schema.optionalKey(Schema.Boolean),
    requestId: Schema.String,
    workspaceRoot: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    if (this.personalSync)
      return "Personal sync could not complete. Check both desktops and run ntpo app --personal-sync status.";
    return `ntpo could not open ${this.workspaceRoot} (${this.code}).`;
  }
}

function isDesktopPlatform(platform: NodeJS.Platform): platform is DesktopAppActivationPlatform {
  return platform === "darwin" || platform === "linux" || platform === "win32";
}

async function sendDesktopAppActivationRequest(input: {
  readonly address: DesktopAppControlAddress;
  readonly fallbackAddresses?: ReadonlyArray<DesktopAppControlAddress>;
  readonly userId: number | undefined;
  readonly request: DesktopAppActivationRequest;
  readonly timeoutMs?: number;
}): Promise<DesktopAppActivationResponse> {
  if (input.address.directory !== null) {
    let stat;
    try {
      stat = await NodeFSP.lstat(input.address.directory);
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === "ENOENT" && input.fallbackAddresses?.length) {
        return sendDesktopAppActivationRequest({
          ...input,
          address: input.fallbackAddresses[0] as DesktopAppControlAddress,
          fallbackAddresses: input.fallbackAddresses.slice(1),
        });
      }
      throw cause;
    }
    if (
      !stat.isDirectory() ||
      input.userId === undefined ||
      stat.uid !== input.userId ||
      (stat.mode & 0o077) !== 0
    ) {
      throw new Error("The desktop app socket directory is not private or owned by this user.");
    }
  }
  return new Promise((resolve, reject) => {
    const socket = guardErrors(NodeNet.createConnection(input.address.address), (error) =>
      onSocketError(error),
    );
    socket.setEncoding("utf8");
    let buffer = "";
    let settled = false;
    let connected = false;

    const finish = (
      result:
        | { readonly type: "success"; readonly response: DesktopAppActivationResponse }
        | { readonly type: "failure"; readonly error: Error },
    ) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      socket.destroy();
      if (result.type === "success") resolve(result.response);
      else reject(result.error);
    };

    const timeout = setTimeout(() => {
      finish({
        type: "failure",
        error: new Error("The desktop app did not respond in time."),
      });
    }, input.timeoutMs ?? CLI_RESPONSE_TIMEOUT_MS);

    socket.once("connect", () => {
      connected = true;
      socket.write(`${JSON.stringify(input.request)}\n`);
    });
    socket.on("data", (chunk) => {
      buffer += chunk;
      if (Buffer.byteLength(buffer, "utf8") > MAX_RESPONSE_BYTES) {
        finish({ type: "failure", error: new Error("The desktop app response is too large.") });
        return;
      }
      const newline = buffer.indexOf("\n");
      if (newline === -1) return;

      let parsed: unknown;
      try {
        parsed = JSON.parse(buffer.slice(0, newline));
      } catch {
        finish({
          type: "failure",
          error: new Error("The desktop app response is not valid JSON."),
        });
        return;
      }
      if (!isDesktopAppActivationResponse(parsed)) {
        finish({ type: "failure", error: new Error("The desktop app response is invalid.") });
        return;
      }
      if (parsed.requestId !== input.request.requestId) {
        finish({
          type: "failure",
          error: new Error("The desktop app response did not match this request."),
        });
        return;
      }
      finish({ type: "success", response: parsed });
    });
    const onSocketError = (error: NodeJS.ErrnoException) => {
      if (
        !settled &&
        !connected &&
        input.fallbackAddresses?.[0] !== undefined &&
        (error.code === "ENOENT" || error.code === "ECONNREFUSED")
      ) {
        settled = true;
        clearTimeout(timeout);
        socket.destroy();
        resolve(
          sendDesktopAppActivationRequest({
            address: input.fallbackAddresses[0],
            fallbackAddresses: input.fallbackAddresses.slice(1),
            userId: input.userId,
            request: input.request,
            ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
          }),
        );
        return;
      }
      finish({ type: "failure", error });
    };
    socket.once("end", () => {
      finish({ type: "failure", error: new Error("The desktop app closed the connection.") });
    });
  });
}

const appEnvironment = Config.all({
  ntpoHome: Config.String("NTPO_HOME").pipe(Config.option, Config.map(Option.getOrUndefined)),
  sshConnection: Config.String("SSH_CONNECTION").pipe(Config.option),
  sshTty: Config.String("SSH_TTY").pipe(Config.option),
  // A thread shell's TMPDIR is private to that thread. The desktop uses the system temp directory.
  systemTemporaryDirectory: Config.String("NTPO_SYSTEM_TMPDIR").pipe(
    Config.option,
    Config.map(Option.getOrUndefined),
  ),
});

const runAppCommand = Effect.fn("cli.app")(function* (flags: {
  readonly baseDir: Option.Option<string>;
  readonly workspaceRoot: Option.Option<string>;
  readonly personalSync: Option.Option<string>;
}) {
  const environment = yield* appEnvironment;
  const hostPlatform = yield* HostProcess.Platform;
  if (Option.isSome(environment.sshConnection) || Option.isSome(environment.sshTty)) {
    return yield* new DesktopAppSshUnsupportedError({});
  }
  if (!isDesktopPlatform(hostPlatform)) {
    return yield* new DesktopAppPlatformUnsupportedError({ platform: hostPlatform });
  }

  const path = yield* Path.Path;
  const configuredBaseDir = Option.getOrUndefined(flags.baseDir) ?? environment.ntpoHome;
  const baseDir = yield* resolveBaseDir(configuredBaseDir);
  const allowDefaultSearch = Option.isNone(flags.baseDir) && !environment.ntpoHome?.trim();
  const rawWorkspaceRoot =
    Option.getOrUndefined(flags.workspaceRoot) ?? (yield* HostProcess.WorkingDirectory);
  const workspaceRoot = path.resolve(yield* expandHomePath(rawWorkspaceRoot));
  const userId = yield* HostProcess.UserId;
  const resolveAddresses = (stateDir: string) =>
    resolveDesktopAppControlAddresses({
      stateDir,
      platform: hostPlatform,
      tempDir: environment.systemTemporaryDirectory || NodeOS.tmpdir(),
      userId,
      joinPath: path.join,
    });
  const random = yield* SecureRandom.SecureRandom;
  const requestId = yield* random.uuidV4();
  const request: DesktopAppActivationRequest = Option.isSome(flags.personalSync)
    ? {
        version: DESKTOP_APP_ACTIVATION_PROTOCOL_VERSION,
        requestId,
        type: "personal-sync",
        platform: hostPlatform,
        command: flags.personalSync.value,
      }
    : {
        version: DESKTOP_APP_ACTIVATION_PROTOCOL_VERSION,
        requestId,
        type: "open-workspace",
        workspaceRoot,
        platform: hostPlatform,
      };
  const stateDirectories = allowDefaultSearch
    ? [
        path.join(baseDir, "desktop", "userdata"),
        path.join(baseDir, "userdata"),
        path.join(baseDir, "dev"),
      ]
    : [path.join(baseDir, "userdata")];
  const [address, ...fallbackAddresses] = stateDirectories.flatMap(resolveAddresses);

  const response = yield* Effect.tryPromise({
    try: async () => {
      // Windows named pipes do not have the private Unix socket directory. Bind this command
      // to a one-time file created by the local user in the desktop profile.
      const proofs: string[] = [];
      try {
        if (request.type === "personal-sync" && hostPlatform === "win32") {
          for (const dir of stateDirectories) {
            const proof = path.join(dir, "sync-" + requestId + ".request");
            try {
              await NodeFSP.writeFile(proof, request.command, { flag: "wx", mode: 0o600 });
              proofs.push(proof);
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
            }
          }
        }
        return await sendDesktopAppActivationRequest({
          address: address!,
          fallbackAddresses,
          userId,
          request,
        });
      } finally {
        await Promise.all(proofs.map((file) => NodeFSP.rm(file, { force: true })));
      }
    },
    catch: (cause) =>
      new DesktopAppUnreachableError({
        candidateAddresses: [address!, ...fallbackAddresses].map((candidate) => candidate.address),
        requestId: request.requestId,
        workspaceRoot,
        cause,
      }),
  });
  if (!response.ok) {
    return yield* new DesktopAppRequestFailedError({
      code: response.code,
      personalSync: request.type === "personal-sync",
      requestId: response.requestId,
      workspaceRoot,
      cause: response,
    });
  }

  if ("personalSync" in response) return yield* Console.log(response.personalSync);
  if (request.type === "personal-sync")
    return yield* new DesktopAppRequestFailedError({
      code: "invalid-request",
      personalSync: true,
      requestId,
      workspaceRoot,
      cause: response,
    });
  yield* Console.log(`Opened ${workspaceRoot} in ntpo.`);
});

export const appCommand = Command.make("app", {
  baseDir: baseDirFlag,
  personalSync: Flag.String("personal-sync").pipe(
    Flag.withSchema(LocalSyncCommand),
    Flag.withDescription(
      "Manage local desktop sync: status, start, join=ID, approve=CODE, remove=ID, disconnect.",
    ),
    Flag.optional,
  ),
  workspaceRoot: Argument.String("path").pipe(
    Argument.withDescription("Project directory. Default: current directory."),
    Argument.optional,
  ),
}).pipe(
  Command.withDescription("Open a project in the running ntpo desktop app."),
  Command.withHandler(runAppCommand),
);
