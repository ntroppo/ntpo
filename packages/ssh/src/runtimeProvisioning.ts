import { existingOnly, existingOnlyError } from "./existingOnly.ts";
import type { DesktopSshEnvironmentTarget } from "@ntpo/contracts";
import {
  cliArchiveFileName,
  cliArchivePlatformKey,
  RELEASE_DOWNLOADS_DISABLED_MESSAGE,
} from "@ntpo/shared/cliRelease";
import { compareRuntimeBuilds } from "@ntpo/shared/semver";
import { compareHostRuntimeBuilds } from "./hostRuntimeOrder.ts";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as SshAuth from "./auth.ts";
import { readLocalRuntimeArchive } from "./runtimeArchive.ts";
import { readBundledOfficeFonts, runtimeArchiveUploadScript } from "./runtimeOfficeFonts.ts";
import {
  annotateOptionalSpan,
  decodeRemoteJsonOutput,
  isNodeScriptRunner,
  matchesSignals,
  compatibleRuntimeUpdateBlocked,
  liveRuntimeBlocksUpdate,
  notifyRuntimePhase,
  REMOTE_ARCHIVE_LAUNCH_TIMEOUT_MS,
  requestedRuntime,
  sshTargetLogFields,
  type PreparedRemoteRuntime,
  type RemoteNtpoRunnerOptions,
  type SshRuntimeProgressCallback,
} from "./remoteRuntime.ts";
import { runSshCommand, targetConnectionKey } from "./command.ts";
import { SshLaunchError } from "./errors.ts";
import { SshPreparationAdmission } from "./preparationAdmission.ts";
import { buildRemoteRuntimeProbeScript, decodeRemoteRuntimeProbe } from "./runtimeProbe.ts";
import { NATIVE_WINDOWS, nativeWindowsAfter, prepareWindowsRuntime } from "./runtimeWindows.ts";
import {
  archiveFailure,
  archiveSupplyError,
  archiveUnavailableText,
  missAction,
  runtimePreparationError,
} from "./runtimePreparationErrors.ts";
import {
  REMOTE_HOST_FETCH_FUNCTION,
  remoteUploadCommand,
  replaceRunnerAcquisitionBlock,
} from "./runtimeInstallScripts.ts";

/**
 * Provisioning code that embeds the upstream-shaped runner script. tunnel.ts owns that builder and
 * passes it in, so this module never imports tunnel.ts.
 */
