# Release Checklist

> For maintainers. Using ntpo? See [docs/user](../user/).

The v0.1.3 candidate is an unsigned Linux ARM64 CLI archive with a bundled web client.
The [source quickstart](../../README.md#3-minute-quickstart) uses Node.js 26.12.1 and pnpm 12.14.0.
The [CI workflow](../../.github/workflows/ci.yml) checks changes. Publishing is a separate,
manual decision. Keep the repository private until its history and other refs have been reviewed.
See [Release channels](../internals/release-channels.md).

Linux ARM64 CLI executables must build on a Linux ARM64 host. They temporarily use postject instead
of `--build-sea` so they load on 16 and 64 KiB page kernels
([nodejs/node#67048](https://github.com/nodejs/node/issues/67048)). Archive assembly rejects
incompatible ELF layouts. Development runtime archives still use the selected Node runtime.

## Next release (v0.1.3)

Read the [changelog and migration checklist](../../CHANGELOG.md) before upgrading.
Back up each data directory and the SSH configuration. Install v0.1.3 manually on linked
machines together and reload browser tabs. Avoid switching versions on a shared data directory.
Keep existing worktree prefixes and SSH aliases compatible with scripts that depend on them.
The Usage screen is always available. Notes and pull requests remain optional.
Automatic service and desktop updates are disabled for this release.

### Upgrading from v0.1.2

v0.1.2 used a different product name for its settings, shortcuts, pairing links, bot workspace and
stored names, and v0.1.3 does not read them. Start v0.1.3 with a new data directory, pair again
with `ntpo pair`, and update every machine you link (SSH hosts, linked servers, memory hub) to
the same version.

## v0.1.2

v0.1.2 was created by hand from commit `2583c7dd`, tagged `v0.1.2`, and
published on 2026-12-10. Its assets:

- a Linux ARM64 CLI archive (172,581,444 bytes);
- the runtime manifest (369 bytes);
- `SHA256SUMS` (186 bytes).

- It has a Linux ARM64 runtime only.
- Its binaries are unsigned.
- It does not include the resource-monitor helper: the archive's `resource-monitor/` directory is
  empty.
- It has no desktop installers, desktop update manifests or npm package.
- `ntroppo/ntpo` was private at release time. Access to a private release requires GitHub authentication: a `gh` login or
  `GH_TOKEN`.

## How `ntpo update` reads a release

The code is `apps/server/src/cli/update.ts`, `apps/server/src/cli/updateChannel.ts` and
`apps/server/src/releaseUpdate/ReleaseChannel.ts`.

1. The repository is `--repository`, else `NTPO_RELEASE_REPOSITORY`, else `ntroppo/ntpo`
   (`resolveReleaseRepository` in `packages/shared/src/releaseAssets.ts`). A flag or variable that
   is set but empty fails instead of falling through.
2. The token comes from `GH_TOKEN` or `GITHUB_TOKEN`, then `gh auth token`.
3. It lists the 30 newest releases through `https://api.github.com`, skips drafts, and takes the
   newest release on the channel or the exact `v<version>` tag.
4. The release must carry this platform's archive and `SHA256SUMS`, both as asset URLs of the same
   repository. It does not read the runtime manifest.
5. It downloads the archive, checks its SHA-256 against `SHA256SUMS`, unpacks it, and moves it to
   `<ntpo home>/runtime/ntpo/versions/<version>/`.
6. It restarts nothing. Running servers and the background service keep their version until you
   restart them (`ntpo service restart` for the service).

It refuses an older version unless `--allow-downgrade` is given, and asks before installing a
preview build. Server self-update, automatic service updates and the in-app update controls stay
off: they require the `releaseUpdates` feature, which `packages/shared/src/ntpoFeatures.ts` sets to
`false`. `ntpo update` does not check that feature.

## Making a release

Use a Linux ARM64 host. Prepare the manifest bump and review the lockfile, then commit the
intended changes locally before building. The runtime manifest records the source revision.

```sh
pnpm install --frozen-lockfile
node scripts/update-release-package-versions.ts 0.1.3
pnpm install --lockfile-only
pnpm run release:smoke
```

From the clean candidate commit, use fresh output directories outside the checkout.

```sh
out="$(mktemp -d)"
pnpm -C apps/web run build
node apps/server/scripts/cli.ts build
pnpm -C apps/server run build:exe
node scripts/build-cli-archive.ts --platform linux --arch arm64 --version 0.1.3 --output-dir "$out/archives"
node scripts/ntpo-release-assets.ts --archives-dir "$out/archives" --out-dir "$out/assembled" --version 0.1.3
(cd "$out/assembled" && sha256sum -c SHA256SUMS)
node scripts/smoke-cli-archive.ts --archive "$out/assembled/ntpo-0.1.3-linux-arm64.tar.gz" --expect-version 0.1.3
node scripts/ntpo-release-publish.ts --dir "$out/assembled" --version 0.1.3 --name "ntpo 0.1.3" --target "$(git rev-parse HEAD)" --offline
```

Stop on any failure. Check that the inner and outer manifests match the intended commit.
The plan must list only the archive, `ntpo-0.1.3-runtime.json` and `SHA256SUMS`.
Rehearse [installation](../user/install.md#command-line) in an empty directory with an
isolated home. Obtain approval before creating a tag, pushing or publishing. After publication,
download the three assets to a fresh directory and repeat the checksum and smoke checks.

## Desktop updates

v0.1.3 ships no desktop installers, update manifests or blockmaps. The following
sections describe development and future packaging checks. Native smoke tests and a
signing policy must be reviewed separately for each target.

### Windows payload topology and update validation

Windows packages the bundled server and only its runtime-external/native
dependency closure in `resources/server.asar`. Native modules and helper
executables declared as unpacked by that archive must be present at the matching
paths below `resources/server.asar.unpacked`. The Windows-native backend reads
the archive in place through Electron. Packaged Windows builds also ship
`resources/wsl-runtime.tar.gz` plus its SHA-256 sidecar: the Linux CLI archive
(`ntpo-<version>-linux-<arch>.tar.gz`, the same arch as the Windows host) passed
to the Windows desktop build as `--wsl-runtime`, copied in verbatim so WSL runs
the exact bytes of that archive. WSL verifies and extracts that archive
into `~/.ntpo/wsl-runtime/sha256-<archive-digest>` inside the selected distro,
then reuses it for later launches of the same update.

Windows keeps JavaScript and package metadata inside `app.asar` and unpacks only
native libraries and helper executables. Avoid enabling whole-package smart
unpacking: each loose file adds work to NSIS installation and counts against
the payload limit. Prepared server bytecode in `resources/server-compile-cache`
is the one exception: one file per loaded server chunk, checked against its
manifest and a separate budget, because the backend reads it on every start.

The artifact builder rejects a Windows package when any of these invariants
break:

- `resources/server.asar` is absent or does not contain the server entry.
- Any file marked unpacked in the ASAR header is absent from
  `resources/server.asar.unpacked`.
- On same-architecture Windows builds, the packaged primary cannot load the fff
  native library from inside `server.asar` through its `.unpacked` sibling.
- The isolated, extracted sidecar cannot load the server entry with plain Node.
- A Windows build given `--wsl-runtime` omits the WSL archive or SHA-256
  sidecar, or the sidecar digest does not match the emitted archive.
- The emitted WSL archive is not a Linux CLI release archive: it must unpack to
  a single `ntpo-<version>-linux-<arch>` directory holding `ntpo`, `client/`, and
  `node_modules/` with the Linux node-pty binary, and must not carry a loose
  server bundle (`bin.mjs`).
- The unpacked Windows application contains more than 96 files. Speech
  dictation alone unpacks koffi and transcribe-cpp's per-CPU ggml DLLs, which
  ggml chooses between at runtime, so all of them ship.

Cross-architecture Windows builds retain every structural and extracted-sidecar
check, but skip executing the target Electron binary. A same-architecture build
for each release target must exercise the primary native-load probe.

NSIS differential packaging remains enabled. A sidecar layout transition can
produce a larger one-time download; subsequent small releases retain their
blockmaps, with a 60 MB maximum for a representative sidecar-to-sidecar update.

## Microsoft Store (Windows)

`pnpm run dist:desktop:win:store --build-version <version>` makes `NTPO-<version>-x64-store.msix`.
It needs Windows or macOS. The manual workflow `NTPO Microsoft Store` builds it, installs a copy signed with a
throwaway certificate on a disposable runner, opens and removes it, and never publishes anything.
Run it with `upload` on to download the package for Partner Center.

- Submit the unsigned package; Microsoft signs it. `--signed` is not needed.
- The Store refuses a version that starts with 0 and reserves the fourth part, so the package version
  is one major ahead: 0.1.4 ships as 1.1.4.0 and 1.0.0 as 2.0.0.0. The app still shows 0.1.4.
  Never submit a preview version.
- `WINDOWS_STORE_IDENTITY` in `scripts/lib/windows-store.ts` holds the Partner Center product
  identity. Changing any of the three values makes the submission fail.
- Microsoft Store updates its installs, so in-app updates are off there.
- The submission must justify two restricted capabilities. `runFullTrust`: ntpo is a desktop app
  that starts the coding agents, terminals and Git already on the PC. `unvirtualizedResources`:
  tools and settings those agents install must stay visible to other apps and survive removing ntpo.
- State at the start of the listing that ntpo needs a separately installed coding agent, and declare
  live generative AI.
- After an update the `ntpo` command in a terminal works again once the app has been opened.

## 2) Apple signing + notarization setup (macOS)

Apple Silicon review builds use a local ad-hoc signature and skip notarization. Developer ID
signing requires `--signed` or `NTPO_DESKTOP_SIGNED=true`. For a distribution build,
`scripts/build-desktop-artifact.ts` and `scripts/lib/mac-notarization.ts` read the following settings.

- notarization: `APPLE_KEYCHAIN_PROFILE`, or all of `APPLE_API_KEY`, `APPLE_API_KEY_ID` and
  `APPLE_API_ISSUER`, or all of `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`;
- passkeys, with `NTPO_DESKTOP_MAC_PASSKEYS=true`: `NTPO_APPLE_TEAM_ID`, the path of a
  provisioning profile in `NTPO_MACOS_PROVISIONING_PROFILE`, and optionally
  `NTPO_CLERK_PASSKEY_RP_DOMAINS`.

The app ID is `org.ntroppo.ntpo`. A passkey
build adds the keychain group `<TEAM_ID>.<app ID>.webauthn`. Complete the Clerk Native API and AASA
setup in [ntpo Connect setup](./connect-setup.md#desktop-passkeys).

## 3) Azure Trusted Signing setup (Windows)

No ntpo release is signed. A signed local Windows build (`--signed`) reads `AZURE_TRUSTED_SIGNING_ENDPOINT`,
`AZURE_TRUSTED_SIGNING_ACCOUNT_NAME`, `AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE_NAME` and
`AZURE_TRUSTED_SIGNING_PUBLISHER_NAME` in `scripts/build-desktop-artifact.ts`.

## Linux computer use helper signing

A standalone Linux server runs the computer use helper bundle that `NTPO_COMPUTER_USE_HELPER`
names only after checking it against its `manifest.json`. Once the server carries a release key,
it also requires `manifest.json.sig`, an Ed25519 signature of the manifest by that key. No key is
provisioned yet, so bundles are held to their hashes only. To turn signing on:

1. Generate the key pair once, offline: `openssl genpkey -algorithm ed25519 -out helper-signing.pem`,
   then `openssl pkey -in helper-signing.pem -pubout`.
2. Sign `manifest.json` with the private key and ship the signature as `manifest.json.sig` beside
   it. No build script in this repository writes that file yet.
3. Add the public key PEM to `LINUX_HELPER_SIGNING_KEYS` in
   `apps/server/src/cua/linuxHelperHost/helperBundle.ts`. From that release on, an unsigned or
   wrongly signed bundle is refused, and setup shows why.

To rotate the key, ship the new public key beside the old one for a release before signing with it.

The check also refuses a bundle that its group or other users can write, or that sits under such a
folder (a sticky folder such as `/tmp` aside, when it belongs to root or the server's user).
Install it fresh into a folder only the server's user or root can write: changing the
permissions of an exposed bundle does not revoke a write handle someone already holds.
