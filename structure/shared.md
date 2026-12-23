# Shared

`packages/shared` (`@ntpo/shared`) is a library of subpath exports. `packages/shared/package.json`
has no `"."` barrel. Server, desktop, web, and mobile import the module they need.

The exports that the rest of this map depends on:

| Export                             | File                                                                | Role                                                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@ntpo/shared/ntpoConnect`         | `packages/shared/src/ntpoConnect.ts`                                | `NTPO_CONNECT_ENABLED=false` across server and clients; shared coming-soon copy and Tailscale guide                                              |
| `@ntpo/shared/serverSettings`      | `packages/shared/src/serverSettings.ts`                             | Patch and merge helpers for `ServerSettings`, including `ntpoBotHome` monotonic merge                                                            |
| `@ntpo/shared/devHome`             | `packages/shared/src/devHome.ts`                                    | `resolveWorktreeHome` and `resolveGitWorktreePath`                                                                                               |
| `@ntpo/shared/mobileAppIdentity`   | `packages/shared/src/mobileAppIdentity.ts`                          | `MOBILE_APP_IDENTITY` for the ntpo mobile variants                                                                                               |
| `@ntpo/shared/sshFailure`          | `packages/shared/src/sshFailure.ts`                                 | Browser-safe proxy diagnoses and reachability rules shared by SSH status and client reconnect supervision                                        |
| `@ntpo/shared/sshRuntimeProtocol`  | `packages/shared/src/sshRuntimeProtocol.ts`                         | `SSH_RUNTIME_PROTOCOL_VERSION`, protocol ranges and `compareRuntimeProtocols` ([ssh.md](ssh.md#shared-runtime))                                  |
| `@ntpo/shared/cliRelease`          | `packages/shared/src/cliRelease.ts`                                 | Runtime archive names and download URLs for SSH host installs                                                                                    |
| `@ntpo/shared/cuaDriverHost`       | `packages/shared/src/cuaDriverHost.ts`                              | Cua Driver host options that turn its telemetry and update check off; no pinned archives ([server.md](server.md#computer-use))                   |
| `@ntpo/shared/cuaDriverSdk`        | `packages/shared/src/cuaDriverSdk.ts`                               | Types of the unbundled Cua Driver SDK                                                                                                            |
| `@ntpo/shared/cuaDriverManifest`   | `packages/shared/src/cuaDriverManifest.ts`                          | The capability manifest both driver hosts write at start: allowed tools and the apps agents may use ([server.md](server.md#computer-use))        |
| `@ntpo/shared/actionOutcomeSafety` | `packages/shared/src/actionOutcomeSafety.ts`                        | Pure commit and retry classification shared by preview and native adapters; wire schemas live in `packages/contracts/src/actionOutcomeSafety.ts` |
| `@ntpo/shared/KeyedLock`           | used by `apps/server/src/orchestration-v2/ThreadCommandExecutor.ts` | Per-thread command serialization                                                                                                                 |

Path helpers in `packages/shared/src/path.ts` normalize paths. They do not choose a home directory.

`packages/shared/src/opencodexCompat.ts` judges linked OpenCodex pairs from served protocols
and capability features. Release numbers supply only a fallback floor; drift alone never
makes a pair incompatible.
Home selection is [`settings-and-storage.md`](settings-and-storage.md).

Theme palettes (`packages/shared/src/themePalettes.ts`) and the other presentation helpers in this
package are shared data, not a second settings store. Environment settings still persist in the
server's `settings.json`.
