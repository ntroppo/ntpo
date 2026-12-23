# Development

## First checkout

The checkout pins the exact Node 26
release in the root `package.json` `engines.node`, and `vp` installs and uses it in its default managed mode.
The standalone `ntpo` executable uses the same version, so change it there and nowhere else. The server's
own `engines.node` stays wider because the desktop app runs it on Electron's Node 24. Bun is optional.

When `vp env current` reports `Mode system_first`, `vp` runs the `node` on `PATH` instead. If that is
another major or older than the pin, `vp run dev` and `vp test` stop with a message naming the pinned release.
Run `vp env on node` to let `vp` manage Node again, or prefix one command with
`vp env exec --node <pinned version> --package-manager <packageManager> --` (omit
`--package-manager` before vite-plus 0.3.1; from 0.3.1 on it keeps a `system_first`
package manager directory from shadowing the pinned Node). From the repository root:

```sh
vp i
vp run dev
```

Open the pairing URL printed by the dev runner. The bare origin does not authenticate
a new browser.

Prefer a container? See [Dev container](../internals/devcontainer.md) for VS Code and Codespaces setup.

## Worktrees

A new worktree sets itself up. When `git worktree add` creates a checkout, the
`.vite-hooks/post-checkout` hook runs `node scripts/setup-worktree.ts` in it, whether ntpo, Codex,
or an agent ran git. Setup installs dependencies, links the main checkout's env files, and warms the
web dependency cache, so the command returns with a ready worktree, usually within a minute.

