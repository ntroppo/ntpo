# Install ntpo

v0.1.4 ships as a Linux ARM64 CLI archive (with bundled web client) and source builds for Linux, macOS, and Windows. Unsigned previews of the desktop app for [Windows x64](#windows-preview) and [Linux x64](#linux) are published separately as `windows-qa-…` and `linux-qa-…` prereleases. Only the Windows preview [updates itself](./updating.md#windows-preview-builds). Signed desktop installers, automatic updates for other desktop builds, managed ntpo Connect, and native mobile apps are not included in this release.

## Requirements

Use Linux ARM64 for the prebuilt archive. For a source checkout on Linux, macOS, or Windows, install Node.js 26.12.1 and pnpm 12.14.0. You can pair and explore settings before connecting an agent; running an interview or task requires a [provider](#providers).

## Command line

Download the release assets (`ntpo-0.1.4-linux-arm64.tar.gz`, `ntpo-0.1.4-runtime.json`, `SHA256SUMS`) from [GitHub Releases](https://github.com/ntroppo/ntpo/releases) into an empty directory. The archive is unsigned—verify `SHA256SUMS` before extracting.

```bash
sha256sum -c SHA256SUMS &&
  tar -xzf ntpo-0.1.4-linux-arm64.tar.gz &&
  cd ntpo-0.1.4-linux-arm64 &&
  ./ntpo --version
```

Keep the directory intact. Run `./ntpo serve` there and open the pairing link shown in the terminal. If the server runs in the background, use `./ntpo pair` on the same host. Keep the link private. The table below assumes that this directory is on your PATH.

### Run from source

```bash
git clone https://github.com/ntroppo/ntpo.git
cd ntpo
pnpm install --frozen-lockfile
pnpm run dev --home-dir "$(mktemp -d)" --no-seed --no-watch
```

Open the terminal pairing link. This command uses temporary data. For ongoing work, replace the temporary path with a dedicated persistent directory. For a packaged CLI, see the [release build steps](../operations/release.md#making-a-release).

| Task                                             | Command                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| Start the server and open the web app            | `ntpo`                                                                    |
| Start the server without a browser               | `ntpo serve`                                                              |
| Keep it running in the background (macOS, Linux) | `ntpo service install` ([details](./background-service.md))               |
| Reclaim database space                           | `ntpo doctor` ([details](./background-service.md#reclaim-database-space)) |
| Remove it again                                  | `ntpo uninstall`                                                          |

Run `ntpo help` or `ntpo --help` for the full reference. To start in a new working
directory, use an explicit path such as `ntpo ./my-project`. A bare directory name
is accepted only if it already exists.

If `ntpo` or `ntpo start` reports an already running server, connect to that server
instead. Stop it before starting a replacement, or use a different `--base-dir`
for an independent server.

### A server-only machine

For a machine you only reach from other devices, such as a VPS or a spare Mac,
build the server from source as above. Run `ntpo service install` to keep it
running as a [background service](./background-service.md), and `ntpo pair` to
print pairing links. Paste a link into **Settings → Connections** on your other
device to see the machine's threads there, or give it to an agent in your main
ntpo so it can
[link the machine](./remote-access.md#link-an-ntpo-server-for-agents-without-ssh).
Each link works once and expires after five minutes.

## Desktop app

Apart from the Windows and Linux previews below, the desktop app is built from source. From an installed source checkout, run `pnpm run dev:desktop` for development or `pnpm run build:desktop` to build locally.

### Windows preview

Unsigned Windows x64 preview installers (`NTPO-<version>-x64.exe`) are published as `windows-qa-…` prereleases on [GitHub Releases](https://github.com/ntroppo/ntpo/releases). Windows may warn that the installer is from an unknown publisher. After installation the preview keeps itself up to date; see [Windows preview builds](./updating.md#windows-preview-builds).

### Linux

Unsigned Linux x64 preview packages are published as `linux-qa-…` prereleases on
[GitHub Releases](https://github.com/ntroppo/ntpo/releases):

- `NTPO-<version>-amd64.deb` for Debian and Ubuntu
- `NTPO-<version>-x86_64.AppImage` for other distributions

Download one package and `SHA256SUMS` from the same prerelease into an empty
directory, then verify the package there. Continue only if it reports `OK`:

```bash
sha256sum -c --ignore-missing SHA256SUMS
```

Install the `.deb`:

```bash
sudo apt install ./NTPO-*-amd64.deb
```

Or run the AppImage without installing it:

```bash
chmod +x ./NTPO-*-x86_64.AppImage
./NTPO-*-x86_64.AppImage
```

The Linux preview does not update itself. To update, download and verify a newer
prerelease, then install the `.deb` again or replace the AppImage. For ARM64,
build the desktop app from source.

### The `ntpo` command

The desktop app includes the `ntpo` command-line tool. To run it from any
terminal, open **Settings → General → Updates** and choose **Install** next to
**ntpo command**. On macOS and Linux it adds an `ntpo` link to a folder on your
`PATH`; on Windows it adds the app's command folder to your `PATH`. Open a new
terminal afterwards. **Remove** takes it off again. If you already have `t3`
from npm, it stays as it is. With both ntpo and a preview build installed,
`ntpo` runs the app you installed it from. If it runs the other app, choose **Remove** and
then **Install** in the app you want.

### Preview builds beside ntpo

ntpo and a preview build keep separate data, so both can run at once without
sharing a database, settings, or logs:

| App           | macOS and Linux           | Windows                               |
| ------------- | ------------------------- | ------------------------------------- |
| ntpo          | `~/.ntpo/desktop`         | `%USERPROFILE%\.ntpo\desktop`         |
| Preview build | `~/.ntpo/desktop-nightly` | `%USERPROFILE%\.ntpo\desktop-nightly` |

Setting `NTPO_HOME` overrides both.

The first time a preview build opens without its own folder, it copies ntpo's
threads, projects, settings, saved connections, secrets, attachments, and notes
into it. ntpo's folder is only read, never moved or deleted, so ntpo and any older
preview keep working from it. Logs and caches are not copied. Worktrees and
project folders are not copied either: both apps keep using the same folders on
disk. Neither app's automatic cleanup removes a worktree the other app still
uses, but nothing stops both apps from working in the same worktree at once, so
continue a copied thread in one app only. A large history can make that first
launch take a little longer. If the copy fails, for example because the disk is full, the preview build says why and
quits without changing anything; it tries again the next time you open it. On
macOS, reading saved connections may ask once for permission to use ntpo's
keychain item. Sign in to your ntpo account again in the preview build.

The copy starts with its automation paused, because it would otherwise act as a
second copy of the same machine: scheduled tasks, channel bots such as Slack,
goals and Fleet work, memory sync, and hub and remote links stay off, and agent
work that was in progress when the copy was made does not continue. Your own
threads and commands work as usual, but delegated task completions wait to wake
their parent threads until automation resumes. A notice at the top of **Settings**
explains this; choose **Resume automation on this app** there to turn it on. If both apps
run with automation on, each runs it: scheduled tasks and channel replies happen
twice.

### Windows Subsystem for Linux

Choose a WSL distro in **Settings → Connections** to run agents and projects
there. Install the provider CLIs inside that distro. ntpo installs its own
server runtime there automatically; the first launch after an app update can
take longer.

### Open a project from a terminal

With the desktop app already running on the same machine:

```bash
ntpo app
```

This opens a new thread for the current directory, adding the project if needed.
Pass a path, such as `ntpo app ../my-project`, to open another directory. It requires
the desktop app, so a standalone server or an SSH session is not enough. If the
command cannot reach the app, start or update the desktop app and try again.

### Drop a folder on the sidebar

Drag one or more folders from Finder, Explorer, or your file manager onto the
sidebar. Each one opens as a project on this computer, the same as `ntpo app`.
Files dropped on a thread still attach to that thread. This needs the desktop app
with its local environment on (Settings › Connections); browsers do not share
folder paths, so in the web app use **Add project** instead.

## Mobile app

ntpo has no mobile app. Open the web app in a phone browser instead; follow
[remote access](./remote-access.md) to reach your ntpo server from the phone.

## Providers

Open **Settings → Providers** in the web or desktop app, select the environment,
and enable the provider you want. Installation, login, and configuration belong
to that environment's machine, even when you connect from a phone or another
computer.

To add one while you work, open the composer's model picker and select **+** at
the bottom of the provider list. The window lists every provider with whether it
is installed, then installs it when ntpo can and signs you in with the provider's
own flow: a browser page, a device code, an API key, or the provider's login
command in a terminal inside the window. When a provider can only sign in from
its own terminal, the window shows the command to run on that machine and
**Check again** confirms it. The picker adds providers to the environment the
composer targets, including an SSH-connected machine. The **+** is disabled when
your device cannot manage that environment's providers.

An agent can ask you to add or sign in to a provider. Its request appears as a
card in the thread; **Review request** opens the same window, and the agent never
sees what you enter.

An agent in a full-access thread can also change provider settings itself:
turn providers on or off, add one, choose which local provider Cursor Cloud or
Claude Cloud signs in with, or remove one. With [permission profiles](./hub.md#permission-profiles) on,
its profile must allow managing providers; **Owner** does. Any other agent asks
first, and approving its card makes the change. Signing in to a provider's
account always stays with you.

| Provider    | Install and authenticate                                                                                                                                  |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex       | [Connect with ChatGPT](./providers-codex.md#connect-with-chatgpt), or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`. |
| Claude      | Install [Claude Code](https://claude.com/product/claude-code), then sign in from ntpo, which runs `claude auth login` in the app.                         |
| Cursor      | Install [Cursor CLI](https://cursor.com/cli), then run `agent login`.                                                                                     |
| Grok Build  | Install [Grok Build CLI](https://x.ai/cli), then sign in from ntpo with an xAI API key, or run `grok login`.                                              |
| OpenCode    | Install [OpenCode](https://opencode.ai), then run `opencode auth login`.                                                                                  |
| Antigravity | Install and sign in with Google from ntpo's provider settings.                                                                                            |
| Pi          | Install [Pi](./providers-pi.md#set-up-pi) with Node.js 22.19 or newer, then run `pi` and `/login`.                                                        |

Provider CLIs must be on the server's `PATH`. On macOS and Linux ntpo also looks,
after your `PATH`, in the folders the usual installers use: `~/.local/bin`,
`~/.bun/bin`, Homebrew's default location (`/opt/homebrew/bin` on macOS,
`/home/linuxbrew/.linuxbrew/bin` on Linux) and `/usr/local/bin`. If ntpo cannot find a
CLI, set its **Binary path** in provider settings, especially when using a version manager
or a Homebrew installed somewhere else.
The desktop app reads `PATH` from your login shell. When that shell is slow to start,
ntpo tries again over the next few minutes, and the status of a missing Claude, Codex,
Grok, OpenCode or Pi CLI says that ntpo may not have your shell's
current `PATH` yet. If a provider still reads
as not found after your shell has answered, restart ntpo: Claude, OpenCode,
and any other provider instance with its own environment variables, keep the
`PATH` they started with.
Cursor's executable is `cursor-agent`, although its login command is
`agent login`. Codex connected through ChatGPT and Antigravity can use their
managed runtimes without a `PATH` entry.

ntpo warns when a provider version has known compatibility problems with your
release. Check **Settings → Providers** on that environment for the recommended
version or range. When its package manager supports installing a specific version,
you can install the recommendation there. Otherwise use the provider's installer
on the environment's machine. An unlisted version is unverified.

When a provider CLI is behind its latest release, its provider card shows the
available version. **Update now** runs the installer that owns the CLI
(Homebrew, or a global npm, pnpm, Yarn, Bun, Volta, or Vite+ install), or the
CLI's own update command when ntpo cannot tell. Claude, Codex, and OpenCode
installs ntpo cannot identify stay manual: update them through the installer you
used. Update a CLI installed with
mise through mise, and one installed with Nix through Nix. Cursor and
Antigravity update with ntpo. Homebrew and Chocolatey installs compare against
the version their package manager offers, which can trail the npm release;
update Claude installed with Chocolatey through Chocolatey.

The managed Codex runtime for Codex connected through ChatGPT first installs
the release ntpo tested. When ntpo finds a newer compatible release, its setup
in **Settings → Providers** offers an update.

The managed Antigravity runtime works the same way. While provider update checks
are on (**Settings → Models and permissions → Agent maintenance**), opening Antigravity setup checks Google's CLI
release channel at most once an hour, and setup then shows the new version with
**Update Antigravity**. Installing or reinstalling checks the channel too. Nothing
installs until you choose it, ntpo offers only releases its compatibility list marks
supported, and it installs one only after its download matches the SHA-512 digest
Google publishes for it. When the channel is unreachable or offers nothing supported,
setup offers the release ntpo tested, or keeps your installed release if it is newer.

Add another provider instance for a separate account or configuration. Each
instance can have its own environment variables, such as API keys or a custom
base URL. Mark secret values as sensitive; after saving, ntpo does not display
their original values.

For provider-specific setup and accounts, see [Codex](./providers-codex.md),
[Claude](./providers-claude.md), [OpenCode](./providers-opencode.md),
[Antigravity](./providers-antigravity.md), and [Pi](./providers-pi.md).

### Provider check timeouts

If a provider works in its CLI but ntpo reports a timeout while checking it,
allow more time in the ntpo server's environment. For example, give Codex and
Claude readiness checks 60 seconds:

```bash
NTPO_CODEX_PROBE_TIMEOUT_MS=60000 NTPO_CLAUDE_PROBE_TIMEOUT_MS=60000 ntpo serve
```

For a remote environment, set these on the machine running the ntpo server. For
the background service, put them in `service.env` (see
[Configure the service environment](./background-service.md#configure-the-service-environment))
and restart the service. A provider instance can also set its own values in its
**Environment variables** in **Settings → Providers**.

Each variable extends that provider's readiness-probe deadlines; a phase whose
default is already longer keeps its default. Providers with several phases can
take longer than one deadline in total. Values must be whole milliseconds no
greater than 2147483647; unset or invalid values keep the defaults.

| Provider    | Environment variable                |
| ----------- | ----------------------------------- |
| Codex       | `NTPO_CODEX_PROBE_TIMEOUT_MS`       |
| Claude      | `NTPO_CLAUDE_PROBE_TIMEOUT_MS`      |
| Cursor      | `NTPO_CURSOR_PROBE_TIMEOUT_MS`      |
| Antigravity | `NTPO_ANTIGRAVITY_PROBE_TIMEOUT_MS` |
| Grok        | `NTPO_GROK_PROBE_TIMEOUT_MS`        |
| Pi          | `NTPO_PI_PROBE_TIMEOUT_MS`          |
| OpenCode    | `NTPO_OPENCODE_PROBE_TIMEOUT_MS`    |

Longer deadlines also take longer to report a stalled check. These overrides
cover readiness and discovery, including OpenCode server startup. Usage and
config enrichment retain their own shorter limits. Turn execution, package
installation, update checks, and shutdown limits keep their existing behavior.

## Next steps

- [Working with threads](./thread-sidebar.md): start tasks and organize parallel work.
- [Permission modes](./permission-modes.md): choose when agents ask before acting.
- [Remote access](./remote-access.md): connect from another device.
- [Running in the background](./background-service.md): keep a Linux or macOS host available.
- [Updating ntpo](./updating.md): update the app and connected servers.
