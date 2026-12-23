# Release update channel

`ntpo update` ([`update.ts`](../../apps/server/src/cli/update.ts)) installs a runtime from GitHub
Releases through the `UpdateChannelAdapter` in
[`updateChannel.ts`](../../apps/server/src/cli/updateChannel.ts), which uses `ReleaseChannel.ts`,
`ReleaseUpdateStore.ts` and `ReleaseUpdateErrors.ts` in `apps/server/src/releaseUpdate`. It is
separate from the boot-service [server updates](./server-updates.md) path and never restarts
anything. The `ReleaseUpdate` service in
[`ReleaseUpdate.ts`](../../apps/server/src/releaseUpdate/ReleaseUpdate.ts), with its
`approveRestart` and the install-kind check of `ReleaseInstallKind.ts`, has no caller outside its
tests.

## Channel

The release source is GitHub Releases of one `owner/name`, chosen by `resolveReleaseRepository` in
[`releaseAssets.ts`](../../packages/shared/src/releaseAssets.ts): an explicit flag or parameter
first, then the `NTPO_RELEASE_REPOSITORY` environment variable, then the constant of the same name
(`ntroppo/ntpo`). The server reads the variable through `HostProcess.Environment`; the publish
script's `--repo` follows the same order. A flag or variable that is set but empty is an honest
failure, not a fallback to the next source. There is no older alias and no persisted config key.
There is no other source: no mirror, no npm, and no upstream release repository. The repository is private, so every request carries a token: one
passed in by configuration, otherwise the
[GitHub credential lookup](../../packages/source-control-github/src/server/GitHubCredentials.ts)
(`GH_TOKEN`/`GITHUB_TOKEN`, then `gh auth token`). Tokens stay `Redacted` and never reach an error
message. Archives download only from the channel's own `releases/assets/` API URLs.

Each failure the user can act on has its own one-line error (channel empty, not signed in,
repository missing or not visible, no releases, no archive for this platform, checksum mismatch).
`ntpo update` turns any of them into one line with `describeReleaseUpdateFailure`, adds "The
installed version is unchanged.", and exits with code 1.

## Asset names

Producers and readers resolve names only through `releaseAssets.ts`. The producer still writes the
existing files (`ntpo-<version>-<platform>` archives, `ntpo-<version>-runtime.json`, `SHA256SUMS`).
Readers take a candidate list, so a renamed producer can be added in front of the old names while
existing releases stay readable. Do not hard-code an asset name anywhere else.

## Deploy and restart

`ntpo update` stages under `runtime/ntpo/update/update.lock` in the ntpo home (exclusive create; a
lock whose owner process is gone is taken over). It downloads into `update/staging`, checks the
archive against `SHA256SUMS`, unpacks it, checks that the executable is there, writes the
`.install-complete` marker, and renames the result to `runtime/ntpo/versions/<version>`. The commit
point is the atomic rename of `update/state.json`, which records the selected version, the version
it replaces, the archive's SHA-256 and `restart: "pending"`. Any failure before that leaves the
running version and its directory untouched, and staging is always removed. Running the same
version again, with its install verified, downloads nothing.

It refuses an older version unless `--allow-downgrade` is given and asks before installing a preview
build. After staging, when it runs as an installed executable, it repoints its `ntpo` launcher to
the new version (`repointLauncher`), and prints that running servers keep their version until
restarted by hand. Nothing marks the state approved:
the adapter's `commit` has no caller.

## Publishing

[`ntpo-release-assets.ts`](../../scripts/ntpo-release-assets.ts) builds archives with
`build-cli-archive.ts` when asked and assembles a release directory with the runtime manifest and
`SHA256SUMS`. [`ntpo-release-publish.ts`](../../scripts/ntpo-release-publish.ts) always prints the
exact file table and the commands that reproduce it, and reuses `publish-release.ts` in assets-only
mode. It writes to GitHub only with `--publish`. v0.1.2 was uploaded by hand; see
[Release](../operations/release.md).
