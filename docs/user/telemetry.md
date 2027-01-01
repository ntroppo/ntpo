# Product usage data

> Native mobile apps are unavailable in v0.1.3. Mobile app instructions below describe future support.

ntpo collects no product usage data. The server, desktop app, web client and mobile app send no
analytics events anywhere, and there is no setting or environment variable that turns them on.

## Network use that is not telemetry

ntpo also goes online to do what you ask and to stay current. These requests carry no usage events:

- **Update checks.** The desktop app checks ntpo's release feed for a new version, and the mobile
  app checks for an app update when it opens. The server also checks
  installed provider CLIs for newer versions at most once an hour, so **Settings → Providers** can
  offer **Update**. Turn that off with **Provider update checks** in Settings. ntpo never downloads a model list: it uses the copy built into ntpo and the models
  your installed provider CLIs report.
- **Downloads.** Installing or updating a provider CLI or Cua Driver downloads it from its
  publisher. ntpo starts Cua Driver with its own telemetry turned off.
- **Provider accounts.** Signing in to a provider, listing its models, and showing usage limits
  talk to that provider with your account.
- **Things you start**, such as voice input, cloud machines, mobile device builds, webhooks, or
  starring ntpo on GitHub, talk to the service involved.

Codex, Claude Code, and the other agents ntpo runs follow their own telemetry settings; ntpo does
not change them.

## Mobile diagnostics

In the mobile app, **Settings > Diagnostics** lets you copy a startup crash report or a thread
stream report. The reports stay on the device until you share them. A crash report can include an
error message and component stack; the message can quote a value the app was handling. Review it
before sharing.

## Export diagnostics to your own receiver

The Diagnostics page is off by default on web and desktop. Developers can turn it on with
[`NTPO_FEATURE_DIAGNOSTICS`](./notes.md#enable-notes-for-development-or-a-demo). Export settings
saved earlier keep working.

To send traces, metrics, or logs to an OpenTelemetry receiver, open
**Settings > General > Diagnostics**, select an environment, and enter each signal's OTLP HTTP
endpoint under **OpenTelemetry export** (for example `http://localhost:4318/v1/traces`). Save, then
restart that environment's server. The receiver must be reachable from the server's machine.
These exports are separate from product usage events and can include diagnostic information about the server and connected web or desktop
client. Error messages may contain values being handled by the app. Set `NTPO_OTEL_SDK_DISABLED=true`
(or `OTEL_SDK_DISABLED=true` when `NTPO_OTEL_SDK_DISABLED` is unset) in the server environment to
disable OpenTelemetry exports, including endpoints configured here; restart the server after changing
environment variables.
**Test** sends an empty export from the server to check an endpoint before or after you save it;
saved endpoints are checked when the section opens. Checks send authentication headers only to
the signal's currently running endpoint and do not follow redirects. To check a new endpoint
that requires authentication, save it and restart the server first.

`NTPO_OTLP_*_URL` and standard `OTEL_EXPORTER_OTLP_*` environment variables override the saved
settings. An overridden signal shows **Set by environment** and names the variable that set it, and its
**Test** checks the running endpoint instead of the field. For endpoints saved here or set with `NTPO_OTLP_*_URL`, set `NTPO_OTLP_HEADERS` for
receivers that need authentication and `NTPO_OTLP_PROTOCOL=http/protobuf` for receivers that do
not accept JSON. An endpoint set with `OTEL_EXPORTER_OTLP_*` takes its headers and protocol from
`OTEL_EXPORTER_OTLP_HEADERS` and `OTEL_EXPORTER_OTLP_PROTOCOL` instead.
