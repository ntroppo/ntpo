import { COMPUTER_USE_HELPER_NAME } from "@ntpo/shared/cuaDriverHost";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import { ReleaseVerificationError, runReleaseCommand } from "./release-verify.ts";

export type HelperDriverArch = "arm64" | "x64" | "universal";

export const stageDesktopComputerUseHelper = Effect.fn("stageDesktopComputerUseHelper")(
  function* (input: {
    readonly repoRoot: string;
    readonly arch: HelperDriverArch;
    readonly output: string;
    readonly signed: boolean;
  }) {
    if (!input.signed) return undefined;
    const path = yield* Path.Path;
    const args = [
      path.join(input.repoRoot, "scripts/build-computer-use-helper.ts"),
      "--channel",
      "stable",
      "--driver-arch",
      input.arch,
      "--output",
      input.output,
    ];
    if (process.env.NTPO_CLI_MAC_SIGN_IDENTITY)
      args.push("--identity", process.env.NTPO_CLI_MAC_SIGN_IDENTITY);
    if (process.env.APPLE_KEYCHAIN_PROFILE)
      args.push("--notary-profile", process.env.APPLE_KEYCHAIN_PROFILE);
    const result = yield* runReleaseCommand(process.execPath, args);
    if (result.exitCode !== 0)
      return yield* new ReleaseVerificationError({
        problems: [
          `ntpo Computer Use build failed (${result.exitCode}). stdout: ${result.stdout.trim()} stderr: ${result.stderr.trim()}`,
        ],
      });
    return path.join(input.output, COMPUTER_USE_HELPER_NAME + ".app");
  },
);
