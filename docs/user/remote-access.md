# Remote access

> Use direct pairing for v0.1.3. Managed ntpo Connect and native mobile apps are unavailable.

Connect a phone, browser, or another desktop app to ntpo running on a different
machine. That machine must stay running and reachable while you work.

## Sync your personal desktops without an account

Choose a personal computer that runs the desktop app when your devices need
to sync. Use the same version of the CLI and desktop on both computers.
Run these commands locally in your terminal. In a source checkout with a
built server, replace `ntpo` with `node apps/server/dist/bin.mjs`.

1. On the host, run `ntpo app --personal-sync start`.
2. On your other computer, add the host in **Settings → Connections** using
   direct HTTPS pairing. [Tailscale HTTPS](#tailscale-https) works. Only pair
   computers you trust with normal ntpo access to your host. That pairing
   grants permissions beyond settings sync.
3. On the other computer, run `ntpo app --personal-sync status`. Copy the
   host's ID from `directDevices` and run `ntpo app --personal-sync join=ID`.
4. Run `ntpo app --personal-sync status` on the host. Compare the pending
   device name and six digits on both machines. Only if they match, run
   `ntpo app --personal-sync approve=CODE` on the host within five minutes.

Both apps sync automatically while connected. The first connection takes
the host's preferences and combines both sets of registered SSH aliases.
Afterward each desktop sends changes since its last sync. For conflicting
edits to one setting, the last change accepted by the host wins. The shared
preferences include language, text size, layout, keyboard behavior, project
sorting and automatic thread archiving.

Each machine resolves registered aliases against its own SSH configuration.
An alias must match locally to appear as a usable SSH target. Check
`registeredAliases` in `status` for names missing on a new machine. If the
list continues, run `ntpo app --personal-sync status=OFFSET` with the
`nextOffset` value. Alias names can reveal machine names. The sync data
excludes SSH config files, keys, passwords, service logins, project paths and
research data. SSH compute hosts and proxy routes cannot participate in
personal sync.

Use `ntpo app --personal-sync remove=ID` on the host to reject a request or
revoke a member using its ID under `members`. Run
`ntpo app --personal-sync disconnect` on a member to leave or on the host
to stop the group. If a member leaves offline, remove it on the host too.
Existing local settings and SSH selections remain. Revoke ordinary pairing
separately when retiring a device.

## ntpo Connect (coming soon)

ntpo Connect is coming soon. Managed tunnels are unavailable. Connect your devices with direct pairing, [Tailscale HTTPS](#tailscale-https),
or [SSH](#desktop-managed-ssh).

`ntpo connect` and its subcommands print
"ntpo Connect is coming soon. Use `ntpo pair --tailscale` to connect a device over Tailscale."
and exit successfully without changing your connection settings.

Previously linked servers start normally and keep their stored link dormant.
Saved environments with only an ntpo Connect route show as unavailable; add a
direct or Tailscale route, or forget the environment in connection settings.

For invited builds with ntpo Connect enabled, open the ntpo Connect account page and choose
**Delete account**, or visit the hosted app's `/account/delete` page. Verify with MFA within ten
minutes. Relay data is deleted first; refresh status to resume, then finish deleting the sign-in
account. If the final identity step fails, sign in to the same account and resume. Machines with
unconfirmed cleanup can keep existing local sessions until they reconnect or you unlink them
locally. Older machines need an update or local unlink; a machine offline until beta ends needs
local unlink. Local projects and independent connections stay on your machines.

## Connect your phone to a hub

The ntpo phone app is not available yet, so **Settings → Connections** does not offer phone
pairing. Until then, open the web app [in your phone's browser](./install.md#mobile-app). The steps below
apply only to builds that have phone pairing [turned on](./notes.md#enable-notes-for-development-or-a-demo).

A hub is the one ntpo server your phone pairs with, ideally a machine that stays
on. The phone and the hub must be on the same tailnet, so install Tailscale on
both and sign in to the same account.

On the hub's desktop app, open **Settings → Connections** and choose **Show
phone QR** in the **Connect your phone** card. If other devices cannot reach the
computer yet, the dialog offers **Turn on Network access**; once Tailscale is
running but Tailscale HTTPS is off, it offers **Turn on Tailscale HTTPS**. Each
asks you to confirm because ntpo restarts to apply it, then ntpo reopens the QR
dialog. Without Tailscale HTTPS the dialog offers a tailnet or local network
address only after you choose one. On a hub without the desktop app, run
`ntpo serve --tailscale-serve`, then `ntpo pair --tailscale` to print a QR code.

The phone reaches only the hub itself, not the machines in its
[device list](#hub-devices).

On the phone, open ntpo and tap **Scan QR code**, allow camera access the first
time, and point the camera at the hub's QR code. The app connects as soon as it
reads the code and opens the hub's sessions. To type an address and pairing code
instead, open **Advanced → Enter address manually**.

These QR codes are ntpo app links. Scan them from inside ntpo; scanning one with
the phone's camera app opens ntpo's scanner, and you scan once more there. QR
codes printed by older T3 Code versions still scan. Browsers use the
`Pairing URL` printed next to the QR code.

If pairing fails, the app shows three checks and stops at the first one that
failed:

1. **Tailscale** (or **Network** for a non-tailnet address): the phone could not
   reach the hub. Turn on Tailscale on the phone and sign in to the hub's
   tailnet, or check that the hub is awake.
2. **Hub responds**: something answered, but not as an ntpo hub this app can use.
   Check the address and update ntpo on the hub.
3. **Pairing code**: the hub rejected the code. Codes work once and expire; show
   a new QR code on the hub.

To switch to another hub, open **Settings → Environments → Change hub** on the
phone and scan the new hub's QR code. The old hub is removed from the phone
after the new one connects. To keep several servers on the phone, use
**Settings → Environments → Advanced → Add another server**.

## Pair over a LAN or private network

Use direct pairing when the other device can reach the host's network address.

On a desktop host, open **Settings → Connections → Authorized clients** and
choose **Create link**. If other devices cannot reach the computer yet, the dialog offers to
turn on Network access or Tailscale HTTPS; ntpo restarts and reopens the dialog. Create the link with an address the
other device can reach. Turn network access off with the **Network access**
switch in the same place, which also restarts the desktop app.

For a command-line host, replace `<private-ip>` with the host's LAN or tailnet
address:

```bash
ntpo serve --host <private-ip>
```

If a server is already running, generate a fresh link without restarting it:

```bash
ntpo pair
```

Scan the QR code from the ntpo app on your phone, or paste the pairing URL into
**Settings → Connections → Add device → Tailscale (ntpo server)** on web and desktop. On mobile,
saved servers are under **Settings → Environments**. A loopback address
such as `127.0.0.1` reaches only the device opening the link.

On a computer with the ntpo desktop app, you can open the `App link` that
`ntpo pair` and `ntpo serve` print (an `ntpo://pair` link) instead. The desktop
app asks you to confirm the server address, then adds it. `t3code://pair` links
from older T3 Code versions work the same way.

If your HTTPS endpoint uses a certificate from your own certificate authority,
install that CA on Android as a **CA certificate** in its security settings; the
Android app then trusts it.

Pairing authorizes that device for future connections. Use a fresh one-time link
for each new device; you do not need the original token to reconnect. Links
created in Settings can only be copied from the client that created them while
its Connections page stays open. If you leave or reload that page, create
another link to share.

### Reach one machine several ways

A machine can have more than one route: LAN, Tailscale, another VPN, a public
URL, or SSH. Tailscale shares its `100.64.0.0/10` address range with
other VPNs such as Cloudflare WARP, so an address in that range shows as VPN
unless the machine confirms it is on Tailscale. To add a route, choose **Add
route** in the machine's route list.
A pairing link for a saved machine is refused when it comes from an address
that machine does not have yet; add that address with **Add route** instead.
Pairing again over an address the machine already has still works. A new route
is placed by speed, in that order, and you can reorder routes at any time.

While connected through a paired address, ntpo also learns the
machine's current LAN and Tailscale addresses and adds them as routes. When the
machine's LAN address changes, for example after it joins another Wi-Fi network,
the learned route follows it. The machine must allow network access for its LAN
address to be learned. The [background service](./background-service.md#local-network-access)
allows it on private networks by default. You can reorder a learned route, but not remove it; it
goes away with the route it was learned through, or when the machine stops
reporting that address.

ntpo connects over the first route that answers. Away from home, a LAN
address that does not answer is checked briefly and skipped. It is only tried
again, after the other routes, if none of them connect. While connected over a
later route, ntpo checks the earlier ones when your network changes, when you
return to the app, and every minute, and moves back as soon as one works.
A route whose machine refused this device's sign-in is marked **Sign-in refused**; pair that address again with **Add route** to use it.

On web and desktop, select the route count under the machine's name in
**Settings → Connections** to see its routes. Drag a route to change the order,
or remove it. On mobile, open the machine under **Settings → Environments** and
choose **Edit**.

Open **Permissions** next to **Routes** in web or desktop, or **Your permissions**
in the mobile route details, to see what your current connection can do on that
environment. For a remote environment, this is in its route details. Permissions
shown there apply only to the route marked **In use**; other routes are not
checked.

### Balance new threads across machines

Auto balance is off by default. On web and desktop, enable it in
**Settings → Connections → Load balancing** to automatically choose a machine for
new threads in projects grouped across connected environments. The section
appears once two or more machines are switched on.
Each machine starts at **Normal**. Choose **Prefer** to favor it when it has CPU and
memory available, **Less often** to reduce its share, or **Manual only** to exclude
it from automatic selection. These are preferences, not fixed traffic percentages.
Preferences are saved separately in each client.

The composer checks eligible machines when choosing a draft's environment, then keeps
that choice stable. Choose **Auto balance** again to check current resources, or choose
a specific machine to override it. Choosing a branch or worktree also keeps the draft
on that machine. Existing threads stay where they started. If resource checks are
unavailable or all eligible machines are full, choose a machine manually to continue.
Mobile keeps its manual environment selection.

Agents spread their own work too. When more than one machine is connected, an
agent checks each machine's load, providers, and sign-ins before starting
parallel or heavy work, starts each piece on a machine with room for it, and
keeps work that needs your browser or local files on the machine you are using.
It skips machines that are unreachable, cordoned, or need an update, and never
starts a Boat cloud machine unless you ask. Its final report says which machine
ran what.

### Tailscale HTTPS

Join both devices to the same tailnet. In the desktop app, enable **Tailscale
HTTPS** in **Settings → Connections**. Turn it off there to remove that route.

On Windows, Hyper-V and WSL can reserve blocks of ports. ntpo refuses a reserved
Tailscale HTTPS port and suggests a free one. **Settings → Connections** says when
the port is reserved, rather than that Tailscale is down. To see the reserved
ranges, run `netsh int ipv4 show excludedportrange protocol=tcp`.

The desktop app, and `ntpo serve --tailscale-serve`, re-apply that HTTPS port
each time they start and keep trying until Tailscale is running, so the address
stays the same across restarts. A mapping left by `ntpo pair --tailscale` on
another port stays until you remove it with `tailscale serve --https=<port> off`.
If that HTTPS port already serves another running server or app, ntpo leaves it
alone; a mapping to a server that has stopped is taken over within a minute.

To start a command-line server with Tailscale HTTPS:

```bash
ntpo serve --tailscale-serve
```

For an already-running server:

```bash
ntpo pair --tailscale
```

The pairing link uses an address such as `https://machine.tailnet.ts.net/`.
The mapping created by `pair --tailscale` persists across restarts. Remove its
default-port mapping with:

```bash
tailscale serve --https=443 off
```

If that port is already in use, choose another with
`--tailscale-serve-port`. See `ntpo pair --help` for other pairing options.

### Connect a browser

Open the direct pairing URL in a browser that can reach the server. For a
secure address on your tailnet, use [Tailscale HTTPS](#tailscale-https).
On mobile, an IP address entered without a scheme uses HTTP, so include
`https://` when your server uses HTTPS.

## Desktop-managed SSH

In the desktop app, open **Settings → Connections → Add device**, choose
**SSH**, and pick a host from your SSH config or type an address such as
`user@example.com`. ntpo starts or reuses a server there and opens the port
forward for you. Projects, provider credentials, and agent work stay on the
remote machine.

In **Connections**, **SSH config** identifies an alias from your SSH
configuration. **Saved** identifies a device already added to ntpo. Expand
**Connection details** for routes and permissions. If a connection fails,
the error and available recovery actions appear in the device row.

To reach machines that accept no incoming connections, such as a laptop behind
NAT or a cloud box, join them with Pen and pick their `pen-<name>`
hosts here.

Before it installs anything, ntpo checks the host and shows one line per check:
whether it answers (including Tailscale), its host key, sign-in with your SSH key,
the operating system, free disk space, and whether an ntpo runtime is available for
that platform. On a host that has never run ntpo, the runtime check also considers
the newest compatible published release, using the same rule as installation.
A check that fails says what to change, often with a command to copy, and
**Check again** runs them again. **Connect** turns on once nothing is left to fix. A host ntpo has not seen before shows its fingerprint for you to
approve first. If you approved a host but its checks still fail, **Forget host** in the
same dialog removes the SSH entry and pinned key ntpo added. Agents run the same
checks and get the same results.

ntpo signs in only with SSH keys or your ssh-agent. If a host turns your key down
and would ask for a password, the sign-in check says so and offers an
`ssh-copy-id` command: run it once in a terminal on this computer, enter the
password there, then choose **Check again**. For a host from your SSH config, the
user, port and key come from that file; change them there.

The remote host must be Linux, an Apple Silicon Mac, or a Windows machine set up
as described below, with `tar`, `sha256sum` or `shasum`, and
`git` for project work. Linux needs glibc 2.27 or newer, such as Ubuntu 18.04,
Debian 10 or RHEL 8; an older server still works for terminals and workspaces,
but agents cannot run there. Some provider CLIs need a newer system than ntpo
does. A minimal install may also need `libatomic1` (`sudo apt install libatomic1` on Debian and Ubuntu). Set up provider CLIs and sign-in with
[provider sync](#providers-on-your-machines) or follow [provider setup](./install.md#providers)
on that host. ntpo keeps its server, launch state,
and data under `~/.ntpo`, apart from any T3 Code install in `~/.t3`. A fresh host
does not need the desktop app or Node.

A Windows host works when its OpenSSH server uses Git Bash as the default shell
(the OpenSSH `DefaultShell` setting pointing at Git for Windows' `bash.exe`).
ntpo starts its server outside your SSH session so it keeps running after you
disconnect, which means the server gets your Windows user environment rather
than the SSH session's: provider CLIs must be on your Windows `PATH`. After an
app update, a Windows host moves to the new version only from an ntpo release;
a server started from a source checkout must be stopped before reconnecting.

### Download the SSH runtime

The SSH runtime archive must match the connecting app's version and the host's
platform. The v0.1.3 archive targets Linux ARM64. After publication, run the following in an empty directory with GitHub CLI authenticated to an account with repository access.

```bash
gh release download v0.1.3 --repo ntroppo/ntpo --pattern ntpo-0.1.3-linux-arm64.tar.gz --pattern ntpo-0.1.3-runtime.json --pattern SHA256SUMS
sha256sum -c SHA256SUMS
```

Both files listed in `SHA256SUMS` must report `OK`. Stop if either check fails.
For an offline first connection, pre-stage the matching archive in the connecting
machine's ntpo home under `runtime/archives/`, with its matching
`<archive>.sha256` entry from `SHA256SUMS`. Authentication alone does not make an
archive for a different version or platform compatible. Connections shows the
current setup step and reports when the matching archive cannot be obtained.

When the host is asleep or off the network, its connection shows **Unreachable**
and ntpo keeps retrying, sooner when this computer wakes or joins a network.
Agent work on the host keeps running while you are away. A rejected SSH key, a
changed host key, or a runtime that refuses this app stops retrying until you
choose **Reconnect**; the connection's status says what to fix.

To stop a host from falling asleep between jobs, set **Settings → General → Keep
computer awake** to **Always** for that server. The default keeps it awake only
while agents work. On Linux, the system may refuse a manual Suspend while ntpo
keeps it awake.

### Recovering a watched thread while its host is offline

Ask the launching agent to enable checkpoint copies for a remote watch with
`ntpo_call {path:"thread.watch", args:{host, threadId, checkpointReplication: "on"}}`. To set
the policy for an entire host, use
`ntpo_call {path:"thread.replication_set", args:{host, checkpointReplication: "on"}}`.
Turning the host setting `"off"` stops new copies for both channel tasks and ordinary
watches. Existing channel tasks keep their previous default when the setting is omitted;
ordinary watches require opt-in. Recovery is owned by the launching ntpo thread;
launcherless webhook watches keep their existing reporting behavior. These operations
require full access, and changing the
host policy also requires permission to write settings. Checkpoint replication and recovery are unavailable while permission profiles are enabled; profile ceilings and lane accounting are not yet supported by these operations. Remote capture and recovery use only
an existing authorized connection; reconnect explicitly if its session is missing or expired.

Copies are taken after completed checkpoints, not continuously. The `thread.watch_list` and
`thread.status` paths show the latest copy and any skipped capture. To recover, ask the
launching agent to call `ntpo_call {path:"thread.handoff_host"}` with `fromReplicatedCheckpoint: true`, the
source `host` and `threadId`, the copy's run as `expectedRunId`, and a registered
`destinationProjectId`. Add `destinationHost` for another machine; omit it to recover here.
The destination must already be ready, identify the same repository, and use an enabled
provider that runs in its local worktree; cloud providers are not recovery destinations. The destination must also have the shared base commits; if they are missing, fetch them
there and request recovery again. Recovery does not fetch from or contact the source.
Automatic moves remain off.

Recovery starts a new thread in an isolated worktree with the copied unpushed commits and
uncommitted file contents. Staging selections are not preserved. It carries bounded
conversation context, not the provider's full session or attachments. Copies are limited to
8 MiB; snapshots containing excluded or oversized new files are skipped. Turning copying off
discards in-flight copies and keeps the last admitted copy. Recovery refuses copies older than
seven days. Older checkpoints without completeness evidence, nested repositories and submodules
are not eligible; complete another supported checkpoint before relying on recovery.

A refused destination can be corrected and requested again. A known successful recovery is
returned on retry even if that destination is now offline. Checkpoint contents expire
independently of the small recovery records, so an existing launch can still be reconciled.

The disconnected source may still perform external actions. ntpo fences its reports and
tries to interrupt only its recorded old run after reconnecting; this does not guarantee
that external side effects happened only once. Interruption waits while the launcher is in
plan mode or its authorized connection is unavailable. If recovery reports `launch_unknown`, retry
the same recovery to reconcile it rather than starting a separate launch. An empty destination
thread is not proof that its recovery run started.

On Linux and macOS hosts, provider CLIs must be on the `PATH` of a
non-interactive login shell there; check with:

```bash
ssh user@example.com 'sh -lc "command -v claude codex"'
```

The machine that owns your SSH connection keeps the host's ntpo runtime at its
own version. The host does not need the desktop app. In **Settings → Connections**,
check the SSH connection's runtime status and choose **Update runtime** to retry an
update. A busy compatible runtime stays available while the update waits.

Choose **Update now** and confirm to update immediately. Running agent work gets up
to a minute to finish, then continues on the new version. **Cancel** leaves the
runtime running as before. Agents can request an update that runs when the
runtime is idle. If the new version fails to start, ntpo restores the previous one.

Runtime archives come from published ntpo releases or a configured release mirror.
If this app's own version has no archive (a development build, for example) and
the host has never run ntpo, ntpo installs the newest published runtime that works
with this app instead. The connection then shows **Running <version> · Upgrade to
<version> deferred** and ntpo retries the upgrade every 10 minutes. A host that
already has ntpo data never gets a different version this way. When nothing
usable exists, the status says so and names the one thing to do. ntpo does not
replace a newer runtime; update the machine that owns the SSH connection instead.

A server that ntpo cannot confirm it launched, or that cannot restart itself,
is left running. ntpo keeps using it if it is compatible; otherwise, stop it on
the host and reconnect. When two computers update the same host at once, the
second retries after the first finishes. If an interrupted update left the host
locked, the error names the file to remove after you check that no other ntpo
app is updating it. Removing the connection leaves ntpo's server running on the
host. Ask an agent to forget the host and stop its runtime when idle, or use
**Forget host**. ntpo stops only an idle server it owns; remote projects and files stay.

Each desktop app keeps one session on the host for its SSH connection and reuses
it when it reconnects. Revoke sessions you no longer use in **Settings →
Connections** on the host, or on a headless host with `ntpo auth session list` and
`ntpo auth session revoke <id>`. A desktop that can still sign in over SSH pairs
again on its next connect.

For Antigravity's Google callback on a remote host, see
[remote sign-in](./providers-antigravity.md#sign-in-from-a-remote-device).

### Use a terminal on a device

In the desktop app, choose a device from your SSH config. Select a live tmux
pane to open an interactive terminal in the top tab bar. Switching tabs keeps
the connection open. Selecting the same pane again returns to its tab. Other
clients sharing that tmux session may see the selection change. Closing the
tab detaches this client and leaves the session running.

To carry on a Claude Code or Codex session from tmux as a ntpo thread, choose **Continue in chat** on
its pane. The server needs ntpo. ntpo imports the conversation that pane has open and brings the
thread back if you deleted or archived it. Codex does not say which conversation a pane has open, so
ntpo asks you to choose when several are recent.

To end a session, select the trash button beside its name and confirm. Every program in the
session stops, and a deleted session cannot be restored.

Select a background job or a retained, exited pane to read its log. To link a
running pane to a project, choose **Link to project** and select the pane.
Linking a pane reads only session metadata.

**Open terminal** opens a regular SSH shell. Closing it disconnects that shell.
**New task** starts a persistent tmux session or, on a host without tmux, prompts
for a single background command. No ntpo server is required on the host.

### Providers on your machines

Open **Settings → Connections → Providers on your machines** to compare installed
provider versions and sign-in status on this machine and connected SSH hosts.
Choose **Sync to other hosts…** for a provider and select your destination
machines. ntpo installs each CLI from the vendor's npm package, matching this
machine's version by default, or installing the latest if it is absent here, so
the host needs Node.js and npm. Cursor has no npm package: on macOS and Linux ntpo
downloads the Cursor release it pins and checks its SHA-256 before unpacking it,
and stops without installing anything if the download does not match. Install
Cursor on Windows yourself. ntpo never pipes a vendor's install script into a
shell. A host whose ntpo is too old to promise this is not asked to install
Codex, Claude or Cursor; update ntpo there first. Each host reports what it
installed and the version it then found.
Choose **Update runtime** for a host whose ntpo is too old, or **Prepare host**
if its runtime is stopped, then retry.

Before a thread starts on another machine, ntpo there checks that the provider's
CLI is installed. If it is missing, the launch is refused before any thread is
created, with the machine's name and the sync to run. Settings → Hub shows the
same thing on each machine's row, and machines without that CLI are left out
when ntpo picks where to run new work. A thread whose CLI disappears later says
so; install the CLI and retry that thread.

Each host installs and starts its own sign-in. Complete the offered device code
or vendor sign-in page, or finish in ntpo on that host. If a terminal step is
needed, run it on the destination: `claude auth login`, `agent login` (Cursor),
`grok login`, `opencode auth login`, or `pi` followed by `/login`. Codex uses
`codex login --device-auth`. An agent can request a sync; approve the request in
its thread before installation starts. This holds for every agent thread, full
access included. Signing in always stays with you.
Cancelling stops unfinished work; a
completed installation stays installed.

ntpo never copies credentials between machines. For headless Codex login,
[OpenAI documents copying `~/.codex/auth.json` as a fallback](https://developers.openai.com/codex/auth).
A person may do this between their own machines, treating the file like a
password; ntpo does not automate it.

Sync only to your own machines and sign in with your own account on each.
Never sign in to someone else's account or share yours.
[Claude's consumer terms](https://www.anthropic.com/legal/consumer-terms) forbid
sharing login credentials or letting others use your account; see also the
[Pro plan guidance](https://support.anthropic.com/en/articles/8325606-what-is-the-pro-plan).
[OpenAI accounts are for the individual](https://help.openai.com/en/articles/10471989),
and [use across your own devices is supported](https://help.openai.com/en/articles/8980438).
Cursor and xAI subscription policies: **needs confirmation**; no source has been
verified yet.

### A fresh VPS

Open **Settings → Connections → Add device → SSH**, or tell an agent to
“connect a new SSH host” and give it the address and SSH user. To use the server only for
its terminals and tasks, choose **Add device → Add a new server** in the desktop sidebar
instead; it adds the host without installing ntpo there. Check the displayed
host-key fingerprint against your server provider's record before approving.
The first approval also lets ntpo add its Include line to your SSH config. Approving
only pins the key; the checks run again before ntpo installs anything.
After **Connect**, the dialog closes and the host waits in the Connections list while
ntpo installs and starts its runtime, which can take a few minutes the first time. If
setup fails, the row keeps the reason with **Retry** and **Dismiss**.

ntpo uses SSH keys or your ssh-agent. If it creates a key, register the displayed
public key with your server provider or add it to the host. If the host only
accepts a password, run the offered `ssh-copy-id` command in a terminal on the
machine that owns this ntpo environment, then retry. Your password stays in that
terminal; ntpo does not collect it or run `sudo` for you.

ntpo prepares the runtime before checking providers. Provider diagnosis needs a
ready runtime; if preparation is still running or failed, check the host's status
and finish or retry setup first. After agent setup, ntpo checks provider CLIs and
sign-in on the remote host. Use [provider sync](#providers-on-your-machines) or
run the offered installation and sign-in commands there; signing in on your own
computer does not sign in the VPS. The desktop
connection row reports runtime setup.

Save the prepared host in the desktop app to see its environment in the sidebar.
With web or mobile alone, approve setup in the requesting thread. The host is then
available to that environment's SSH tools; adding it does not create a separate
sidebar environment on those clients.

If the host key changes, ntpo stops connecting. Check why it changed before
trusting it again. If you rebuilt the server, forget the host and add it again.
Forgetting removes ntpo's managed SSH entry and pinned key. It keeps your shared
SSH keys and the host's projects and files, and stops a runtime only when ntpo owns
it and no work is running.

### Start a worktree on a saved SSH host

Before asking an agent to start work on another machine, it can check registered
checkouts with `ntpo_call {path:"host.status", args:{host, repositories:true}}`. The inventory includes
local Git state; ahead/behind does not fetch from the remote, and unknown dependency
freshness does not mean dependencies are installed. An agent can pass the inventory's
origin key as `repository: {key, candidateHosts}` to `ssh.thread_launch` to
refuse an unverified checkout and report matching candidates. This check does not
copy uncommitted work or prepare stopped hosts. Use the canonical checkout path from
the inventory; diagnosis does not browse aliases or wake candidate hosts.

To give a worker sibling source code without mounting the sibling checkout, add
`references: [{mode:"snapshot", repositoryKey:"example.com/team/sibling", files:["src/api.ts"]}]`
to `thread.launch` or `ssh.thread_launch`. The worker receives the requested
committed text, including local unpushed commits; dirty files are excluded. Use `checkout`
from the inventory when more than one checkout matches, and `revision` to pin a local
commit. For an SSH launch, an omitted source `host` means the selected host; `host:null`
means the caller's machine. The source must already be ready and support snapshots.

`repository.snapshot` previews the same read. Capturing source requires an existing
file-read grant or full-access caller authority, checked again before returning content.
Snapshots support up to eight files, 16 KiB per file, 32 KiB per repository and 64 KiB per
brief. Secret paths and credential-like assignments (including prefixed keys such as
`DB_PASSWORD` and `AWS_SECRET_ACCESS_KEY`, with quoted or unquoted values after `:` or `=`), symlinks, submodules, binary content
and partial clones are refused. This copies data only: it grants no source filesystem or
host credential, and does not restrict permissions a worker already had.

In the desktop app, save the host in **Settings → Connections**, then open a new
thread in a project on this device. In the workspace menu, choose **Worktree on SSH**
and the saved host. Send your message to start the thread there.

ntpo copies the project's commits and current tracked and untracked changes into
`~/.ntpo/repos` on that host, then creates a new worktree. Untracked files that Git
ignores (such as `.env`) stay behind; files already committed travel with the history.
Provider credentials stay on their machines, and the thread belongs to the
remote environment. Use SSH keys or an ssh-agent; password prompts are unsupported.
The new worktree's setup script follows that host's own project script settings; if the
host has no setup script configured, install dependencies there yourself.

The secret-file check is an early warning for common newly added credential filenames.
It does not scan tracked files or commit history. Keep secrets out of the project
before copying it. If a launch response is lost, the thread may already have started;
check that host's threads before sending again.

To bring committed work home, open the remote thread and choose **Fetch branch to
this device** in **Git actions**, or search for it in the command palette. The result
shows a local ref you can inspect in the original repository. See
[Fetch a branch from an SSH worktree](./source-control.md#fetch-a-branch-from-an-ssh-worktree).

To move a thread you already started, choose **Continue on SSH host…** in the thread's
menu or the command palette, pick the saved host, and optionally say what to do next.
ntpo copies the thread's worktree the same way, including uncommitted changes, starts a
new thread on that host with a summary of the conversation, and leaves a note in the
original thread pointing to it. Wait for the current turn to finish first; a running
thread cannot be moved. Your local worktree is left as it was, so you can keep working
here or fetch the remote branch back later.

SSH worktree creation and fetch-back are available in the desktop app. The remote
thread can also be followed through an existing web or mobile connection.

### Let an agent start work on another machine

An agent can also start a thread on another computer over SSH. Ask it, for
example, to "run this in ~/work/api on mini". It lists the hosts in this
machine's `~/.ssh/config` and `known_hosts`, browses folders and Git worktrees on
the one you name, and starts a thread there in that folder or in a new worktree.
The folder becomes a project on that machine, and the thread runs in that
machine's own ntpo, which is started the same way as above if needed.
An agent can also move a thread there, uncommitted changes included, when you ask
it to "continue this on mini"; it does so as the last step of its turn.

Only SSH keys or a running ssh-agent are used; a host that asks for a password
is refused. Starting a thread needs a full-access thread or a full-access
outside agent. To watch the new thread, add the same host under
**Settings → Connections**, or ask the agent to add it for you. On that machine
itself, a thread started while the ntpo app is open runs in the app's own server
and appears in the app like any other thread. Without the app, ntpo starts a
background server there, and the app lists its threads under **Headless server**
while that server is running. Each start
issues a 12-hour sign-in on that machine, listed with its other clients. A
machine running an older ntpo
only accepts approval-required threads in folders that are already projects
there.

An agent can also list, add, and remove the devices on this hub (see
[Hub devices](#hub-devices)), including on a headless
`ntpo serve` with no desktop app. Adding uses only SSH keys or ssh-agent, never a
password, and needs a host where ntpo has run before; prepare a new host first.
Adding a device that is already listed returns it. Adding and removing need a
full-access thread or a full-access outside agent. While the desktop app runs on
the same machine, the agent's change is also saved in its
**Settings → Connections**, so the device's threads show up in the sidebar.

Adding a host and saving its connection are one step for an agent: it runs the
same checks as **Add device → SSH**, asks you to approve a new fingerprint, and
saves the connection once the checks pass. A new fingerprint needs approval in a
ntpo thread; an outside agent can save an already-trusted host. Without a desktop
app on that machine, or from an agent without full access, it prepares the host
and tells you the connection was not saved.

The agent that started the thread can follow it from here: it waits for the
thread to finish, reads its messages and the result its agent recorded (outcome,
pull requests, tests, and commits), sends it follow-ups, or stops it, and it
can list threads across this machine and the ones it is connected to. The
remote thread cannot report back on its own, so ask the starting agent to wait
on it. Sending to or stopping a thread on another machine needs an agent in the
default interaction mode, and that machine still refuses threads that run with
broader permissions than the agent has.

**Settings → Connections → Remote launches** lists the threads each connected
environment started or watches on other machines, grouped by SSH host, even
when this app runs on a different computer from the one that started them. A
thread opens from there once this app is also connected to its machine. In the
desktop app, **Connect** adds the host over SSH using the same host name. A
thread started from another machine shows **Launched by** with that machine's
name in its header, also when the launching thread is not open here. A message
an agent sends to a thread on another machine shows **Sent by** with the sending
thread's name; it opens that thread while this app is connected to its machine.
The name is how the sending machine described itself, so treat it as a label,
not as proof of who sent it.

When the machine a thread runs on stops answering, the thread leaves Fleet and
Remote launches shows how long its host has been unreachable. ntpo keeps trying,
and after a day of trying without an answer it stops following the thread (time
this machine spends asleep or off does not count), tells the agent
that started it, and frees the capacity it held; the thread may still be running
there, and ntpo follows it again if the host answers. **Dismiss** next to such a
thread stops following it at once, without the host. The agent that started it
can do the same with `ntpo_thread_unwatch` and the host once the host has not
answered for 15 minutes. Forgetting the host
does not dismiss its threads. Sending to a dismissed thread follows it again.
A delegated task on such a host fails after that day instead, and stays failed
if the host answers later.

### Link an ntpo server for agents without SSH

When the other machine already runs ntpo on its own, such as a headless server
kept up with `ntpo service install`, and this machine reaches it over
Tailscale or your LAN, agents can use it without SSH. On that
machine, create a pairing link that can only grant agent access:

```sh
ntpo pair --tailscale --scope orchestration:read --scope orchestration:operate
```

Leave out `--tailscale` when the server already listens on an address this
machine reaches. Give an agent here the printed pairing URL, for example "link
https://mini.tailnet.ts.net/pair#token=… as mini". The code works once and
expires after five minutes. From then on agents use `mini` as the host for
projects, threads, worktrees and host status, start threads there, and include
it when they list threads across machines.

A link can do at most what you allow when linking. It is Supervised by default;
read-only links cannot start or change threads. Agents start threads only in
folders that are already projects on that machine, so add the project there
first, for example from the ntpo app connected to it. An agent whose own permission
mode is lower than the link's cannot change anything through it. A link cannot
answer approval requests, and folder browsing and runtime updates still need SSH.

A link lasts 30 days; link again with a new code to renew it. Removing a link
forgets it here. To end it on the other machine at once, revoke **ntpo on …** in
that machine's **Settings → Connections → Authorized clients**. To watch its threads yourself, add
the machine under **Settings → Connections** with a pairing URL from `ntpo pair`.

<a id="devices-on-this-hub"></a>

### Hub devices

The ntpo server your phone or browser pairs with keeps one list of the machines it
reaches: SSH hosts you add, ntpo servers you link, and its cloud machines. Every
client paired with that server sees the same list, and a device added on the
desktop appears on the phone right away. It works the same on a headless
`ntpo serve`.

Find it under **Settings → Hub devices** in the mobile app, or ask an agent to
list or change it. Add an SSH
host by its alias from this machine's `~/.ssh/config`, or add another ntpo server
with a pairing URL from `ntpo pair`. A machine reached two ways, for example
over SSH and as a linked server, is one device with two routes.

A hub that is in a Pen mesh also lists the
other members by itself and removes them when they leave. Those routes only attach
to an ntpo the machine already has.

**Check** asks each route whether it answers. It never starts or extends a cloud
machine: a stopped one shows as offline. Cloud machines are removed from
**Settings → Connections → [Cloud machines](#cloud-machines)**, not from this list. Removing a saved connection in the
desktop sidebar does not remove the device from the hub.

### Cloud machines

ntpo can create [Boat](https://boat.dev) cloud machines and use them like any other
SSH host. In **Settings → Connections → Cloud machines**, paste a Boat API key and agree
to one `Include ~/.ssh/ntpo-cloud/*.conf` line at the top of this computer's
`~/.ssh/config`. Create the key with Boat's `ci` preset (`boat api-key create ntpo
--preset ci`), which can create, resume and delete the machines it made and connect
over SSH. A `full-sandbox` key cannot create or resume machines. The key stays on the
ntpo server that owns the machines.

Create a machine with a name, a size and an auto-stop time. It appears as
`boat-<id>`, which you can open from **Connect**, pick as an SSH host for a thread, or
give an agent. Boat bills the machine while it runs:

- **Stop** saves its disk as a snapshot that Boat keeps for about 14 days.
- **Resume** starts it again, and billing with it. Browsing, launching a thread or
  continuing a thread on a stopped machine also resumes it. Listing hosts, checking host
  status and following a running thread never do.
- **Delete** removes the machine and its data from Boat permanently.

Each use you start pushes the auto-stop time out again, but work that keeps running on
its own does not, so choose an auto-stop time that covers it. Boat gives a resumed
machine a new address and host key; ntpo refreshes and pins both before it connects.
Fleet shows a cloud machine only while it is in use or billing; this list keeps every
machine, stopped ones included.
Removing the key keeps the machines listed, so you can still find ones that may be
billing. Machines belong to the ntpo server that created them; open them from that
server.

## Browser on a remote environment

Browser tabs belong to the environment, so you and your agents see the same
tabs from any device. The desktop app shows its own environment's tabs
directly. Every other device, and the desktop app for other environments,
streams them from the host. Agents keep using them while no device is
connected, and `localhost` addresses reach servers on the host.

The first tab downloads a headless Chrome, about 120 MB, into the ntpo home. It
is the same browser [HTML renders](html-renders.md) use, so a host downloads it
only once. Some Linux hosts need [setup](#browser-host-setup) before it can
start.

Agent tabs have separate storage and share a Chromium process. Take control before
typing into an agent's tab, then release control when you want the agent to
continue. Read-only connections can watch without changing the page.

While you have control, the tab works with your device: text the page copies or
cuts goes to your clipboard, a file picker on the page opens your device's
picker, and a finished download is offered for you to save. Popups such as
sign-in windows open as their own tabs. Downloads stay on the host until the
tab closes. Audio does not play on your device.

On a phone, tap the floating preview's corner dot to show its controls, then
**Pop into separate window** to keep watching in picture-in-picture over other
apps.

### Local servers

The browser lists ports held by processes your terminals started. ntpo
reads which process holds each port and never connects to it, so a
listed port opens as `http://localhost:<port>` and might not be a web page. For
an HTTPS server or a specific path, set the **Preview URL** on the project
script that starts it; ntpo checks that address and opens it as written.

To stop listing ports, set `NTPO_PORT_DISCOVERY=0` in the environment that
starts the ntpo server, such as
[`service.env`](./background-service.md#configure-the-service-environment) for
the background service, and restart it. Script preview URLs still appear.

### Browser host setup

macOS, Windows, and Linux desktops run the browser as is. Some Linux hosts need
one-time setup: Ubuntu 23.10 and later block the sandbox the browser runs in,
and minimal images and containers lack libraries it loads. When that happens,
the server says so at startup, and browser tabs and HTML previews show the
command to run on the host:

```sh
sudo ntpo browser setup
```

The server shows the exact line for how you started it, such as
`sudo ntpo browser setup`, and keeps your `PATH` when Node is installed only
for your user. Where `ntpo` is not on your `PATH`, such as with only the
desktop app installed, it names the full path of the app's own `ntpo` instead. It allows Chrome's sandbox with an AppArmor profile and installs
any missing libraries and system fonts with apt; pages that load without text
can mean the host has no fonts. It is safe to run again. Without `sudo`, it only
reports what it would change.

The browser runs in Chrome's sandbox by default. Chrome cannot start that sandbox
as root. If your ntpo server runs as root, run it as a nonroot user to keep
sandboxing enabled. `ntpo browser setup` does not fix this root restriction.

If you need to run as root, or cannot enable the sandbox on your host, set
`NTPO_SERVER_BROWSER_SANDBOX=0` in the **ntpo server's environment** and restart
the server. This disables Chrome's sandbox. For a manual launch:

```sh
NTPO_SERVER_BROWSER_SANDBOX=0 ntpo serve
```

For a systemd service, add `Environment=NTPO_SERVER_BROWSER_SANDBOX=0` under
`[Service]` in its configuration, run `sudo systemctl daemon-reload`, then restart
your ntpo service. Setting the variable in an agent's terminal does not change the
environment of an already running ntpo server.

## Connect an outside agent

Claude Code, Codex, ChatGPT and other agents ntpo did not start can drive
threads on an environment through its MCP server. See
[outside agents](./outside-agents.md) for setup.

## Manage or revoke access

On the host, **Settings → Connections** lets authorized administrators create
pairing links and revoke client sessions. Revoking an unused link prevents new
pairings; revoke a device's session to remove its existing access. An MCP request
that session still has in progress stops at once.

`ntpo auth session revoke <id>` does the same from the command line: the session
is refused at once, and a running server closes its open connections and stops
its MCP requests in progress within about 5 seconds. A command-line revoke of a
session that has already expired does not stop a request still running on it.
**Revoke others** in Settings stops the requests in progress on every session it
revokes, expired or not.

An agent whose request was stopped sees the call fail and has to sign in again.
Work the request had already handed to the server, such as a turn it started,
keeps running. More commands are listed by `ntpo auth --help`.

**Revoke others** keeps sessions signed in with the desktop app's built-in
credential, normally the desktop app on that computer, and sessions Pen members
hold; both are marked **Kept by Revoke others**. An MCP request a Pen member's
session has in progress keeps running. If you do not recognise a kept session or
suspect it, revoke it by itself in Settings, which also stops its requests in
progress. A Pen member's session whose sign-in has expired is no longer listed,
and nothing in Settings or on the command line stops a request it still has
running, so that request can continue until it finishes or ntpo restarts. After
you revoke the desktop app's session, quit and reopen ntpo on that computer.

A session with an open connection stays listed after its access credential
expires. **Settings → Connections** shows which sessions are connected;
`ntpo auth session list` cannot tell.

To choose a token's permissions, pass `--scope` once for each scope you want:

```sh
ntpo pair --scope orchestration:read --scope relay:read
```

The selected scopes replace the default permissions. The same option works with
`ntpo auth pairing create` and `ntpo auth session issue`; each command's
`--help` lists the available scopes. `ntpo pair` prints a link for the running server it finds: the
one in `--base-dir` when you pass it, otherwise the one in `NTPO_HOME` or the default ntpo
home. `ntpo auth pairing create` prints a pairing code, or a link when you add
`--base-url <url>`. Without `--scope`, pairing tokens and issued bearer sessions get the
full standard permissions, including managing access, which can be more than a
paired client's own **Create link** dialog offers.

A terminal or a full-access agent on the host can reach those as well, so a
client that should not manage access also needs to go without `terminal:operate`
and `orchestration:operate`.

A desktop app that shows several environments creates its **Create link** links
for its own environment. To pair a device with another one, create the link on
the machine that runs it, as above.

To change an existing client's permissions, create a fresh pairing link with the
scopes it needs. In a browser opened directly on the environment, open that link
to replace the browser's current grant. For mobile or a saved remote environment
in web or desktop, use **Add Environment** with the fresh link or code; pairing
the same environment replaces its saved grant. Reconnecting alone does not change
permissions.

Grouping checkouts does not combine their permissions. Shared project settings
require `orchestration:operate` on every member environment; actions on one
checkout use that checkout's permissions.

`source-control:write` covers direct Git and pull request changes made from the
client: pushing, switching or creating branches, cloning, and removing
worktrees. It does not restrict what a task does. Starting a task in a new
worktree still creates that branch and worktree with `orchestration:operate`,
and the agent it runs can use Git however the environment allows.

Settings changes, provider management, environment maintenance, and access
management can each be granted separately. New pairings without `--scope` include all of them. Existing clients keep the
permissions they paired with and can stay connected after an update, but newly
separated features may require pairing again with the permissions they need.
Older clients may show controls that the server denies. Create a fresh pairing
link to change a client's permissions.

`filesystem:read` allows browsing host files, opening workspace files, and viewing
local changes. Add `filesystem:write` to allow editing files or saving plans to
the workspace. These scopes control direct file access from the client.

Removing an environment from a device's connection settings only forgets it on
that device. It does not stop the server or delete its stored link.
Background-service [removal](./background-service.md#manage-the-service) is separate.

Treat pairing URLs and authorization codes as passwords. Do not include them in
screenshots, logs, or bug reports.

## Using the Desktop App as a Remote Only

If a computer should only drive work running elsewhere, turn off its local environment. In the
desktop app, open **Settings → Connections** and switch off **Local
environment**. ntpo restarts without a local server: no local agents or terminals run, WSL
backends stay off, and other devices can no longer connect to this computer. Your projects,
history, and saved connections are kept, and you keep working through direct pairing, Tailscale, or SSH.

Switch **Local environment** back on in the same place to restart with your previous local
settings.

When another ntpo reaches this computer over SSH while the app is open, it uses the app's own server, so
its threads and yours are in one place. When the app is closed, it starts a background server here
(`ntpo serve` on your `~/.ntpo` data), and the desktop app lists it as **Headless server**. Once
you open the app again, other ntpo installs move to the app's server as soon as the background server has
no running work; the background server itself keeps running, and its earlier threads stay under
**Headless server**. On Windows, other ntpo installs always use the background server, so their threads
appear only under **Headless server**. To hide it, switch off **Headless server on this computer**
in **Settings → Connections**. To stop it starting at all, remove this computer from the other
ntpo's SSH hosts.

If a desktop-managed server exits repeatedly in a short time, automatic recovery pauses. Slower repeated exits keep restarting and show one desktop notification per crash pattern. Choose **Server recovery…** in the desktop File menu to open the logs or, when recovery is paused, retry or stop the server. The pause survives restarting the desktop app.
