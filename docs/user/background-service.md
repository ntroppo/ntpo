# Running ntpo in the background

> Use direct pairing for v0.1.3. Managed ntpo Connect and native mobile apps are unavailable.

On Linux and macOS, ntpo can run as a service for your user so you do not need
to keep a terminal open.

## Manage the service

Install the `ntpo` CLI first ([Install ntpo](./install.md#command-line)), then
run these commands on the machine that will host ntpo:

| Task                             | Command                           |
| -------------------------------- | --------------------------------- |
| Install and start                | `ntpo service install`            |
| Install without restarting       | `ntpo service install --no-start` |
| Inspect status and log location  | `ntpo service status`             |
| Use a manually installed release | `ntpo service install`            |
| Restart                          | `ntpo service restart`            |
| Stop and remove from startup     | `ntpo service uninstall`          |

The service never writes a pairing code to its log. To connect a device, run
`ntpo pair` on the host. For access over Tailscale, run `ntpo pair --tailscale`.

Uninstalling the service leaves your projects, threads, and settings intact.
Running `ntpo service install` again repairs a service that `ntpo service status`
reports as broken.

Upstream T3 Code releases installed the service as `t3code.service` on Linux
and `com.t3tools.t3code.service` on macOS. The next
`ntpo service install` or `ntpo service restart` moves it to `ntpo.service` or
`org.ntroppo.ntpo.service`; until then `ntpo service status` reports it as
needing repair. A service that serves a different data directory, including one
still named `t3code.service` or an upstream T3 Code install, is left alone. One
user has a single `ntpo.service`, so installing for a second data directory does
not replace the first.

The CLI update command downloads and verifies a new ntpo runtime from GitHub
Releases in `ntroppo/ntpo`. While the repository is private, use a GitHub CLI
login or a `GH_TOKEN` with access. The v0.1.3 runtime targets Linux ARM64.
Automatic service updates are disabled. If downloading or verification fails, the
installed version stays unchanged. Running servers keep using the previous
runtime.

Run `ntpo service install` from the new runtime to switch the service to it.
To leave the current server running until you are ready, use
`ntpo service install --no-start`, then
`ntpo service restart`. On POSIX hosts, active terminal sessions stay alive across
restarts via the detached PTY host while non-Codex agent turns resume through restart
continuation. A server you started by hand needs to be stopped and started
again with the new runtime.

`ntpo uninstall` removes the background service, the `ntpo` launcher, and the
downloaded versions after showing you the list and asking once. Your projects,
threads, and settings under `~/.ntpo/userdata` are kept, along with `service.env`
under ntpo home. Pass `--yes` from a script.

## Local network access

The service listens on your local network and Tailscale addresses, so the
desktop and mobile apps on the same network connect directly instead of through
ntpo Connect. The service does not answer on public addresses, and every device
still needs to pair or sign in. To keep the service reachable from this machine only, set
`NTPO_HOST=127.0.0.1` in `service.env` (below). Any `NTPO_HOST` value
replaces this default.

## Configure the service environment

Put custom environment variables in `service.env` under the service's ntpo home
directory, normally `~/.ntpo/service.env`. This file survives service installation
and updates. For example:

```dotenv
NTPO_PORT=3773
NTPO_HOST=127.0.0.1
```

Use `KEY=VALUE` entries, quoting values that contain spaces or `#`. Values are
literal: shell commands and variable expansion are not evaluated. Entries
override the inherited service environment, except for `PATH`, `NTPO_HOME`,
`NTPO_BOOT_SERVICE_UNIT`, and `NTPO_SERVICE_LAUNCHER_CONTEXT` (including case variants).

Run `ntpo service restart` after changing the file. Changes apply when the service
starts again; switching the server version alone keeps the current values.
For a service installed before env-file support, run `ntpo service install` once
with an up-to-date CLI.
A missing file is ignored; other read failures stop service startup.
If the file contains credentials, restrict access to that file with `chmod 600`
(for the default ntpo home, `chmod 600 ~/.ntpo/service.env`).

## Platform support

Linux needs systemd user services. Setup enables lingering so ntpo starts at
boot and keeps running after logout. If this needs administrator permission,
setup prints a recovery command before changing the service.

macOS starts the service when you log in and stops it when you log out. Keep the
Mac logged in and awake for unattended remote access. Installing over SSH while
nobody is logged in at the Mac's screen can fail at the final start step; the
service is still installed and will start at the next login.

Windows background services are not supported.

The background service runs independently of ntpo Connect. Previously linked
servers keep starting normally; connect with [direct pairing or Tailscale](./remote-access.md#tailscale-https).

## Troubleshooting

Start with `ntpo service status` on the host. It prints the log path and, on Linux,
checks whether the installed service is running, enabled, and allowed to survive
logout.

If the database writer fails permanently, ntpo disables commands and exits with
code 80. The desktop app or installed service can restart it; a server started
with `ntpo` or `ntpo serve` needs to be started again. Connected clients reconnect
after the restart. ntpo does not replay an operation whose commit result is
unknown or repair database corruption automatically. If the failure repeats,
read the server logs before restarting again and check disk space and access to
the data directory. This recovery requires a responsive server process; it does
not detect a frozen process.

If it stops when your SSH session closes, check for `linger-disabled`. An
administrator can enable lingering with:

```sh
sudo loginctl enable-linger "$(id -un)"
```

Over SSH, allow sudo to prompt:

```sh
ssh -t your-server 'sudo loginctl enable-linger "$(id -un)"'
```

Then retry service setup as your normal user. Run only the `loginctl` command
with sudo; running ntpo as root creates a separate installation. Without
administrator access or systemd (for example on shared GPU clusters or HPC nodes),
run `ntpo service install --detached` to start a rootless user-space background
daemon (`ntpo service status`, `restart`, and `uninstall` manage it automatically).
If `/etc/systemd/logind.conf` sets `KillUserProcesses=yes`, pass `--tmux-bridge`
(with `tmux` installed) so the daemon stays alive across SSH logouts.

| Status problem                          | Next step                                                                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `linger-unavailable`                    | Run `loginctl show-user "$(id -un)" --property=Linger` and check that systemd-logind is available.                             |
| `user-manager-unavailable`              | Run `systemctl --user status` in a login session for the service user; check your distribution's systemd user-session support. |
| `service-disabled` or `service-stopped` | Read the log and `systemctl --user status ntpo.service`, then use the repair command printed by ntpo.                          |
| `restart-pending`                       | A newer version is installed but the service still runs the previous one. Run `ntpo service restart`.                          |

On macOS, check **System Settings → General → Login Items** if the service no
longer starts at login. If agent work cannot access Desktop, Documents, or
Downloads, it may need Full Disk Access for the `ntpo` executable listed in
`ProgramArguments` in
`~/Library/LaunchAgents/org.ntroppo.ntpo.service.plist`.

For connecting another device to a running server, see
[remote access](./remote-access.md).

## Reclaim database space

ntpo removes superseded internal history on its own while it runs; your
conversations are kept. Databases created before this shrank automatically
still hold the freed space on disk until a one-time offline repair returns it
and turns on automatic shrinking. Settings > Storage (web and desktop) or
Settings > Maintenance (mobile) suggests the repair when at least 1 GiB can be
reclaimed.

Run `ntpo doctor` on the machine that hosts the environment. It reports the
database size and the space it can reclaim, then asks which repairs to run;
pass `--fix` to run the recommended ones without a prompt (for scripts), or
`--dry-run` to only report. An installed background service for the same data
directory is stopped for the repair and started again afterwards, also when
the repair fails. Quit a server you started by hand, or the desktop app, first:
the repair refuses to touch a database that is in use and names the server
process when it can. A server started for the same data directory waits or is
refused until the repair ends. Use `--base-dir` for a different data directory.

The repair's time grows with the size of the whole database and can exceed an
hour on a large database or a slow disk; `ntpo doctor` shows each step as it
runs. It rebuilds the database through a temporary copy, so it needs free
space of about the database's size twice over: once in the system temporary
directory (`TMPDIR` or `/tmp` on Linux and macOS) and once next to the
database for its write-ahead log.

If you upgraded from a version before 0.1.0, its database (`state.sqlite`) is
still kept next to the current one so you can roll back. `ntpo doctor` offers to
delete it, but never selects that repair for you and `--fix` skips it: once it
is gone, a version before 0.1.0 starts with no threads or settings.