export function makeRuntimeProvisioning(
  buildRemoteNtpoRunnerScript: (input?: RemoteNtpoRunnerOptions) => string,
) {
  function buildRemoteNtpoUploadInstallerScript(
    input: RemoteNtpoRunnerOptions,
    sha256: string,
  ): string {
    if (
      isNodeScriptRunner(input) ||
      !input.archiveVersion?.trim() ||
      !/^[0-9a-f]{64}$/iu.test(sha256)
    ) {
      throw new SshLaunchError({
        message: "Upload requires an archive version and SHA256 digest.",
        stdout: "",
      });
    }
    return replaceRunnerAcquisitionBlock(
      buildRemoteNtpoRunnerScript(input),
      () =>
        '  cp "$NTPO_SSH_UPLOADED_ARCHIVE" "$NTPO_STAGING/$NTPO_ARCHIVE"\n' +
        `  NTPO_EXPECTED='${sha256.toLowerCase()}'\n`,
    );
  }

  function buildRemoteHostDownloadScript(input: RemoteNtpoRunnerOptions): string {
    if (isNodeScriptRunner(input) || !input.archiveVersion?.trim()) {
      throw new SshLaunchError({
        message: "Host download requires an archive version.",
        stdout: "",
      });
    }
    return (
      "set -- --version\n" +
      replaceRunnerAcquisitionBlock(
        buildRemoteNtpoRunnerScript(input),
        (block) =>
          REMOTE_HOST_FETCH_FUNCTION + block.replaceAll('  ntpo_fetch "', '  ntpo_host_fetch "'),
      )
    );
  }

  function buildRemoteUploadScript(
    input: RemoteNtpoRunnerOptions,
    sha256: string,
    fonts?: { readonly archiveBytes: number; readonly sha256: string },
  ): string {
    const { archiveSource, ...runner } = input;
    const installer = buildRemoteNtpoUploadInstallerScript(runner, sha256);
    return runtimeArchiveUploadScript(installer, archiveSource, fonts);
  }

  // oxlint-disable-next-line ntpo/prefer-effect-fn -- moved unchanged from tunnel.ts (rule backlog); Effect.fn would move the "ssh.prepareRemoteRuntime" span inside the error mapping below.
  const prepareRemoteRuntime = (
    target: DesktopSshEnvironmentTarget,
    authOptions: SshAuth.SshAuthOptions,
    runner?: RemoteNtpoRunnerOptions,
    stateKey?: string,
    owningLaunch = false,
    onPhase?: SshRuntimeProgressCallback,
    observedProbe?: string,
  ) =>
    Effect.gen(function* () {
      let exact = requestedRuntime(runner);
      if (isNodeScriptRunner(runner)) {
        if (existingOnly(runner)) return yield* existingOnlyError(target.alias);
        yield* Effect.try({
          try: () => buildRemoteNtpoRunnerScript(runner),
          catch: runtimePreparationError,
        });
        return exact;
      }
      const directory = runner?.archiveDirectory?.trim() ?? "";
      const bundleDirectory = runner?.bundledArchiveDirectory?.trim() ?? "";
      const mirror = runner?.releaseBaseUrl?.trim() ?? "";
      // Observe a compatible installed runtime before any acquisition, including mirrors.
      const version = runner?.archiveVersion?.trim() ?? "";
      if (existingOnly(runner) && version === "") return yield* existingOnlyError(target.alias);
      yield* Effect.annotateCurrentSpan({
        "ssh.target": target.alias,
        "ntpo.runtime.version": version,
      });
      yield* Effect.try({
        try: () => buildRemoteNtpoRunnerScript(runner),
        catch: runtimePreparationError,
      });
      notifyRuntimePhase(target, "checking", onPhase);
      const result =
        observedProbe === undefined
          ? yield* runSshCommand(target, {
              ...authOptions,
              remoteCommandArgs: ["sh", "-l", "-s"],
              stdin: buildRemoteRuntimeProbeScript(
                version,
                stateKey,
                runner?.keepExistingRunner ?? false,
                false,
                runner?.ownRuntimeVersion,
                false,
                owningLaunch,
              ),
            }).pipe(
              // Native Windows has no sh to start; it is prepared without one.
              Effect.catchTags({ SshCommandError: nativeWindowsAfter(target, authOptions) }),
              Effect.mapError(runtimePreparationError),
            )
          : { stdout: observedProbe };
      if (result === NATIVE_WINDOWS)
        return yield* prepareWindowsRuntime(target, authOptions, runner, onPhase);
      const probe = yield* decodeRemoteJsonOutput(result.stdout, decodeRemoteRuntimeProbe).pipe(
        Effect.mapError(runtimePreparationError),
      );
      exact = { ...exact, hostPlatform: probe.platform };
      // Every replace, refresh, and upgrade below needs a proven order; `undefined` means none,
      // and then the host keeps what it runs or has installed (see `compareRuntimeBuilds`).
      const requestedBuild = { version, commitTime: runner?.archiveCommitTime };
      const liveOrder =
        probe.liveVersion === undefined
          ? undefined
          : compareRuntimeBuilds(
              { version: probe.liveVersion, commitTime: probe.liveCommitTime },
              requestedBuild,
            );
      const retainedOrder =
        probe.retainedVersion === undefined
          ? undefined
          : compareHostRuntimeBuilds(
              { version: probe.retainedVersion, commitTime: probe.retainedCommitTime },
              requestedBuild,
            );
      const liveCompatible =
        probe.liveVersion !== undefined &&
        probe.liveSignals !== undefined &&
        probe.liveBinarySignals !== undefined &&
        probe.liveSignals.serverVersion === probe.liveVersion &&
        probe.liveBinarySignals.serverVersion === probe.liveVersion &&
        matchesSignals(probe.liveSignals, version) &&
        matchesSignals(probe.liveBinarySignals, version);
      if (
        !existingOnly(runner) &&
        owningLaunch &&
        probe.liveVersion !== undefined &&
        !liveCompatible &&
        liveOrder !== undefined &&
        liveOrder > 0
      ) {
        return yield* new SshLaunchError({
          reason: "runtime-newer",
          message: "Remote runtime is newer than this app; update the app.",
          stdout: "",
        });
      }
      if (
        !existingOnly(runner) &&
        owningLaunch &&
        exact.mayUpgradeOwnedServer &&
        probe.liveStatus === "live" &&
        probe.liveVersion !== undefined &&
        !liveCompatible &&
        liveOrder === undefined
      ) {
        return yield* new SshLaunchError({
          message: `Remote runtime NTPO ${probe.liveVersion} cannot be ordered against this app (NTPO ${version}); it was left running. Stop it on the remote host when its work is done, then reconnect.`,
          stdout: "",
        });
      }
      const retainedCompatible =
        probe.liveStatus === "none" &&
        probe.retained === "ready" &&
        probe.retainedVersion !== undefined &&
        probe.retainedSignals !== undefined &&
        probe.retainedRunnerSha256 !== undefined &&
        probe.retainedSignals.serverVersion === probe.retainedVersion &&
        matchesSignals(probe.retainedSignals, version) &&
        // A held fallback runs only through the published path, which rechecks the host's data.
        probe.retainedHeld === undefined;
      // No server runs, so no thread can be interrupted: an owning client installs
      // its own release instead of restarting an older retained one. A retained
      // build without a commit time predates stamping, so a stamped client counts it
      // older; only here, where nothing runs, so one manual stop moves such a host on.
      // It keeps the retained runtime when that one is newer or of unknown order, or
      // when the requested archive cannot be acquired (handled below, with the reason logged).
      const retainedPredatesStamps =
        retainedOrder === undefined &&
        probe.retainedCommitTime === undefined &&
        runner?.archiveCommitTime !== undefined;
      // A runtime of unknown order whose CLI cannot issue memory scopes is replaced as if older:
      // keeping it would fail every memory task on this host until someone stops it by hand.
      const retainedLacksCapability =
        retainedOrder === undefined && probe.retainedLacksMemoryScopes === true;
      const liveLacksCapability = liveOrder === undefined && probe.liveLacksMemoryScopes === true;
      const upgradeRetained =
        !existingOnly(runner) &&
        owningLaunch &&
        exact.mayUpgradeOwnedServer &&
        retainedCompatible &&
        probe.retainedVersion !== undefined &&
        ((retainedOrder !== undefined && retainedOrder < 0) ||
          retainedPredatesStamps ||
          retainedLacksCapability);
      const adoptLegacy =
        !existingOnly(runner) &&
        owningLaunch &&
        exact.mayUpgradeOwnedServer &&
        probe.liveDrain === true &&
        probe.identityAbsent === true &&
        !(liveCompatible && (liveOrder === undefined || liveOrder > 0)) &&
        (probe.liveStatus === "unknown" ||
          (probe.liveStatus === "live" && probe.liveOwned === true));
      const refreshIfIdle =
        !existingOnly(runner) &&
        owningLaunch &&
        exact.mayUpgradeOwnedServer &&
        runner?.refreshOwnedRuntimeOnFirstConnection === true &&
        liveCompatible &&
        probe.liveOwned === true &&
        probe.identityAbsent !== true &&
        ((liveOrder !== undefined && liveOrder < 0) || liveLacksCapability);
      const unorderedVersion =
        liveCompatible && liveOrder === undefined && !refreshIfIdle
          ? probe.liveVersion
          : probe.liveStatus === "none" &&
              retainedCompatible &&
              !upgradeRetained &&
              retainedOrder === undefined
            ? probe.retainedVersion
            : undefined;
      if (owningLaunch && exact.mayUpgradeOwnedServer && unorderedVersion !== undefined) {
        yield* Effect.logInfo("ssh.runtime.upgrade.skipped", {
          ...sshTargetLogFields(target),
          installedVersion: unorderedVersion,
          requestedVersion: version,
          reason: liveLacksCapability
            ? `NTPO ${unorderedVersion} cannot issue memory-scoped sessions, but this connection cannot replace it (it cannot drain, another client owns it, or this app already decided on it), so it is kept and memory tasks on this host fail until it is stopped.`
            : `NTPO ${unorderedVersion} and ${version} have no provable build order (a build without a commit time, or versions that only differ by sha or train), so the installed ${unorderedVersion} is kept.`,
        });
      }
      if (
        owningLaunch &&
        ((refreshIfIdle && liveLacksCapability) || (upgradeRetained && retainedLacksCapability))
      ) {
        yield* Effect.logInfo("ssh.runtime.upgrade.capability", {
          ...sshTargetLogFields(target),
          installedVersion: refreshIfIdle ? probe.liveVersion : probe.retainedVersion,
          requestedVersion: version,
          reason:
            "The installed runtime cannot issue memory-scoped sessions, so it is replaced when idle.",
        });
      }
      if (adoptLegacy || refreshIfIdle) {
        exact = {
          ...exact,
          ...(refreshIfIdle ? { refreshIfIdle: true, expectedLiveVersion: probe.liveVersion } : {}),
          ...(probe.retainedRunnerSha256 === undefined
            ? {}
            : { expectedLiveRunnerSha256: probe.retainedRunnerSha256 }),
        };
      }
      const selectedVersion =
        liveCompatible && !adoptLegacy && !refreshIfIdle
          ? probe.liveVersion
          : retainedCompatible && !upgradeRetained
            ? probe.retainedVersion
            : undefined;
      const selectInstalled = (selectedVersion: string, from = probe) => {
        const installed =
          from.liveStatus === "none"
            ? from.installedCandidates?.find((candidate) => candidate.version === selectedVersion)
            : undefined;
        const retained =
          selectedVersion === from.retainedVersion &&
          from.retainedSignals !== undefined &&
          from.retainedSignals.serverVersion === selectedVersion &&
          matchesSignals(from.retainedSignals, version) &&
          from.retainedRunnerSha256 !== undefined;
        return Effect.annotateCurrentSpan(
          "ntpo.runtime.source",
          retained ? "retained-runner" : installed ? "recorded-install" : "live-runtime",
        ).pipe(
          Effect.as({
            ...exact,
            version: selectedVersion,
            source: retained ? "retained" : installed ? "installed" : "live",
            ...(installed === undefined
              ? {}
              : { installedExecutableSha256: installed.executableSha256 }),
            requireInstalled: true,
            runner: { ...runner, archiveVersion: selectedVersion },
            retainedRunnerSha256: retained ? (from.retainedRunnerSha256 ?? null) : null,
            ...(from.liveStatus === "live" &&
            (liveOrder === undefined || liveOrder < 0) &&
            liveRuntimeBlocksUpdate(from, liveOrder, liveCompatible, selectedVersion === version)
              ? {
                  updateBlocked: compatibleRuntimeUpdateBlocked(
                    target.alias,
                    selectedVersion,
                    version,
                    liveOrder,
                  ),
                }
              : {}),
          } satisfies PreparedRemoteRuntime),
        );
      };
      // Install the requested release: already present, bundled, cached, or downloaded.
      const sourcesTried: string[] = [];
      const platformKey = cliArchivePlatformKey(probe.platform, probe.arch);
      const source = <A, E, R>(label: string, effect: Effect.Effect<A, E, R>) =>
        Effect.suspend(() => {
          sourcesTried.push(label);
          return effect;
        });
      // `fallback` installs another published version only: it never reports the requested one ready.
      // oxlint-disable-next-line ntpo/prefer-effect-fn -- moved unchanged from tunnel.ts (rule backlog); an inline step of prepareRemoteRuntime's span.
      const acquireVersion = (version: string, fallback = false) =>
        Effect.gen(function* () {
          if (!fallback && probe.ready) {
            yield* Effect.annotateCurrentSpan("ntpo.runtime.source", "ready");
            return { ...exact, requireInstalled: true };
          }
          if (platformKey === undefined) {
            if (mirror !== "") {
              sourcesTried.push("mirror");
              yield* Effect.annotateCurrentSpan("ntpo.runtime.source", "download");
              return exact;
            }
            const asset =
              platformKey === undefined
                ? `unsupported-${probe.platform}-${probe.arch}`
                : cliArchiveFileName(version, platformKey);
            return yield* new SshLaunchError({
              reason: "archive-unavailable",
              message: `Cannot acquire the SSH runtime archive (version=${version}, asset=${asset}, archive directory=${directory || "<not configured>"}). ${RELEASE_DOWNLOADS_DISABLED_MESSAGE}`,
              stdout: "",
            });
          }
          // Bound hub-side archive work on the upload lane; keep telemetry on the parent prepare span.
          const prepareSpan = yield* Effect.option(Effect.currentSpan);
          return yield* Effect.flatMap(SshPreparationAdmission, (admission) =>
            admission.admit(
              targetConnectionKey(target),
              Effect.gen(function* () {
                const bundledArchive =
                  bundleDirectory === ""
                    ? null
                    : yield* source(
                        "bundle",
                        readLocalRuntimeArchive(bundleDirectory, version, platformKey, true),
                      ).pipe(
                        Effect.mapError((cause) =>
                          archiveSupplyError(cause, "Reinstall this app, then reconnect."),
                        ),
                      );
                const localArchive =
                  bundledArchive !== null || directory === ""
                    ? null
                    : yield* source(
                        "cache",
                        readLocalRuntimeArchive(directory, version, platformKey),
                      ).pipe(
                        Effect.mapError((cause) =>
                          archiveSupplyError(
                            cause,
                            `Remove ${cliArchiveFileName(version, platformKey)} from ${directory}, then reconnect.`,
                          ),
                        ),
                      );
                const archive = bundledArchive ?? localArchive;
                if (archive === null && mirror !== "") {
                  sourcesTried.push("mirror");
                  yield* annotateOptionalSpan(prepareSpan, { "ntpo.runtime.source": "download" });
                  return exact;
                }
                if (archive === null) {
                  const path = yield* Path.Path;
                  if (
                    directory === "" ||
                    (bundleDirectory !== "" &&
                      path.resolve(directory) === path.resolve(bundleDirectory))
                  ) {
                    return yield* new SshLaunchError({
                      reason: "archive-unavailable",
                      message: `Cannot acquire ${cliArchiveFileName(version, platformKey)} for ${target.alias}: no writable user archive cache distinct from the bundle (${directory || "<not configured>"}). Configure archiveDirectory for v${version} or rebuild the packaged archives.`,
                      stdout: "",
                      action: "Reinstall this app, then reconnect.",
                    });
                  }
                  return yield* new SshLaunchError({
                    reason: "archive-unavailable",
                    message: `${cliArchiveFileName(version, platformKey)} is not in ${directory}. ${RELEASE_DOWNLOADS_DISABLED_MESSAGE}`,
                    stdout: "",
                    action: missAction(cliArchiveFileName(version, platformKey), directory),
                  });
                }
                yield* annotateOptionalSpan(prepareSpan, {
                  "ntpo.runtime.acquisition": bundledArchive !== null ? "bundle" : "cache",
                  "ntpo.runtime.source": "upload",
                  "ntpo.runtime.upload.bytes": archive.bytes.byteLength,
                  "ntpo.runtime.upload.sha256": archive.sha256,
                  "ntpo.runtime.upload.installComplete": false,
                });
                const fonts =
                  bundledArchive === null
                    ? undefined
                    : yield* readBundledOfficeFonts(
                        bundleDirectory,
                        archive.fileName,
                        runner?.bundledFontAssetDirectory,
                      );
                const script = yield* Effect.try({
                  try: () =>
                    buildRemoteUploadScript(
                      {
                        ...runner,
                        archiveVersion: version,
                        archiveSource: bundledArchive !== null ? "bundle" : "cache",
                      },
                      archive.sha256,
                      fonts && { archiveBytes: archive.bytes.byteLength, sha256: fonts.sha256 },
                    ),
                  catch: runtimePreparationError,
                });
                const { archiveOffset, archiveLength, ...uploadCommand } = remoteUploadCommand(
                  script,
                  archive.bytes,
                  probe.platform,
                  fonts?.bytes,
                );
                notifyRuntimePhase(target, "uploading", onPhase, {
                  sentBytes: 0,
                  totalBytes: archiveLength,
                });
                yield* runSshCommand(target, {
                  ...authOptions,
                  ...uploadCommand,
                  onStdinProgress: (sentBytes) => {
                    if (sentBytes <= archiveOffset) return;
                    notifyRuntimePhase(target, "uploading", onPhase, {
                      sentBytes: Math.min(sentBytes - archiveOffset, archiveLength),
                      totalBytes: archiveLength,
                    });
                  },
                  timeoutStage: "runtime-install",
                  timeoutMs: REMOTE_ARCHIVE_LAUNCH_TIMEOUT_MS,
                }).pipe(
                  // A remote reader that exits early (full disk, failed checksum) fails only
                  // this upload, with the remote's own reason. A connection failure or timeout
                  // stays an SshCommandError that names the host.
                  Effect.catchTags({
                    SshCommandError: (error) =>
                      error.exitCode === null || error.exitCode === 255
                        ? Effect.fail(error)
                        : Effect.fail(
                            new SshLaunchError({
                              message: `Uploading the runtime archive failed (exit ${error.exitCode}): ${error.message}`,
                              stdout: error.stdout ?? "",
                              cause: error,
                            }),
                          ),
                  }),
                );
                yield* annotateOptionalSpan(prepareSpan, {
                  "ntpo.runtime.upload.installComplete": true,
                });
                return { ...exact, requireInstalled: true, uploaded: true };
              }),
              "upload",
            ),
          );
        }).pipe(
          // Error.message is non-enumerable; adding acquisition context must preserve it explicitly.
          Effect.mapError((error) =>
            error instanceof SshLaunchError && error.reason === "archive-unavailable"
              ? new SshLaunchError({
                  message: error.message,
                  stdout: error.stdout,
                  reason: error.reason,
                  ...(error.cause === undefined ? {} : { cause: error.cause }),
                  ...(error.action === undefined ? {} : { action: error.action }),
                  acquisition: {
                    requestedVersion: version,
                    platformKey: platformKey ?? `${probe.platform}-${probe.arch}`,
                    sourcesTried: [...sourcesTried],
                  },
                })
              : error,
          ),
        );
      const acquireRequested = acquireVersion(version);
      if (selectedVersion !== undefined) return yield* selectInstalled(selectedVersion);
      if (existingOnly(runner)) return yield* existingOnlyError(target.alias);
      // Legacy ownership must be adopted through its normal replacement path;
      // attaching without adoption would fail the launch-time identity check.
      const fallbackToLive = probe.liveStatus === "live" && liveCompatible && !adoptLegacy;
      let fallbackVersion = fallbackToLive
        ? probe.liveVersion
        : upgradeRetained
          ? probe.retainedVersion
          : undefined;
      // Disk discovery is recovery only: exact acquisition and a compatible live server win.
      if (owningLaunch && probe.liveStatus === "none") {
        let chosen = retainedCompatible
          ? { version: probe.retainedVersion, commitTime: probe.retainedCommitTime }
          : undefined;
        for (const candidate of probe.installedCandidates ?? []) {
          if (
            candidate.held !== undefined ||
            candidate.signals.serverVersion !== candidate.version ||
            !matchesSignals(candidate.signals, version) ||
            compareHostRuntimeBuilds(candidate, requestedBuild) === undefined
          )
            continue;
          if (probe.retainedVersion !== undefined) {
            const retainedOrder = compareHostRuntimeBuilds(candidate, {
              version: probe.retainedVersion,
              commitTime: probe.retainedCommitTime,
            });
            if (retainedOrder === undefined || retainedOrder <= 0) continue;
          }
          const order = chosen === undefined ? 1 : compareHostRuntimeBuilds(candidate, chosen);
          if (order !== undefined && order > 0)
            chosen = { version: candidate.version, commitTime: candidate.commitTime };
        }
        if (chosen !== undefined) fallbackVersion = chosen.version;
      }
      if (fallbackVersion !== undefined) {
        yield* Effect.logInfo("ssh.runtime.upgrade.start", {
          ...sshTargetLogFields(target),
          installedVersion: fallbackVersion,
          requestedVersion: version,
        });
        return yield* acquireRequested.pipe(
          Effect.catchTags({
            SshLaunchError: (error) => {
              // An unavailable archive may cancel an optional upgrade. Upload and
              // SSH failures retain their own error instead of being hidden by reuse.
              if (error.reason !== "archive-unavailable") return Effect.fail(error);
              return Effect.logWarning("ssh.runtime.upgrade.skipped", {
                ...sshTargetLogFields(target),
                installedVersion: fallbackVersion,
                requestedVersion: version,
                reason: `NTPO ${version} could not be installed; using compatible NTPO ${fallbackVersion} (${fallbackToLive ? "live server" : fallbackVersion === probe.retainedVersion ? "retained runtime; no verified newer ordered candidate" : `newest verified installed runtime with proven build order${probe.installedCandidates?.find((candidate) => candidate.version === fallbackVersion)?.unrecorded ? " (unrecorded install)" : ""}`}): ${error.message}`,
              }).pipe(
                Effect.andThen(selectInstalled(fallbackVersion)),
                Effect.map((selected): PreparedRemoteRuntime => {
                  const failure = archiveFailure(error);
                  const fallback = {
                    ...selected,
                    // Revalidate compatibility at launch, but never refresh or adopt
                    // an installed runtime after failing to acquire its replacement.
                    mayUpgradeOwnedServer: false,
                    refreshIfIdle: false,
                    ...(failure === undefined
                      ? {}
                      : {
                          upgradeFailure: {
                            ...failure,
                            fix: {
                              ...failure.fix,
                              instruction: `Using compatible NTPO ${fallbackVersion}. ${failure.fix.instruction}`,
                            },
                          },
                        }),
                  };
                  delete fallback.expectedLiveVersion;
                  delete fallback.expectedLiveRunnerSha256;
                  return fallback;
                }),
              );
            },
          }),
        );
      }
      return yield* acquireRequested;
    }).pipe(
      Effect.tapError((error) =>
        error instanceof SshLaunchError && error.reason === "archive-unavailable"
          ? Effect.logWarning("ssh.runtime.acquisition.failed", {
              ...sshTargetLogFields(target),
              requestedVersion: runner?.archiveVersion?.trim() ?? "",
              sourcesTried: error.acquisition?.sourcesTried.join(",") ?? "",
              detail: error.message,
            })
          : Effect.void,
      ),
      Effect.mapError((error) =>
        error instanceof SshLaunchError
          ? error.reason === "archive-unavailable" && error.acquisition !== undefined
            ? new SshLaunchError({
                ...archiveUnavailableText(
                  target.alias,
                  error,
                  error.acquisition,
                  runner?.archiveDirectory?.trim() ?? "",
                ),
                stdout: error.stdout,
                reason: error.reason,
                acquisition: error.acquisition,
                cause: error,
              })
            : new SshLaunchError({
                message: `Cannot prepare NTPO ${runner?.archiveVersion?.trim() || "(node-script runner)"} on ${target.alias}: ${error.message} The existing runner and server have been left unchanged.`,
                stdout: error.stdout,
                ...(error.reason === undefined ? {} : { reason: error.reason }),
                ...(error.acquisition === undefined ? {} : { acquisition: error.acquisition }),
                cause: error,
              })
          : error,
      ),
      Effect.withSpan("ssh.prepareRemoteRuntime"),
    );

  return {
    buildRemoteNtpoUploadInstallerScript,
    buildRemoteHostDownloadScript,
    buildRemoteUploadScript,
    prepareRemoteRuntime,
  };
}
