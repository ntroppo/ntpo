# OpenCode

Install and authenticate OpenCode on the machine running your environment, then
enable it in **Settings > Providers**. See [provider setup](./install.md#providers).
ntpo requires OpenCode 1.14.19 or newer, including when you connect an existing
OpenCode server.

## OpenRouter and OpenGateway

To use models from OpenRouter or OpenGateway, choose it in **Add agent** on web or desktop and enter
your API key. ntpo creates an OpenCode instance that uses only that service, so OpenCode still has to
be installed. The key is kept in the server's secret store.

OpenRouter's models come from OpenCode. OpenGateway's model list is saved when you add it; to pick up
newer models, add it again and remove the old one.

## OpenCode 2

ntpo supports OpenCode 2.0.18 and newer. It detects the version on its own, so
the same provider settings work for OpenCode 1.x and 2.x. OpenCode 1.x shows
**Limited support** in its provider settings.

OpenCode 2 is a separate package, `@opencode/cli`. To move from 1.x, install it
yourself, for example `npm install -g @opencode/cli`. Then refresh provider status.
ntpo's update button updates whichever package you have installed. It never
switches a 1.x install to 2.x.

OpenCode 2 converts the shared OpenCode database to its own format the first time it
runs. Don't run OpenCode 1.x and 2.x side by side on the same machine. Threads you
started on 1.x continue on 2.x.

Plan mode uses OpenCode's `plan` agent.

## Compaction

OpenCode compacts long conversations itself, and ntpo has no setting for it. On
OpenCode 2, change it under `compaction` in an OpenCode configuration file, such as
`opencode.json`: `auto` turns
automatic compaction on or off, `buffer` sets the token headroom, and `keep.tokens`
sets how much recent context stays. OpenCode 1.x configures compaction differently.
Send `/compact` to compact a thread yourself.

## Local or external server

Leave **Server URL** empty to let ntpo start OpenCode locally. A password in
provider settings applies to both that server and ntpo's connection. With no
password setting, the local server uses `OPENCODE_SERVER_PASSWORD` from its
environment.

To use an existing OpenCode server, set **Server URL** and its password in provider
settings. ntpo uses only that configured password for an external server; it
does not forward a local `OPENCODE_SERVER_PASSWORD`. If connection or version checks
fail, check the URL, credentials, and OpenCode version, then refresh provider status.

If an external server or an OpenCode 2 server does not answer **Stop**, ntpo shows
that the request is unconfirmed. End the work from OpenCode or from the machine
running that server.

When **Server URL** points to a locally running server (such as `127.0.0.1`),
the update button upgrades its installed CLI. If that server is this machine's
OpenCode background service, ntpo then restarts it on the new version. The URL
must use the service's own protocol, host, and port. For a service listening on
`0.0.0.0` use `127.0.0.1`, and for `[::]` use `[::1]`.

Restarting interrupts running turns, and the service then runs with ntpo's
environment. Set any variables it needs with `opencode service set env <name> <value>`.

ntpo does not restart any other server, including the background service
reached through `localhost`. That server can still report the previous version
until you restart it. For a loopback URL, ntpo shows that restart requirement
instead of treating the CLI update as a failure.

ntpo waits for a local server it started to recover after a lost connection.
You can stop the turn while it reconnects. If the server exits or an external
connection cannot be restored, send another prompt to resume the same OpenCode
session.

## Change an instance's settings

Changing any of an OpenCode instance's settings, or turning it off, restarts the
OpenCode server ntpo runs for it. ntpo restarts it at once when nothing is
running there. Otherwise running turns, subagents and pending approvals finish on
the current server first, and until they do a new turn on that instance stops
with a message; stop that work to restart sooner. With an external server, ntpo
reconnects with the new URL and password and leaves the server itself running.

## Approvals

OpenCode follows the shared [permission modes](./permission-modes.md). **Auto** has
the same rules as **Supervised** because OpenCode has no AI approval reviewer.
Environment files such as `.env` and `.env.local` need approval in restricted
modes even though normal file reads do not; `.env.example` is allowed.

**Allow for workspace** applies to matching requests in other OpenCode sessions
using the same workspace. It is broader than the current thread, especially on a
shared external server. Use **Allow once** for a single request. Denying an action
does not stop the whole turn.

## Refresh models, commands, and skills

After changing an OpenCode login or configuration, use **Refresh provider status**
in **Settings > Providers** for that environment. On mobile, pull down in
the model picker. Reconnecting also refreshes the catalog; periodic provider
health checks do not.

Credential changes are read on refresh. Native OpenCode configuration can remain
cached while the local helper is running. Let it sit for 30 seconds without model
refreshes or text-generation work, then refresh again to reload the files. Repeated
refreshes keep the helper alive. An external server may need its own reload or
restart before ntpo can see configuration changes.

Models defined in a project's own `opencode.json` appear only in that project's
model picker, after ntpo reads the project's catalog the first time the picker
opens there.

Existing threads keep their selected model and options even when it disappears
from the catalog. If OpenCode rejects that model, select an available one and retry.
