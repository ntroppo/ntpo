import {
  NTPO_CONNECT_CLI_COMING_SOON_MESSAGE,
  isNtpoConnectEnabled,
} from "@ntpo/shared/ntpoConnect";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as LogLevel from "effect/LogLevel";
import * as Runtime from "effect/Runtime";
import * as Stdio from "effect/Stdio";
import { doctorCommand } from "./cli/doctor.ts";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Argument, Command } from "effect/cli";
import * as CliError from "effect/cli/CliError";
import * as CliOutput from "effect/cli/CliOutput";

import * as NetService from "@ntpo/shared/Net";
import packageJson from "../package.json" with { type: "json" };
import {
  acpMcpBridgeCommand,
  acpMcpCallCommand,
  callCommand,
  describeCommand,
} from "./cli/acpMcpBridge.ts";
import { authCommand } from "./cli/auth.ts";
import { appCommand } from "./cli/app.ts";
import { connectCommand } from "./cli/connect.ts";
import { pairCommand } from "./cli/pair.ts";
import { loginCommand, logoutCommand, whoamiCommand } from "./cli/login.ts";
import { imessageCommand } from "./cli/imessage.ts";
import { mcpCommand } from "./cli/mcp.ts";
import { hasCloudPublicConfig } from "./cloud/publicConfig.ts";
import { extendConnectionAttemptTimeout, keepOutboundFetchOnHttp1 } from "./outboundHttp.ts";
import { logLevelConfig, sharedServerCommandFlags } from "./cli/config.ts";
import { projectCommand } from "./cli/project.ts";
import { providerCommand } from "./cli/provider.ts";
import { threadCommand } from "./cli/thread.ts";
import { runDefaultServerCommand, serveCommand, startCommand } from "./cli/server.ts";
import { updateCommand } from "./cli/update.ts";
import { uninstallCommand } from "./cli/uninstall.ts";
import { runServiceLauncherCli } from "./cli/serviceLauncher.ts";
import { claudeHistoryCommand } from "./cli/claudeHistory.ts";
import { sshHelperCommand } from "./cli/sshHelper.ts";
import { serviceCommand } from "./cli/service.ts";
import { servicePreflightCommand } from "./cli/servicePreflight.ts";
import { themeCommand } from "./cli/theme.ts";
import { traceCommand } from "./cli/trace.ts";
import { triageCommand } from "./cli/triage.ts";

const layerCliRuntime = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer);

const connectComingSoonCommand = Command.make("connect", {
  command: Argument.String("command").pipe(Argument.variadic),
}).pipe(
  Command.withDescription(NTPO_CONNECT_CLI_COMING_SOON_MESSAGE),
  Command.unlisted,
  Command.withHandler(() => Console.log(NTPO_CONNECT_CLI_COMING_SOON_MESSAGE)),
);

const connectPublicConfigMissingMessage =
  "ntpo Connect commands are unavailable: this build is missing ntpo Connect public configuration.";

class ConnectPublicConfigMissingError extends CliError.UserError {
  override get message() {
    return connectPublicConfigMissingMessage;
  }
}

// With the feature on, a build without its public configuration is a build
// problem the operator must see, so this exits non-zero unlike the coming-soon stub.
const connectMissingConfigCommand = Command.make("connect", {
  command: Argument.String("command").pipe(Argument.variadic),
}).pipe(
  Command.withDescription("ntpo Connect is unavailable in builds without public configuration."),
  Command.unlisted,
  Command.withHandler(() =>
    Effect.fail(
      new CliError.ShowHelp({
        commandPath: ["ntpo", "connect"],
        errors: [new ConnectPublicConfigMissingError({ cause: connectPublicConfigMissingMessage })],
      }),
    ),
  ),
);

const selectConnectCommand = (cloudEnabled: boolean) =>
  !isNtpoConnectEnabled()
    ? connectComingSoonCommand
    : cloudEnabled
      ? connectCommand
      : connectMissingConfigCommand;

export const makeCli = ({ cloudEnabled = hasCloudPublicConfig } = {}) =>
  Command.make("ntpo", { ...sharedServerCommandFlags }).pipe(
    Command.withDescription("Run the ntpo server."),
    Command.withHandler(runDefaultServerCommand),
    Command.withSubcommands([
      Command.make("help").pipe(
        Command.withDescription("Show command help."),
        Command.withHandler(() =>
          Effect.fail(new CliError.ShowHelp({ commandPath: ["ntpo"], errors: [] })),
        ),
      ),
      acpMcpBridgeCommand,
      acpMcpCallCommand,
      callCommand,
      describeCommand,
      startCommand,
      serveCommand,
      appCommand,
      pairCommand,
      imessageCommand,
      authCommand,
      mcpCommand,
      loginCommand,
      logoutCommand,
      whoamiCommand,
      projectCommand,
      providerCommand,
      threadCommand,
      serviceCommand,
      updateCommand,
      uninstallCommand,
      // bin.ts runs the bare service invocation; this keeps flags and help working like other commands.
      Command.make("__service-launcher").pipe(
        Command.unlisted,
        // The launcher owns shutdown until its child exits; `runMain` would interrupt that shutdown.
        Command.withHandler(() => Effect.sync(() => void runServiceLauncherCli())),
      ),
      claudeHistoryCommand,
      sshHelperCommand,

      servicePreflightCommand,
      themeCommand,
      traceCommand,
      doctorCommand,
      triageCommand,
      selectConnectCommand(cloudEnabled),
    ]),
  );

export const cli = makeCli();

export const runCliWithArgs = (args: ReadonlyArray<string>, command = cli) =>
  Command.runWith(command, { version: packageJson.version })(
    !isNtpoConnectEnabled() && args[0] === "connect" ? ["connect"] : args,
  );

const reportCliFailure = Effect.fn("cli.reportFailure")(function* (cause: Cause.Cause<unknown>) {
  const error = Cause.squash(cause);
  if (Cause.hasInterruptsOnly(cause) || !Runtime.getErrorReported(error)) return;
  const formatter = yield* CliOutput.Formatter;
  yield* Console.error(formatter.formatError(new CliError.UserError({ cause: error })));
  const logLevel = yield* logLevelConfig.pipe(Effect.orElseSucceed(() => "Info" as const));
  if (LogLevel.isGreaterThanOrEqualTo("Debug", logLevel)) yield* Console.error(Cause.pretty(cause));
});

export function runCli() {
  extendConnectionAttemptTimeout();
  keepOutboundFetchOnHttp1();
  Stdio.Stdio.use(({ args }) => Effect.flatMap(args, runCliWithArgs)).pipe(
    Effect.scoped,
    Effect.provide(layerCliRuntime),
    Effect.tapCause(reportCliFailure),
    NodeRuntime.runMain({ disableErrorReporting: true }),
  );
}