Setup needs the Node release pinned in root `package.json` (or a later release of the same major).
With another Node, setup uses `vp env exec` to rerun under the pin only with vite-plus 0.2.2 or later
(passing `--package-manager` from 0.3.1 on, when vite-plus added package-manager shims and the flag,
so a `system_first` package manager directory does not shadow the pinned Node).
The [0.2.2 release notes](https://github.com/voidzero-dev/vite-plus/releases/tag/v0.2.2) describe
verification of Node's clearsigned `SHASUMS256.txt.asc` against the bundled release keyring before
checking the archive's SHA-256; unsigned sources such as some musl builds and custom mirrors fall
back to checksum-only verification. The [vite-plus guide](https://github.com/voidzero-dev/vite-plus/blob/main/docs/guide/env.md#nodejs-signature-verification)
describes custom mirrors set with `VP_NODE_DIST_MIRROR` and `VP_NODE_SKIP_SIGNATURE_VERIFY`, which
bypasses the signature check but still checks SHA-256 and prints a warning. Setup refuses the rerun
when the latter is set to [any non-empty value](https://github.com/voidzero-dev/vite-plus/blob/main/rfcs/verify-node-shasums-signature.md#escape-hatch-skipping-signature-verification).

A machine with unsupported Node and vp older than 0.2.2, including some Cursor cloud VMs, stops
setup instead of downloading through npx. Run `vp upgrade` or install the supported Node from
nodejs.org, fnm, or volta, then run `node scripts/setup-worktree.ts` again. On Windows, unsupported
Node always stops before the rerun. Set `NTPO_SETUP_NO_NODE_DOWNLOAD=1` to prevent setup from
fetching Node; the installer can still fetch packages it lacks.

Setup installs dependencies with `vp i --frozen-lockfile`. Without vp it uses pnpm already on PATH
without checking its version; a Corepack shim may fetch the pinned pnpm when invoked.

Git reads the hook from the checkout that runs `git worktree add`, so that checkout needs one
`vp i` first. Set `NTPO_WORKTREE_SETUP=0` to skip setup for a throwaway checkout. For a worktree
created without the hook, run `node scripts/setup-worktree.ts` from its root.

Agents running in ntpo use ntpo-managed worktrees for extra checkouts: `worktree.handoff`
for the current thread (check `worktree.status` first), `thread.launch` with
`workspaceStrategy:{type:"worktree"}` for a separate thread, or `task.create` with
`isolation:"worktree"` for a bounded child lane. Do not create ad-hoc worktrees or clones for lanes,
or ask children to create them; a shell-created checkout does not bind an ntpo thread.

For humans or when ntpo is unavailable, create worktrees with
`node scripts/worktree-add.ts <worktrees-directory>/ntpo/<name> -b <branch> origin/dev`.
Use ntpo's configured worktrees directory, which defaults to `<ntpo home>/worktrees`
(normally `~/.ntpo/desktop/worktrees` for the desktop app). Placing a checkout there does not
bind it to a thread; use `thread.launch` with `workspaceStrategy:{type:"existing_worktree",worktreePath:"<absolute-path>",branch:"<branch>"}` when ntpo is available.
When ntpo is checked out as a submodule with `extensions.worktreeConfig` on, a plain
`git worktree add` inherits the submodule's `core.worktree`: the new worktree resolves to the git
directory, the hook finds no setup script there, and `git status` reports the git directory's
files. The script gives the new worktree its own `core.worktree` before checking out and running
the hook, as ntpo does for its thread worktrees, and runs a plain `git worktree add` everywhere else.

ntpo's own thread worktrees skip the hook: ntpo sets `NTPO_WORKTREE_SETUP=0` because it runs the
same script as the `ntpo.json` setup action, with its output in the launch view. They also leave
`.repos/` out through sparse checkout, which cut a Windows checkout from 29,631 files to 7,797.
Read the references from the main checkout, or run `git sparse-checkout disable` in the worktree;
`vpr sync:repos` does that itself before syncing.

## Choosing a dev process

Use `vp run dev` for server and web, or `vp run dev:desktop` for the Electron client.
`dev:server` and `dev:web` start those processes separately.

An agent runs these in a terminal session its shell tool keeps open. A `nohup … &` job started
by a tool command stays in that command's process group and dies with it, usually before the
runner writes its first line, which looks like a dev server that exits at once with an empty log.

Flags go directly after the task name, for example `vp run dev --home-dir /tmp/ntpo-dev`.
Add `--browser` to open a browser automatically. Use `vp run dev --no-watch` if file watcher
bursts interrupt a client test pass. The source server and web client keep running until you
restart them. This also works with `dev:server` and `dev:web`; Electron's bundle watcher has its
own lifecycle.

### State and ports

Linked worktrees default to their own `.ntpo/userdata` (one created earlier keeps `.t3`), even when `NTPO_HOME` is set.
The main checkout defaults to `~/.ntpo/dev` (`~/.t3/dev` while only that exists). An explicit `--home-dir` wins in both cases.
The first start in a worktree seeds its empty database from a read-only copy of
`~/.ntpo/userdata` (`~/.t3/userdata` when that database is absent) if the source is at most
500 MiB. Larger sources warn and dev starts with an empty database. `--no-seed` or
`NTPO_DEV_SEED=0` skips seeding. To copy a larger source, run `vp run migrate-dev-db` with dev
stopped. It may use substantial disk space before pruning.
Never run a development server against the live `~/.ntpo/userdata` or `~/.t3/userdata`.
See [test data](../../AGENTS.md#test-data) for copying a consistent database snapshot.

An unsigned `vp run dev:desktop` build has a different code identity in each worktree and after each launcher rebuild, so macOS asks for the login keychain password whenever it reads the shared `ntpo Dev Safe Storage` item, and a build started from a terminal or agent may have no keyring access at all. To start without the OS key store, for example for automated UI checks, set `NTPO_DEV_INSECURE_SECRET_STORAGE=1` with an isolated home (a worktree default or `--home-dir <path>` outside `~/.ntpo` and `~/.t3`). ntpo's own secret storage then leaves the macOS Keychain and Linux Secret Service alone: it saves secrets as development-plaintext blobs and skips the startup key migration and sibling-key recovery. Importing cookies from another browser still reads that browser's key from the OS key store, and only when you start the import.

Secrets saved through the keychain before you set the flag stay on disk but do not open; unset the flag to read them. With the flag on, enter the connections again: ntpo copies the unreadable catalog to a `connection-catalog.unreadable-<hash>.backup.json` file before it saves the new one. One case blocks saving: a saved-environment registry from builds before the connection catalog cannot be migrated while the flag is on. Start once without the flag so the catalog is created, then turn the flag back on and enter the connections again. Packaged builds and default homes ignore the flag and refuse to read development-plaintext blobs.

Read ports from the `[dev-runner]` output. Worktrees derive stable preferences from their paths,
but occupied ports can shift them. `NTPO_PORT_OFFSET` or `NTPO_DEV_INSTANCE` can select a
different preference when needed.

### Remote machines

A dev server runs on a copy of your data and reads your real home directory, so hub nodes,
OpenCodex links and `~/.ssh/config` would point it at your real machines. It therefore refuses
SSH to any other machine. Hub connections, remote dispatch, host status and host setup fail with
a message naming `NTPO_DEV_SSH`. Git that the server or its agents run cannot use SSH remotes,
HTTPS remotes still work, and automatic project pulls are off. To test remote features, start it
with `NTPO_DEV_SSH=on vp run dev` (or `dev:desktop`); the server logs a warning and the web
sidebar shows an "SSH on" badge. The rule applies to any server with a dev URL, which every
`vp run dev*` mode and the desktop dev backend pass. It covers SSH only: linked HTTPS hosts and
cloud machines need copied `secrets`, and an agent that runs `ssh` itself is not stopped.
Agents and ntpo Bot on a dev server work with this machine's real home folder and shell tools;
the isolation covers ntpo's data and SSH only.

### Codex socket transport

`NTPO_CODEX_APP_SERVER_TRANSPORT=socket` runs each Codex provider instance's app-server outside the server process, connected over a WebSocket on a private Unix socket (macOS and Linux; Windows keeps stdio). It exists to test the transport before Codex turns can survive server restarts; the server still stops the process when it shuts down. ntpo records each process under `<state>/codex-app-servers` and, at startup, stops anything a crashed run left there before any Codex session opens. A leftover it cannot identify blocks Codex for that provider with an error naming the process group, until the group exits.

### Profiling dev startup

Run `vp run profile:startup` with normal dev flags to capture the first 20 seconds under
`.ntpo/startup-profiles/<timestamp>`, or set `NTPO_STARTUP_PROFILE_DIR` to choose a directory.
The `.cpuprofile` and `.modules.json` files open in Chrome DevTools. The `.process.json` file
records dropped events if the 100,000-event limit is reached. The profiler changes loader behavior
and disables Node snapshots, so compare startup latency with an uninstrumented `vp run dev` run.

### Sharing and remote debugging

`vp run dev --share` publishes the web port over the machine's tailnet and prints a pairing URL
for that origin. Give the tester the complete URL, including its token. The dev runner removes
its mapping on exit.

Leave `VITE_HTTP_URL` and `VITE_WS_URL` unset. Vite proxies the backend through the browser's
origin so the same build works over localhost and remote connections.

Shared runs enable bundled dev to avoid a network round trip for each import level.
`NTPO_BUNDLED_DEV=0` opts out when debugging bundler differences. These traps matter
when changing this setup:

- The web entry must dynamically import the app so React refresh initializes before application
  chunks. Static imports can work on first load and fail after a route split.
- Bundled dev rebuilds Tailwind through watched files. Its ordinary Vite hot-update hook expects
  a server/module graph that Rolldown does not provide.
- The app and its routes are lazy chunks, built on first request. A plugin pre-bundles the
  startup chain when the server starts. Renaming or moving a startup route or the app entry
  silently drops it from that list.
- Bundled dev and `--built` hand Rolldown its own watcher, which skips Vite's default
  `node_modules` ignore. Those files are pnpm-store hardlinks, so another worktree's install or
  removal rebuilds every long-running server and leaks memory. Keep `node_modules` excluded.

The workarounds live in the [web entry](../../apps/web/src/bootstrap.ts),
[Tailwind plugin](../../apps/web/vite/tailwind.ts), and
[startup warmup](../../apps/web/vite/warmBundledDev.ts).

`vp run dev --share --built` skips the Vite dev server. It runs `vp build --watch` for the web
app, and the backend serves `apps/web/dist` on the same tailnet URL and pairing flow. Use it when
someone tests over a slow link or only needs to use the app: loads are production size, and the
first load does not wait for dev bundling. There is no HMR. After an edit, wait for the
`built in` line (about 6 s), then reload. Until the first build exists, the URL shows a page that
reloads by itself. The license manifest is not generated in this mode. `--built` requires
`--share` and the `dev` mode.

#### Reusable dev credential

Use this only on a hostname where you trust every service. Browsers send cookies to all ports
on that hostname. Any service you visit there can receive the reusable admin credential,
including services unrelated to ntpo. If you run untrusted services on that hostname, keep
normal per-environment pairing instead.

To use one browser profile across web dev worktrees on the same hostname, generate one fixed
value once:

```sh
openssl rand -hex 32
```

Put that value in the main checkout's gitignored `.env`:

```dotenv
NTPO_DEV_AUTH_TOKEN=<the value generated above>
```

[Worktree setup](#worktrees) links that file to each worktree's `.env`. The dev runner reads repository env files at startup. `.env.local` and inherited process
environment values override `.env`, so no per-worktree export is needed after setup.

For a manual worktree or launcher without that link, export the same fixed value instead:

```sh
export NTPO_DEV_AUTH_TOKEN="<the value generated above>"
```

Do not generate a new value at startup. Start or restart `vp run dev --share` after configuration,
then open its printed startup pairing URL once per browser profile on that hostname. Later web dev
servers on the same hostname accept the shared cookie across ports. The cookie expires after 30
days. Reload an old tab if its URL now serves a replacement environment.

The token and startup pairing URLs are reusable administrative secrets. Never put them in a
commit, pull request, or public output. Every server still seeds its own auth database record at
startup and keeps its own SQLite data, signing key, and revocation state. Desktop and non-dev
servers ignore the value. See [environment authentication](../internals/environment-auth.md#reusable-dev-credential)
for the security model.

## Checks

This repository has no CI (see [CI](../../structure/ci.md)) and no `check:changed` task:
`vp run check:changed --help` prints `Task "check:changed" not found.` Run single checks:

```sh
vp test run <files>
vp lint <files>
vp run --filter <package> typecheck
```

In `apps/web`, a test that renders React or touches the DOM is named `*.browser.test.{ts,tsx}`
and runs in headless Chromium with the React Compiler on, like the app. There is no jsdom; other
`*.test.ts` files run in Node.
Install that browser once before running the browser suite locally:
`node apps/web/node_modules/playwright/cli.js install --only-shell chromium`.

TypeScript workspaces typecheck with `tsc`. The `typescript` catalog entry is
`@tsc-rs/typescript`, the tsc-rs drop-in, with Effect diagnostics, quick fixes, and
refactors built in. VS Code uses it through `js/ts.tsdk.path` in `.vscode/settings.json`.

### When browser tests fail on this machine

On GB10 (Linux ARM64) use the test-only opt-in below. The pinned defaults stay as they are.
[apps/web/package.json](../../apps/web/package.json) pins Playwright to `1.60.0`, and that
version requires Chromium revision `1223`. On this machine revision 1223 delivers no animation
frames: both the full Chromium build (`148.0.7778.0`) and headless_shell ran `requestAnimationFrame`
callbacks 0 times in one second. The probe used plain HTML, 18 runs, the same flags and the sandbox
enabled. A clean reinstall into a separate temporary cache also gave 0 for both. So this is not a
broken cache; it is an incompatibility between this machine and revision 1223. Revisions `1248`
(`156.0.8078.4`) and `1254` (`158.0.8127.18`) run about 60 callbacks per second.

Set this value before running browser tests from `apps/web`. The architecture directory is
`chrome-linux-arm64`.

```sh
export NTPO_TEST_CHROMIUM_EXECUTABLE_PATH=$HOME/.cache/ms-playwright/chromium-1248/chrome-linux-arm64/chrome
```

Only one place consumes that value: the test browser configuration in
[vite.config.ts](../../apps/web/vite.config.ts). Product code never reads it. Run
`unset NTPO_TEST_CHROMIUM_EXECUTABLE_PATH` to go back to the pinned revision.

With the original logs from items 213 and 219,
[CliCommandSettingsRow.browser.test.tsx](../../apps/web/src/components/settings/CliCommandSettingsRow.browser.test.tsx)
ran **3 failed / 2 passed** on the default runtime and **5 passed / 0 failed** with the opt-in.
On this machine the plain command still fails. The opt-in is a workaround for this machine only:
it does not fix the default runtime, and it says nothing about other machines.

### Responsiveness report

Run `node apps/server/scripts/bench-server-responsiveness.ts --output-dir /tmp/ntpo-responsiveness`
from the checkout with dependencies installed. `--threads` (default 32) controls generated history;
`--rounds` (default 20) controls bounded cohorts of thread creation, search, projection reads,
settlement and attachment uploads. Each run creates its own temporary HOME, ntpo home and database,
prepares a turn through the existing Codex replay harness, then starts the normal server and drives
authenticated WebSocket RPCs and signed HTTP uploads over loopback. It removes its fixture on exit.

The command prints a latency table and writes `summary.json`. Target event-loop percentiles use a
10 ms histogram, including that sampling interval. SQL evidence is the existing bounded slow-SQL
ring, and trace volume counts retained files over the server's lifetime. Missing telemetry is
explicit. This is a report, with no acceptance thresholds or CI gate; its closed-loop workload,
small corpus and replay during preparation do not establish production capacity or recovery.
Windows calibration and large generated-state trials remain separate work.

### Windows hosts

Use Git Bash for shell scripts and POSIX-shell test suites such as `packages/ssh`.
In agent shells launched on Windows, plain `bash` on `PATH` can resolve to the WSL launcher in
`System32`, which cannot read ntpo worktrees because their `.git` file points at a Windows
`C:/...` `gitdir`. Put Git's `usr\bin` ahead of `System32` on `PATH`, or invoke
`C:\Program Files\Git\bin\bash.exe` directly on a script file.

On Windows, `vp i` logs `[WARN] Failed to create bin at ...\node_modules\.bin\vitest`.
The warning is harmless; run tests through `vp test`.
Run a package's tests from the repo root (`vp test run packages/ssh/src/<file>.test.ts`) or
through its `test` script. A plain `vp test` inside a package without its own Vite config skips
the root timeouts, and slow SSH fixtures then fail at vitest's 5 second default.

### Unused code

`vp run knip:check` checks unused files and dependencies across the repo and, at the same time,
unused runtime exports in `apps/server`, `apps/desktop`, `apps/web`, and every internal package under
`packages/`.
Exported types and Effect schemas are allowed without consumers. The schema preprocessor
recognizes schema types, including aliases and schema classes; functions that create or decode
schemas remain checked. Canonical Effect service construction APIs stay exported with an explicit
`@public` annotation, which Knip recognizes. Completely unused files remain checked too.
Named exports in web UI component modules are kept as complete component sets. Knip ignores
unused exports in `apps/web/src/components/ui/*.tsx`, while still reporting an entire unused file.
Use `vp run knip --workspace apps/web` to audit one workspace, including exports,
or `vp run knip:production --workspace apps/web` to find code kept alive only by tests.
The full export audit still has findings and is not a repo-wide CI gate. Extend the
export check's workspace selectors as more workspaces become clean. Review callers before
deleting code; production mode can also report development scripts and test fixtures.
Runtime-discovered entrypoints and dependency exceptions belong in [knip.jsonc](../../knip.jsonc).

## Build cache

Rust, C and C++ builds go through kache, a content-addressed build cache shared by every
checkout on the machine. Without it, each worktree compiles the native crates under `native/`
into its own `target/`, and a handful of lanes fill the disk.

```sh
kache init     # once per machine: sets rustc-wrapper in ~/.cargo/config.toml and C/C++ shims
kache doctor   # before native builds; report a failure instead of building without the cache
kache clean    # after heavy Rust work: removes old target/ folders (preview with --dry-run)
```

The build scripts (`build:resource-monitor`, `test:resource-monitor`, the desktop artifact and
dev runtime builds) start `cargo` with the caller's environment, so Cargo's `rustc-wrapper` or
an exported `RUSTC_WRAPPER=kache` applies to them. Nothing in the repository names kache, and a
machine without it builds normally.

Remove the large outputs you created when you finish: `target/` folders, `node_modules` of
temporary worktrees, captures. `ntpo storage` lists what ntpo's own folders hold.

## Desktop artifacts

Local artifact builds are unsigned by default and write to `release/`:

```sh
vp run dist:desktop:dmg
vp run dist:desktop:linux
vp run dist:desktop:win
```

DMGs default to the host architecture. Use `--arch` to choose another target and `--keep-stage`
to retain packaging files for inspection. Run `vp run dist:desktop:artifact --help` for other
options.

### Linux AppImage prerequisites

Build on Linux because the browser-secret helper links against the host's libsecret. Install
Rust, C/C++ build tools, libsecret development headers, pkg-config, and ImageMagick.

Ubuntu and Debian:

```sh
sudo apt-get update
sudo apt-get install cargo rustc build-essential libsecret-1-dev pkg-config imagemagick
```

Fedora:

```sh
sudo dnf install rust cargo gcc gcc-c++ make libsecret-devel pkgconf-pkg-config ImageMagick
```

Arch Linux:

```sh
sudo pacman -S rust base-devel libsecret pkgconf imagemagick
```

The C toolchain, pkg-config, and libsecret headers are also needed for Linux desktop development.

### macOS DMG prerequisites

Install the Xcode Command Line Tools with `xcode-select --install` and install Rust.
macOS x64 desktop builds on Apple Silicon prepare server bytecode under Rosetta. Without Rosetta,
as on ntpo's Mac Studio release runner, the build logs the skip and ships that target without
prepared bytecode. For a cross-architecture or universal build, add the requested Rust targets:

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
```

### macOS computer use helper

On a Mac, computer use runs Cua Driver under `ntpo Computer Use.app` so its permissions belong
to the helper, not to ntpo or your terminal. To try it from a dev checkout, build it and point the
dev app at it:

```sh
node scripts/build-computer-use-helper.ts --channel dev
NTPO_CUA_HELPER_PATH="$PWD/apps/desktop/.computer-use-helper/ntpo Computer Use.app" vp run dev
```

The script signs with the keychain's Developer ID Application identity and pins the helper's
designated requirement to its bundle id and team, so a rebuild keeps its Accessibility and
Screen Recording grants. Signing needs the login keychain of the signed-in user: over SSH or
from an agent session that cannot use it (`errSecInternalComponent`), the build stops and says
so. Run it from Terminal on the Mac and allow codesign to use the key.

`--ad-hoc` signs a throwaway dev build without a certificate. Each ad-hoc build gets a new code
hash, so its grants stop applying after a rebuild and System Settings adds another
"NTPO Computer Use" row to both lists; remove the old rows before allowing the new build. Only
`--channel dev` may be ad-hoc: stable helpers verify that ntpo.app, signed by the
same team, launched them, unless the ntpo.app they ship in is unsigned too (below).

A signed macOS package always carries the Developer ID helper in `ntpo.app/Contents/Helpers`.
An unsigned one keeps computer use off unless built with an ad-hoc helper:

```sh
node scripts/build-desktop-artifact.ts --platform mac --target zip --computer-use-helper
```

That helper serves any parent, sits inside an ad-hoc ntpo.app and is never notarized. It has the
same row problem as `--ad-hoc` and prints the same warning. Either
way, electron-builder leaves the helper's signature alone, and the build fails when the embedded
helper's code hash differs from the one built, when a signed ntpo.app and its helper carry
different teams, or when an unsigned one carries any team.

### Windows computer use helper

On Windows, computer use runs Cua Driver under `NTPO Computer Use.exe`, which checks that the
session has a usable desktop, runs only the driver files whose SHA-256 it was built with, and
ends the driver with itself. Build it on Windows (the C# compiler ships with Windows) and point
the dev app at the folder:

```powershell
node scripts/build-computer-use-helper-windows.ts --channel dev
$env:NTPO_CUA_HELPER_PATH = "$PWD\apps\desktop\.computer-use-helper\computer-use-helper"; vp run dev
```

Start the dev app from the signed-in desktop. A shell reached over SSH or a service runs in
Session 0, where the helper reports that there is no desktop and the driver refuses to start.
A signed helper serves only the app executable installed two folders above it and signed by the
same publisher; an unsigned one has no publisher to check and serves any parent. The build
decides which one it is: `--deferred-signing` for a helper the packaging job signs, and
`--allow-any-parent` for a helper nothing will sign. A stable release packages on Linux, so it
builds the helper on a Windows runner and the packaging job signs it with the app's Azure
Trusted Signing identity. To sign one on this machine instead, pass `--sign-thumbprint`.

### Linux computer use helper

On Linux, computer use runs Cua Driver under `ntpo-computer-use`, a Node helper
(`apps/server/src/cua/linuxHelper`) that speaks the computer use protocol on stdio and owns the
driver as its child. Build it, then run the live check, which starts its own Xvfb display,
D-Bus session, AT-SPI bus and fixture window and stops each by the pid it started:

```sh
node scripts/build-computer-use-helper-linux.ts
node scripts/computer-use-linux-smoke.ts --helper apps/server/.computer-use-helper-linux/ntpo-computer-use --evidence /tmp/gcu-linux
```

The check needs `Xvfb` (`--xvfb <path>` when it is not on `PATH`), the `xcompmgr` compositing
manager (`--compositor <path>`), `dbus-daemon`, at-spi2-core, `gdbus` (GLib's tools), python3 with
GTK 3 introspection and `xdotool`. On Debian and Ubuntu: `sudo apt-get install -y xvfb xcompmgr
xdotool dbus at-spi2-core libglib2.0-bin python3-gi gir1.2-gtk-3.0`.
Without a writable `/dev/uinput` and an X server that accepts new input devices, which Xvfb is
not, background keys and pixel clicks are refused with `backgroundUnavailable`; AT-SPI clicks and
value writes still run in the background.
No CI runs this check in this repository.

#### On a standalone Linux server

A server that is not the desktop app runs the helper bundle itself. Point
`NTPO_COMPUTER_USE_HELPER` at the built `ntpo-computer-use.mjs`. The packaged `ntpo` server runs
that file with the `node` on its `PATH`, and its computer use readiness says so when there is
none; a server run from source uses its own Node. The `ntpo-computer-use` launcher is only for the
check above. Install the bundle in a folder only the server's user or root can write, as
[Linux computer use helper signing](./release.md#linux-computer-use-helper-signing) explains.

The desktop comes from the server's environment: `DISPLAY`, whose cookie ntpo reads from
`XAUTHORITY`, the X server's own auth file or `~/.Xauthority`, and `DBUS_SESSION_BUS_ADDRESS`,
falling back to `$XDG_RUNTIME_DIR/bus`. A session started over SSH usually names neither, so start
the server where the desktop runs, or give it a virtual one. Screenshots need a compositor on that
display, and app controls need the packages above.
Then turn it on as [Computer use](../user/computer-use.md#turn-it-on) describes.

### Windows installer prerequisites

Install Rust, Python 3, and Visual Studio Build Tools with **Desktop development with C++**.
Include the Windows SDK and the MSVC build tools and Spectre-mitigated libraries for the target
architecture. Add its Rust target:

```powershell
rustup target add x86_64-pc-windows-msvc
# For an ARM64 installer:
rustup target add aarch64-pc-windows-msvc
```

NSIS is downloaded by electron-builder. WSL support additionally needs the Linux CLI archive
passed as `--wsl-runtime`; see the
[release runbook](./release.md#windows-payload-topology-and-update-validation).

### Signing and passkeys

Add `--signed` after configuring the platform credentials in the
[release runbook](./release.md). macOS passkeys need a signed, provisioned app; follow the
[Connect setup](./connect-setup.md#desktop-passkeys) for local signing and renderer HMR.
