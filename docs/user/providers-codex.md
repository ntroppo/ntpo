# Codex

Use your ChatGPT plan or an existing Codex CLI login to code in ntpo.

## Connect with ChatGPT

Connect during onboarding or in **Settings → Providers**. For a remote machine,
select that environment first. ntpo handles Codex installation; sign in on
OpenAI and allow sharing of your ChatGPT plan.

Manage shared usage and credits in ChatGPT through **Manage usage** in ntpo.
If a request uses a feature that ChatGPT sharing does not support, use another
provider for that request.

Fast and Ultrafast speeds are unavailable with this connection. To use the speed
options your account supports, [use an existing Codex login](#use-an-existing-codex-login).

When reconnecting, choose the same account in ntpo and on OpenAI's sign-in
page. Disconnecting stops running threads but keeps their history and lets you
reconnect later.

If remote sign-in cannot return automatically, paste the full URL from the final
localhost page into the sign-in panel, even if that page could not load.

## Use an existing Codex login

ntpo can use your installed Codex and its existing login. Run `codex login`
on the environment's machine to sign in. [Provider setup](./install.md#providers)
covers installation and custom configuration.

Running `codex login` does not change a managed ChatGPT connection. In
**Settings → Providers**, add a Codex instance, choose **Configure manually**,
and complete the wizard. Then select that instance from the thread’s model picker.

## Allow more time for provider checks

If an authenticated Codex installation reports “Timed out while checking Codex
app-server provider status,” set `NTPO_CODEX_PROBE_TIMEOUT_MS=60000` in the
ntpo server's environment and restart it. See [Provider check timeouts](./install.md#provider-check-timeouts)
for configuration and other providers.

## Generate images

Codex can generate images in an ntpo thread when your Codex version, model, and
account support native image generation. If Codex reports that its image tool is
unavailable, open **Settings → Providers**, edit your Codex instance, and add
`-c features.image_generation=true` to **Launch arguments**, keeping any other
arguments. This enables the feature for that instance without changing shared Codex
configuration; it does not add support to an unsupported model or account.

Start a new thread with that instance after saving the change and ask Codex to
generate an image.

## Change an instance's settings

Changing a Codex instance's binary path, launch arguments, environment,
CODEX_HOME or shadow home path, route or Home authentication, or turning the
instance off, restarts its Codex process. ntpo restarts it at once when nothing
is running on it. Otherwise running turns, goals and subagents finish on the
current process first, and until they do a new turn on that instance stops with
a message; stop that work to restart sooner. Editing custom models does not
restart Codex.

## Use multiple accounts

Add another ChatGPT account in **Settings → Providers**, then select the account
from the thread's model picker. Compatible accounts can continue the same thread.
Connecting accounts through ntpo leaves your CLI login unchanged.

### Multiple CLI logins

A shared Codex home with a shadow home lets work and personal accounts continue
the same threads. The accounts share Codex sessions and configuration while keeping
their own login and available models.

Keep your first account in `~/.codex`. On the environment's machine, sign the
second account into a fresh directory:

```bash
mkdir -p ~/.codex_personal
CODEX_HOME=~/.codex_personal codex login
```

Then add a second Codex instance in **Settings > Providers**:

| Instance       | CODEX_HOME path | Shadow home path    |
| -------------- | --------------- | ------------------- |
| Codex Work     | `~/.codex`      | Leave empty         |
| Codex Personal | `~/.codex`      | `~/.codex_personal` |

Both instances must use the same **CODEX_HOME path**. ntpo prepares the shared
state in the shadow directory; do not populate it by copying your whole Codex
home.

The shadow account needs its own `auth.json` file. If Codex uses an OS credential
store, configure file storage for this setup. See
[OpenAI's credential storage guide](https://learn.chatgpt.com/docs/auth#credential-storage).

Use a completely separate **CODEX_HOME path**, with no shadow home, when you want
separate Codex sessions and configuration. That instance cannot continue threads
from the other home.

## Switch accounts in an existing thread

Choose the other account from the thread's model picker. ntpo offers compatible
Codex instances that share the thread's **CODEX_HOME path**. Changing accounts does
not move the conversation into a separate Codex home.

If the account is missing from the picker, compare the home paths in provider
settings. If two instances show the same unexpected account or models, check their
reported accounts, refresh provider status, and confirm the second instance has
its own shadow path and login. A shadow-home conflict usually means the directory
contains a copied Codex setup. Use a fresh shadow directory and sign in again.

## Answer questions while Codex works

Codex can ask a question and keep working. Answer it in the thread's question
panel. The answer becomes a new message: it reaches the active turn, or starts
another turn if Codex has finished. Unanswered questions survive reconnects.
If you do not want to answer, dismiss the question from its panel. Dismissing
closes it without sending anything to Codex. This requires a Codex version that
supports async questions.

## Approve app access

Codex tools can request access to another app. Respond to the named app's request
in the thread on web, desktop, or mobile. Some tools offer access for one request,
the current session, or permanently. See [Permission modes](./permission-modes.md)
for command and file approvals.

## Use Daybreak

Models with cyber access programs show a Cyber Access option in the model
options. It starts on Standard, or on Daybreak when `config.toml` in your Codex
home sets `daybreak = true` or the model only runs under Daybreak. Your choice carries
over to new threads. Custom models do not offer it. If Codex rejects a turn
because your login lacks the program, switch Cyber Access back to Standard or
sign in to Codex with an account that has it.

## Codex says I hit a usage limit

When Codex stops on a usage limit, the thread names the window that ran out and
when it resets, when Codex reports them. Send the message again after the reset. On a workspace plan the
message also says whether your workspace owner needs to add credits or raise the
spend limit to continue sooner.

## Send feedback to OpenAI

In an existing Codex thread, send `/feedback` with an optional description, for
example `/feedback The agent stopped before finishing the tests`. This uploads
the conversation and Codex logs to OpenAI. The returned thread ID can be shared
with OpenAI support.

## Keep a turn running across a restart

On macOS and Linux, **Settings → General → Keep Codex turns running** controls
whether an active Codex turn stays running when the ntpo server stops. The default,
**Restarts and updates**, keeps it running across server restarts and updates;
**Also after quitting the app** includes quitting the desktop app. Choose **Off**
to disable this behavior. Windows does not support it. This setting is independent
of **Continue threads after restarts**, which controls ordinary continuation of
interrupted threads.

After ntpo reconnects, progress from a surviving turn appears when the turn
finishes. ntpo tools are unavailable for the rest of that turn. You can stop the
turn, but Steer is refused while ntpo is waiting for it. Goal threads do not
survive a restart; once blocked work has stopped, you can continue the thread.
The next turn ntpo starts in that thread reloads the conversation so ntpo tools
work again, which also stops background terminals from before the restart, such
as a dev server.

If a Codex process kept from before the restart exits later, the next message starts
a new one. When ntpo cannot confirm that the old process is gone, the thread names
its process group so you can stop it, and ntpo checks again on the next message.
A few cases, such as a process group id that another program now uses, still need
an ntpo restart; the thread says so when that applies.

A message you send while such a turn still runs waits for it, and so does one sent
while Codex runs a turn no message started, such as a goal continuation. The thread
says which Codex turn the message waits for. For a turn no message started,
**Stop that turn** ends it so the message starts. It also pauses the thread's
Codex goal, so Codex starts no more goal turns until you resume the goal.

## Give each thread its own Codex app-server

On macOS and Linux, **Settings → General → Codex app-servers** controls how many
Codex processes an environment runs. **Shared**, the default, runs one app-server
for every thread of a Codex provider. **One per thread** gives each new thread its
own app-server, so a crash or restart of that process stops only its thread. Each
app-server uses its own memory, so many open threads use more memory than one
shared process. Subagents always run in their parent thread's app-server.

The setting applies to new threads. Existing threads keep the process they started
with, so switching back to **Shared** takes effect for threads you start afterwards.

An app-server reads Codex's model catalog (`model_catalog_json`) only when it
starts. When the catalog changes a model, for example its
context window, a new thread on that model gets its own app-server that reads the
change. A thread already open on the shared app-server gets it on its next turn once
that app-server has no running work, when ntpo restarts it; until then the thread's
turns keep the details the app-server started with.
After ntpo itself restarts, an app-server kept running across the restart serves the
first turn sent to it, because it may still hold that earlier work. The next turn
restarts it once it is idle.
