# Release channels

This page records where ntpo releases live, how versions map to channels, and the version rule the
build enforces. Maintainer steps are in [Release](../operations/release.md); the user view is in
[Updating ntpo](../user/updating.md).

## Where releases go

ntpo releases are GitHub releases of the private repository `ntroppo/ntpo`, the
`NTPO_RELEASE_REPOSITORY` constant in `packages/shared/src/releaseAssets.ts`. A maintainer builds
each release and uploads its files by hand. This repository has no `.github` directory, and
`ntroppo/ntpo` has no GitHub Actions workflows, so there is no release workflow, staging draft,
publication gate, schedule or promotion.

`ntpo update` is the only reader (see [Release update channel](./release-update-channel.md)). SSH
runtime supply does not read the release repository: it takes an archive from the desktop bundle,
the local cache or a `NTPO_RELEASE_BASE_URL` mirror (see
[Remote updates](./remote-updates.md#runtime-supply-and-selection)). Packaged desktop builds have
no update feed.

A release carries these files, named only through `releaseAssets.ts`:

- runtime archives `ntpo-<version>-<platformKey>.tar.gz` (`.zip` for `win32-*` keys), with
  `<platformKey>` one of `darwin-arm64`, `linux-arm64`, `linux-x64`, `win32-arm64` and `win32-x64`;
- the runtime manifest `ntpo-<version>-runtime.json`, also embedded as `ntpo-runtime.json` beside
  each archive's executable;
- `SHA256SUMS` covering the archives and the runtime manifest.

v0.1.2 is the only release. Its tag points to `2583c7dd`, and it carries a CLI archive, the
runtime manifest and `SHA256SUMS`. It has a Linux ARM64
runtime only, its binaries are unsigned, and it does not include the resource-monitor helper (the
archive's `resource-monitor/` directory is empty). No release carries desktop installers, desktop
update manifests or an npm package.

## Channels

`cliReleaseChannelOf` in `packages/shared/src/cliRelease.ts` reads the channel from the version:
`X.Y.Z-preview.YYYYMMDD.N` is preview, and anything else is stable. `ntpo update` follows the installed version's channel unless `--channel` names another.
Only the stable channel has a release; ntpo has published no preview.

Desktop builds have one identity: a preview has the same name, icons and app ID as stable.

## Stable promotion

There is none. A stable release is the version a maintainer built and uploaded.

## Side-by-side desktop state

A packaged preview build (dated or PR) keeps its state in `~/.ntpo/desktop-nightly` and stable keeps
`~/.ntpo/desktop` (`resolveDesktopBaseDir` in `apps/desktop/src/app/DesktopStatePaths.ts`). The
bundled server derives everything from that base directory, so the split covers its database and
secrets too. The folder keeps its old name, as do the
`ntpo-nightly` Electron profile and the `bin/nightly` launcher folder, because installed previews
already hold their data there. On a preview's first launch `apps/desktop/src/app/DesktopChannelStateMigration.ts`
copies stable's state before any layer exists: anything that touches the state directory earlier
would create the destination and stop the copy, because a destination that exists is never
overwritten.

A PR build shares the preview home (`usesPreviewDesktopState` in
`apps/desktop/src/updates/updateChannels.ts`) with an installed preview, and the server owner lock
lets one of them run at a time. When the preview home already exists, state an earlier PR build left in `~/.ntpo/desktop` is not copied.

The copy keeps stable's environment id and secrets, since the database holds data encrypted with
them, so two servers answer as one machine. It therefore starts with an automation hold
(`apps/server/src/automationHold.ts`), cleared only by a person from Settings. **Code that acts on
its own** (a Scheduler source, a timer, a recovery pass at startup, an inbound hub or webhook route)
**must check the hold** or wait for its release; Scheduler sources skip while held unless registered
with `whileAutomationHeld: "run"`. Work a person starts on the copy runs, but automatic
continuations, including delegated task completion wakes, wait for the hold to clear.

Both databases point at the same worktree folders. Storage cleanup ignores worktree roots inside another
local ntpo home and keeps any worktree another home's database binds, re-reading those bindings while it
holds the worktree (`apps/server/src/otherNtpoHomes.ts`). Every server joins a machine-wide lease
registry in `~/.ntpo/workspace-leases` (`apps/server/src/workspace/workspaceLeaseRegistry.ts`), so a
removal in one app turns away a turn starting in the other, and the reverse. A server that cannot join it
does not start: without it, the other app's removals cannot see this one's work.

## Version rule

Every build carries exactly one version, and the desktop bundle, the server inside it, and the SSH runtime archive all report it. SSH remotes look for the runtime archive named after the server's version, so a server that reports a version nobody published (#339) breaks every remote. The source manifests always hold the plain base `X.Y.Z`; a build stamps its full version into all four with `node scripts/update-release-package-versions.ts <version>` before anything is built.

| Build                | Version                               | Ordered by                                             |
| -------------------- | ------------------------------------- | ------------------------------------------------------ |
| Stable               | `X.Y.Z`                               | the base                                               |
| Preview              | `X.Y.Z-preview.YYYYMMDD.<run>`        | date, then the run number                              |
| Preview (PR builds)  | `X.Y.Z-pr.<pr>.<run>`                 | run number within one PR                               |
| Local or dev desktop | `X.Y.Z-dev.<commit unix time>.g<sha>` | commit time; SSH refresh reads it from the version too |

Only a published stable release may report the bare `X.Y.Z`. `scripts/build-desktop-artifact.ts` gives a local build of a plain base the dev version automatically, and `--build-version` (or `NTPO_DESKTOP_VERSION`) is stamped into all four manifests for the build step, then restored. With `--skip-build` the server is already built, so a bundle version that differs from the manifests fails with the stamp command. To bundle a local SSH runtime, build it at the same version: `node scripts/dev-runtime-archive.ts --version <desktop version>`.

Three checks hold the rule:

- `build-desktop-artifact` runs the built server's `--version` and fails unless it equals the bundle version, on every platform and in every build.
- `check-release-version.ts --candidate <version> --published-tags <file>` fails unless the version sorts above the newest stable and the previous build of its channel.
- `smoke-cli-archive.ts --expect-version <version>` checks that an archive's executable and runtime manifests report the version. A custom desktop build that embeds archives also checks them against its version with `validateSshRuntimeArchives`.
