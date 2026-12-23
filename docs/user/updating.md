# Updating ntpo

In a desktop build that offers updates, save your work before choosing **Update**.
This downloads and verifies the update, then installs it and restarts ntpo without
another prompt. Follow the download progress in the sidebar.
Restarting can interrupt local tasks and disconnect SSH tunnels.

For a server, use the command below or download, verify, and replace the runtime
yourself. Staging a server update leaves the running server on its current
version until you explicitly restart it.

The app you use and the server running your agents can be on different machines.
Update the machine named in a version mismatch notice, not only the device you
are using to connect.

## Download, verify, and replace

1. Confirm the target machine's operating system, architecture, and required
   version before downloading. The v0.1.4 runtime archive covers Linux ARM64 only.
   Only the [Windows preview](#windows-preview-builds) desktop app updates itself.
2. After publication, sign in with repository access if the project is still private.
   Follow the [download and checksum commands](./remote-access.md#download-the-ssh-runtime)
   to obtain the archive, release manifest, and `SHA256SUMS`. Both checksum entries
   must report `OK`; stop if verification fails.
3. Keep the verified download separate from the running installation. Save a
   backup of your ntpo data and the current runtime before replacing anything.
   Review the release notes for compatibility before applying a different version.
4. Wait for active work to finish and explicitly approve stopping the affected
   server or desktop app. Replace its installed runtime with the verified release
   using the procedure for that installation. Downloading an archive does not
   switch an existing service to it.
5. Explicitly approve the restart, then start ntpo with the same data directory,
   connection options, and environment settings. Reconnect your clients and
   confirm the running version. Apply updates separately to other machines that
   still report a version mismatch.

## Command-line updates

Use `ntpo update [<version>]` to check the release repository, download and verify
the runtime's checksum, and stage it for use. Supply an exact version to select it,
or omit the version to select the newest release on the installed version's channel.
While the repository is private, authenticate with an account that has access.

- `--repository <owner/name>` selects the release repository and overrides
  `NTPO_RELEASE_REPOSITORY`.
- `--yes, -y` skips confirmation for preview builds. It does not approve a restart;
  running servers are not restarted.

When the installed version already matches, for example, the command reports
`ntpo is already on 0.1.4 (stable).`

If the update fails, the previous version is kept. After successful staging,
a server that is already running keeps using its current runtime until you
explicitly approve and perform a manual restart. The command identifies that
server by its address and process ID. Downloading and staging do not stop it.

## Windows preview builds

The Windows x64 preview checks ntpo's GitHub Releases for a newer preview
through the [GitHub CLI](https://cli.github.com/). Install it in its standard
location and run `gh auth login` for github.com with an account that can read
the ntpo repository. ntpo never asks for or stores your GitHub credentials.

A newer preview downloads by itself and is installed only after its SHA-512
checksum matches the release. By default ntpo then restarts to install it once
no agent is working. To change that, open **Settings → General → Updates** and
set **Update installation** to **Install on quit** or **Paused**. Earlier previews
started with updates paused; after updating they follow this default, so choose
**Paused** again if you want to approve each update.

## Before you update

Stopping or restarting a server disconnects its clients and can interrupt agents
and terminal commands. Only one server can use an ntpo home directory at a time;
keep the old server stopped while replacing its runtime and starting the new one.

**Settings → General → Continue threads after restarts** is on by default.
It resumes supported active threads after an update, crash, or machine
restart. Changes are saved to connected environments that support this setting;
update older servers first. If a supported environment was offline or has a
different value, use **Apply to all** in Settings after it connects.
ntpo must start again on that machine;
the setting does not enable automatic startup. Terminal commands may still be
interrupted, and threads without saved provider resume state need a new message.
A thread that finished its turn to wait on a subagent, a background task, or a
command or monitor the agent said it was waiting on is woken and told that this work
stopped. Other background shells and monitors, such as a dev server and its
watchdog, do not wake it; the thread learns about them with your next message.
A thread is not resumed while it waits for your approval, answer, or secret, or
while it is archived, snoozed, or settled. After three consecutive crash recoveries
of an unfinished turn, the thread waits for your next message. A completed turn or
a planned restart resets that limit.

Updates from the previous orchestration system preserve conversation transcripts but cannot carry
every kind of runtime history forward. Read [Threads from older ntpo versions](./thread-migration.md)
before continuing an important older thread.

## When versions don't match

A client and server must speak the same orchestration protocol. An incompatible
connection is refused with an update notice. Apply the required version manually
on the machine named in the notice, then reconnect.

For an SSH connection, the runtime must match the version of the machine that
owns that connection. Do not assume that updating the connecting app also updates
the host. A matching archive must exist for that version and the host's platform;
the current release's Linux ARM64 archive cannot update other platforms.

## If an update fails

Keep the previous runtime and data backup until the replacement starts and you
have checked your threads and settings. If it fails, record the error and confirm
that the archive matches the target platform and version. Do not repeatedly
restart a failing installation or run a second server against the same data.

### Recover an interrupted database restore

If the log reports **Database recovery required**, stop all servers using that
home, preserve the live database and any pre-update snapshot, and seek help before
replacing database files. Do not start an older runtime against data that a newer
release has already upgraded.

## Update providers

**Settings → Providers** shows provider updates for the selected environment.
**Update all** updates every outdated provider on every connected environment
at once. Hover it to see which providers it will update. A provider is left out
when any of its enabled, outdated instances offers only a manual update command,
or when its instances use different update commands, such as two instances that
run different CLI installs. Update those by hand, or point every instance of the
provider at the same CLI.

After a successful provider CLI update, ntpo refreshes model discovery for
every enabled instance of that provider using its own configuration. Connected
clients receive the refreshed catalogs automatically. The model catalog itself
is built into ntpo and is never downloaded.

Provider updates do not restart running chats. An existing session can keep
using the previous CLI until it ends. If discovery fails, check the provider
status and refresh it again.

## Mobile updates

Use a phone browser with the web client. Update the host serving it and reconnect the browser. There is no native mobile app in v0.1.4.
