# ntpo Structure Index

This folder is the maintainer source of truth for the current system shape. Public user workflows
belong in `docs/user/`. Constraints that span components and are hard to rediscover stay in
`docs/internals/`.

Derived from [`manifest.json`](manifest.json) using the layout in [`AGENTS.md`](AGENTS.md). Edit the
manifest, then regenerate this file; do not let the two disagree. There is no `structure:index`
script in the repository.

## Reading order

### Tier 1 — Foundation

What ntpo is, which process owns the workspace, and the invariants nothing may break.

| Doc                          | Scope                                                                  |
| ---------------------------- | ---------------------------------------------------------------------- |
| [`overview.md`](overview.md) | Product boundary, the client-to-effect path, and the invariants index. |
| [`ci.md`](ci.md)             | Repository checks on pushes and pull requests, issue forms and review. |

### Tier 2 — Shared packages

Wire schemas and the libraries web, desktop, and mobile share.

| Doc                                      | Scope                                                                                                                                    |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [`contracts.md`](contracts.md)           | Effect Schema wire types shared by the server and every client.                                                                          |
| [`client-runtime.md`](client-runtime.md) | Connection, RPC session, and ntpo Bot helpers shared by web and mobile.                                                                  |
| [`shared.md`](shared.md)                 | Subpath helpers for settings merge, worktree homes, mobile identity, the Connect gate, SSH failure classification, and runtime archives. |

### Tier 3 — Server

The process that commits orchestration, runs providers, and reaches other machines.

| Doc                                                              | Scope                                                                                                                                                     |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`server.md`](server.md)                                         | Process entry, command commit, local/cloud orchestration, human handoffs, checkpoints, providers, and source control.                                     |
| [`mcp-toolkits.md`](mcp-toolkits.md)                             | The ntpo MCP server, agent surface registry, toolkit layout, and access-derived tool metadata.                                                            |
| [`channels.md`](channels.md)                                     | The channel ledger, worker verification evidence, channel ingress, and the ntpo Bot thread clients render.                                                |
| [`scheduled-tasks.md`](scheduled-tasks.md)                       | Clock and webhook tasks, durable firing outcomes and completion notification decisions.                                                                   |
| [`notes.md`](notes.md)                                           | Markdown notes on disk, revision conflicts, git commits, start-work and automatic done, and the clients that edit them.                                   |
| [`ssh.md`](ssh.md)                                               | SSH host trust, runtime ownership, updates and deferred refresh, provider diagnosis routing, agent dispatch, Boat managed aliases, and the hub node list. |
| [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md) | Wakes for a launched thread, and durable SSH dispatches that report back.                                                                                 |

### Tier 4 — Clients

Web, the Electron shell around it, and the React Native app.

| Doc                        | Scope                                                                      |
| -------------------------- | -------------------------------------------------------------------------- |
| [`web.md`](web.md)         | The Vite React client, pairing, and the desktop preload bridge it detects. |
| [`desktop.md`](desktop.md) | Electron shell, bundled server, and the packaged data directory.           |
| [`mobile.md`](mobile.md)   | The Expo React Native app, its store identity, and the ntpo Bot screen.    |

### Tier 5 — Local state

Which directory each process writes, and the files under it.

| Doc                                                  | Scope                                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [`settings-and-storage.md`](settings-and-storage.md) | The ~/.t3 default, the packaged desktop home, the SSH host home, and statev2.sqlite. |

## Which doc describes which source

A source area can be described by more than one doc, because these docs are organised by topic and
the repository is organised by package. Changing an area requires review of every listed document.

| Source path                                                             | Described by                                                                                                                                           |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `.github/ISSUE_TEMPLATE/bug_report.yml`                                 | [`ci.md`](ci.md)                                                                                                                                       |
| `.github/ISSUE_TEMPLATE/feature_request.yml`                            | [`ci.md`](ci.md)                                                                                                                                       |
| `.github/PULL_REQUEST_TEMPLATE.md`                                      | [`ci.md`](ci.md)                                                                                                                                       |
| `.github/workflows/ci.yml`                                              | [`ci.md`](ci.md)                                                                                                                                       |
| `README.md`                                                             | [`overview.md`](overview.md)                                                                                                                           |
| `apps/desktop`                                                          | [`overview.md`](overview.md)<br>[`desktop.md`](desktop.md)                                                                                             |
| `apps/desktop/native/computer-use-helper/`                              | [`desktop.md`](desktop.md)                                                                                                                             |
| `apps/desktop/package.json`                                             | [`desktop.md`](desktop.md)                                                                                                                             |
| `apps/desktop/src/app/DesktopClerk.ts`                                  | [`desktop.md`](desktop.md)                                                                                                                             |
| `apps/desktop/src/app/DesktopConnectionCatalogStore.ts`                 | [`desktop.md`](desktop.md)<br>[`settings-and-storage.md`](settings-and-storage.md)                                                                     |
| `apps/desktop/src/app/DesktopEnvironment.ts`                            | [`desktop.md`](desktop.md)                                                                                                                             |
| `apps/desktop/src/app/DesktopStatePaths.ts`                             | [`settings-and-storage.md`](settings-and-storage.md)                                                                                                   |
| `apps/desktop/src/app/DesktopUserData.ts`                               | [`settings-and-storage.md`](settings-and-storage.md)                                                                                                   |
| `apps/desktop/src/backend/DesktopBackendManager.ts`                     | [`desktop.md`](desktop.md)                                                                                                                             |
| `apps/desktop/src/cua/`                                                 | [`desktop.md`](desktop.md)                                                                                                                             |
| `apps/desktop/src/electron/ElectronProtocol.ts`                         | [`desktop.md`](desktop.md)                                                                                                                             |
| `apps/desktop/src/main.ts`                                              | [`desktop.md`](desktop.md)                                                                                                                             |
| `apps/desktop/src/preload.ts`                                           | [`web.md`](web.md)<br>[`desktop.md`](desktop.md)                                                                                                       |
| `apps/desktop/src/ssh/DesktopSshEnvironment.ts`                         | [`ssh.md`](ssh.md)<br>[`desktop.md`](desktop.md)                                                                                                       |
| `apps/server/src/bin.ts`                                                | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/binCli.ts`                                             | [`overview.md`](overview.md)<br>[`server.md`](server.md)                                                                                               |
| `apps/server/src/channels/ChannelBotArtifacts.ts`                       | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/ChannelBotHome.ts`                            | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/ChannelBotMembers.ts`                         | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/ChannelBotNotesReader.ts`                     | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/ChannelBotProfiles.ts`                        | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/ChannelBotRegistry.ts`                        | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/ChannelBotTimeline.ts`                        | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/ChannelDispatcher.ts`                         | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/ChannelGateway.ts`                            | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/ChannelReceptionService.ts`                   | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/ChannelRemoteWorkers.ts`                      | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/channelBotLedger.ts`                          | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/channelBotNoteSources.ts`                     | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/channelDispatchAuthority.ts`                  | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/channelTaskRetry.ts`                          | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/slack/SlackChannelAdapter.ts`                 | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/slack/SlackChannelRuntime.ts`                 | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/channels/slack/SlackChannelSettings.live.ts`           | [`channels.md`](channels.md)                                                                                                                           |
| `apps/server/src/checkpointing/CheckpointStore.ts`                      | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/checkpointing/Utils.ts`                                | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/cli/config.ts`                                         | [`settings-and-storage.md`](settings-and-storage.md)                                                                                                   |
| `apps/server/src/cli/server.ts`                                         | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/cli/sshHelper.ts`                                      | [`server.md`](server.md)<br>[`ssh.md`](ssh.md)                                                                                                         |
| `apps/server/src/cloudAgents/CloudAgentService.ts`                      | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/cloudMachines/CloudMachineService.ts`                  | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/cloudMachines/sshConfig.ts`                            | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/config.ts`                                             | [`notes.md`](notes.md)<br>[`settings-and-storage.md`](settings-and-storage.md)                                                                         |
| `apps/server/src/cua/`                                                  | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/device/SshDeviceHost.ts`                               | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/fleet/pressure/HostPressureMonitor.ts`                 | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/handoffs/HandoffExpiry.ts`                             | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/handoffs/Handoffs.ts`                                  | [`server.md`](server.md)<br>[`ssh.md`](ssh.md)                                                                                                         |
| `apps/server/src/hub/disposable`                                        | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/hubNodes/HubNodeRepository.ts`                         | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/hubNodes/HubNodes.ts`                                  | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/hubNodes/merge.ts`                                     | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/hubProxy`                                              | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/linkedHosts/LinkedHosts.ts`                            | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/mcp/`                                                  | [`mcp-toolkits.md`](mcp-toolkits.md)                                                                                                                   |
| `apps/server/src/mcp/HostThreadsMcpService.ts`                          | [`mcp-toolkits.md`](mcp-toolkits.md)<br>[`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                               |
| `apps/server/src/mcp/LaunchWatchService.ts`                             | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/mcp/McpHttpServer.ts`                                  | [`overview.md`](overview.md)<br>[`mcp-toolkits.md`](mcp-toolkits.md)                                                                                   |
| `apps/server/src/mcp/OrchestratorMcpService.ts`                         | [`mcp-toolkits.md`](mcp-toolkits.md)<br>[`scheduled-tasks.md`](scheduled-tasks.md)<br>[`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md) |
| `apps/server/src/mcp/RepositoryLaunchMcpService.ts`                     | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/mcp/launchWatch.ts`                                    | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/mcp/toolkits/note/`                                    | [`notes.md`](notes.md)                                                                                                                                 |
| `apps/server/src/mcp/toolkits/orchestrator/tools.ts`                    | [`scheduled-tasks.md`](scheduled-tasks.md)                                                                                                             |
| `apps/server/src/mcp/toolkits/project/handlers.ts`                      | [`mcp-toolkits.md`](mcp-toolkits.md)<br>[`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                               |
| `apps/server/src/mcp/toolkits/remoteReport/tools.ts`                    | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/mcp/toolkits/ssh/handlers.ts`                          | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/mcp/toolkits/ssh/tools.ts`                             | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/notes/`                                                | [`notes.md`](notes.md)                                                                                                                                 |
| `apps/server/src/ntpoclaw/DecisionService.ts`                           | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/ntpoclaw/FleetSync.ts`                                 | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/ntpoclaw/PermissionProfiles.ts`                        | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/ntpoclaw/RoleTemplates.ts`                             | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/orchestration-v2/`                                     | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/orchestration-v2/CheckpointCaptureService.ts`          | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/orchestration-v2/CheckpointService.ts`                 | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/orchestration-v2/CloudTaskSourceService.ts`            | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/orchestration-v2/EffectWorker.ts`                      | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/orchestration-v2/EventSink.ts`                         | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/orchestration-v2/Orchestrator.ts`                      | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/orchestration-v2/ProviderAdapterRegistry.ts`           | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/orchestration-v2/ScheduledTaskCompletionBatch.ts`      | [`scheduled-tasks.md`](scheduled-tasks.md)                                                                                                             |
| `apps/server/src/orchestration-v2/ThreadCommandExecutor.ts`             | [`shared.md`](shared.md)<br>[`server.md`](server.md)                                                                                                   |
| `apps/server/src/orchestration-v2/ThreadLaunchService.ts`               | [`mcp-toolkits.md`](mcp-toolkits.md)                                                                                                                   |
| `apps/server/src/orchestration-v2/ThreadManagementService.ts`           | [`server.md`](server.md)<br>[`mcp-toolkits.md`](mcp-toolkits.md)                                                                                       |
| `apps/server/src/orchestration-v2/ThreadMessageIntake.ts`               | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/orchestration-v2/runtimeLayer.ts`                      | [`server.md`](server.md)<br>[`ssh.md`](ssh.md)                                                                                                         |
| `apps/server/src/os-jank.ts`                                            | [`settings-and-storage.md`](settings-and-storage.md)                                                                                                   |
| `apps/server/src/persistence/Migrations/091_RemoteReports.ts`           | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)<br>[`settings-and-storage.md`](settings-and-storage.md)                               |
| `apps/server/src/persistence/Migrations/092_RemoteDispatches.ts`        | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)<br>[`settings-and-storage.md`](settings-and-storage.md)                               |
| `apps/server/src/persistence/Migrations/093_ChannelLedger.ts`           | [`channels.md`](channels.md)<br>[`settings-and-storage.md`](settings-and-storage.md)                                                                   |
| `apps/server/src/persistence/Migrations/094_RemoteDispatchQuestions.ts` | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)<br>[`settings-and-storage.md`](settings-and-storage.md)                               |
| `apps/server/src/persistence/Migrations/096_RemoteReportRelay.ts`       | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)<br>[`settings-and-storage.md`](settings-and-storage.md)                               |
| `apps/server/src/persistence/Migrations/119_PermissionProfiles.ts`      | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/persistence/Migrations/120_DecisionInbox.ts`           | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/persistence/initializeV2Database.ts`                   | [`settings-and-storage.md`](settings-and-storage.md)                                                                                                   |
| `apps/server/src/project/RepositoryInventory.ts`                        | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/project/RepositoryReferences.ts`                       | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/provider/Drivers/AntigravityDriver.ts`                 | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/provider/Drivers/ClaudeCloudDriver.ts`                 | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/provider/Drivers/ClaudeDriver.ts`                      | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/provider/Drivers/CodexDriver.ts`                       | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/provider/ProviderDiagnosisRouting.ts`                  | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/provider/builtInDrivers.ts`                            | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/remoteReports/RemoteDispatchCoordinator.ts`            | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `apps/server/src/runtimeAdmission.ts`                                   | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/runtimeDrain.ts`                                       | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/scheduledTasks/Schedule.ts`                            | [`scheduled-tasks.md`](scheduled-tasks.md)                                                                                                             |
| `apps/server/src/scheduledTasks/ScheduledTaskService.ts`                | [`scheduled-tasks.md`](scheduled-tasks.md)                                                                                                             |
| `apps/server/src/scheduledTasks/webhookRoute.ts`                        | [`scheduled-tasks.md`](scheduled-tasks.md)                                                                                                             |
| `apps/server/src/scheduledTasks/webhookVerification.ts`                 | [`scheduled-tasks.md`](scheduled-tasks.md)                                                                                                             |
| `apps/server/src/scheduling/Scheduler.ts`                               | [`scheduled-tasks.md`](scheduled-tasks.md)                                                                                                             |
| `apps/server/src/screenCode/`                                           | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/server.ts`                                             | [`overview.md`](overview.md)<br>[`server.md`](server.md)                                                                                               |
| `apps/server/src/serverSettings.ts`                                     | [`settings-and-storage.md`](settings-and-storage.md)                                                                                                   |
| `apps/server/src/sourceControl/`                                        | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/sourceControl/builtInDrivers.ts`                       | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/sshRemote/SshDeviceAdd.ts`                             | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/sshRemote/SshHostSetup.ts`                             | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/sshRemote/SshRemoteDispatch.ts`                        | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/sshRemote/SshWorkspaceSync.ts`                         | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/sshRemote/remoteBrowse.ts`                             | [`ssh.md`](ssh.md)                                                                                                                                     |
| `apps/server/src/vcs/GitVcsDriver.ts`                                   | [`server.md`](server.md)                                                                                                                               |
| `apps/server/src/ws.ts`                                                 | [`overview.md`](overview.md)<br>[`server.md`](server.md)<br>[`scheduled-tasks.md`](scheduled-tasks.md)<br>[`notes.md`](notes.md)                       |
| `apps/web`                                                              | [`overview.md`](overview.md)<br>[`web.md`](web.md)                                                                                                     |
| `apps/web/package.json`                                                 | [`web.md`](web.md)                                                                                                                                     |
| `apps/web/src/branding.ts`                                              | [`web.md`](web.md)                                                                                                                                     |
| `apps/web/src/cloud/publicConfig.ts`                                    | [`web.md`](web.md)                                                                                                                                     |
| `apps/web/src/components/desktop/ConnectionCatalogUnreadableNotice.tsx` | [`desktop.md`](desktop.md)                                                                                                                             |
| `apps/web/src/components/ntpoBot/`                                      | [`client-runtime.md`](client-runtime.md)<br>[`channels.md`](channels.md)<br>[`web.md`](web.md)                                                         |
| `apps/web/src/components/settings/NtpoBotSettings.tsx`                  | [`web.md`](web.md)                                                                                                                                     |
| `apps/web/src/connection/runtime.ts`                                    | [`web.md`](web.md)                                                                                                                                     |
| `apps/web/src/connection/sshPairingGrantStore.ts`                       | [`settings-and-storage.md`](settings-and-storage.md)                                                                                                   |
| `apps/web/src/env.ts`                                                   | [`web.md`](web.md)                                                                                                                                     |
| `apps/web/src/environments/primary/auth.ts`                             | [`web.md`](web.md)                                                                                                                                     |
| `apps/web/src/lib/runtime.ts`                                           | [`web.md`](web.md)                                                                                                                                     |
| `apps/web/src/notes/`                                                   | [`notes.md`](notes.md)                                                                                                                                 |
| `apps/web/src/routes/_chat.tsx`                                         | [`web.md`](web.md)                                                                                                                                     |
| `apps/web/src/routes/pair.tsx`                                          | [`web.md`](web.md)                                                                                                                                     |
| `apps/web/vite.config.ts`                                               | [`web.md`](web.md)                                                                                                                                     |
| `packages/client-runtime`                                               | [`overview.md`](overview.md)<br>[`client-runtime.md`](client-runtime.md)                                                                               |
| `packages/client-runtime/package.json`                                  | [`client-runtime.md`](client-runtime.md)                                                                                                               |
| `packages/client-runtime/src/connection/hubProxyAuthSource.ts`          | [`client-runtime.md`](client-runtime.md)                                                                                                               |
| `packages/client-runtime/src/connection/hubProxyDiscovery.ts`           | [`client-runtime.md`](client-runtime.md)                                                                                                               |
| `packages/client-runtime/src/notes/`                                    | [`notes.md`](notes.md)                                                                                                                                 |
| `packages/client-runtime/src/ntpoBot/`                                  | [`client-runtime.md`](client-runtime.md)<br>[`channels.md`](channels.md)<br>[`web.md`](web.md)                                                         |
| `packages/client-runtime/src/ntpoBot/home.ts`                           | [`client-runtime.md`](client-runtime.md)<br>[`channels.md`](channels.md)                                                                               |
| `packages/client-runtime/src/ntpoBot/index.ts`                          | [`client-runtime.md`](client-runtime.md)                                                                                                               |
| `packages/client-runtime/src/rpc/session.ts`                            | [`client-runtime.md`](client-runtime.md)<br>[`web.md`](web.md)                                                                                         |
| `packages/contracts`                                                    | [`overview.md`](overview.md)<br>[`contracts.md`](contracts.md)<br>[`server.md`](server.md)                                                             |
| `packages/contracts/package.json`                                       | [`contracts.md`](contracts.md)                                                                                                                         |
| `packages/contracts/src/actionOutcomeSafety.ts`                         | [`shared.md`](shared.md)                                                                                                                               |
| `packages/contracts/src/agentSurface/`                                  | [`mcp-toolkits.md`](mcp-toolkits.md)                                                                                                                   |
| `packages/contracts/src/agentSurface/notes.ts`                          | [`notes.md`](notes.md)                                                                                                                                 |
| `packages/contracts/src/channelBotArtifacts.ts`                         | [`channels.md`](channels.md)                                                                                                                           |
| `packages/contracts/src/channelCommon.ts`                               | [`contracts.md`](contracts.md)<br>[`channels.md`](channels.md)                                                                                         |
| `packages/contracts/src/channelGateway.ts`                              | [`contracts.md`](contracts.md)                                                                                                                         |
| `packages/contracts/src/cua.ts`                                         | [`server.md`](server.md)                                                                                                                               |
| `packages/contracts/src/decisions.ts`                                   | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `packages/contracts/src/hostPressure.ts`                                | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `packages/contracts/src/hubNodes.ts`                                    | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/contracts/src/hubProxy.ts`                                    | [`contracts.md`](contracts.md)                                                                                                                         |
| `packages/contracts/src/index.ts`                                       | [`contracts.md`](contracts.md)                                                                                                                         |
| `packages/contracts/src/ipc.ts`                                         | [`contracts.md`](contracts.md)<br>[`ssh.md`](ssh.md)                                                                                                   |
| `packages/contracts/src/notes.ts`                                       | [`notes.md`](notes.md)                                                                                                                                 |
| `packages/contracts/src/notesRpc.ts`                                    | [`notes.md`](notes.md)                                                                                                                                 |
| `packages/contracts/src/orchestrationV2.ts`                             | [`contracts.md`](contracts.md)                                                                                                                         |
| `packages/contracts/src/permissionProfiles.ts`                          | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `packages/contracts/src/quotaPool.ts`                                   | [`contracts.md`](contracts.md)                                                                                                                         |
| `packages/contracts/src/remoteReports.ts`                               | [`launch-and-remote-dispatch.md`](launch-and-remote-dispatch.md)                                                                                       |
| `packages/contracts/src/rpc.ts`                                         | [`contracts.md`](contracts.md)                                                                                                                         |
| `packages/contracts/src/settings.ts`                                    | [`contracts.md`](contracts.md)<br>[`channels.md`](channels.md)<br>[`settings-and-storage.md`](settings-and-storage.md)                                 |
| `packages/contracts/src/sshHost.ts`                                     | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/provider-acp`                                                 | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-claude-cloud/src/server/adapter.ts`                  | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-core`                                                | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-cursor`                                              | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-cursor/src/server/cloud/driver.ts`                   | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-cursor/src/server/driver.ts`                         | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-grok`                                                | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-grok/src/server/driver.ts`                           | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-opencode`                                            | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-opencode/src/server/driver.ts`                       | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-pi`                                                  | [`server.md`](server.md)                                                                                                                               |
| `packages/provider-pi/src/server/driver.ts`                             | [`server.md`](server.md)                                                                                                                               |
| `packages/research-workbench-core/src/model.ts`                         | [`web.md`](web.md)                                                                                                                                     |
| `packages/shared`                                                       | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/package.json`                                          | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/src/actionOutcomeSafety.ts`                            | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/src/cliRelease.ts`                                     | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/src/cuaDriverHost.ts`                                  | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/src/cuaDriverManifest.ts`                              | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/src/cuaDriverSdk.ts`                                   | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/src/devHome.ts`                                        | [`shared.md`](shared.md)<br>[`settings-and-storage.md`](settings-and-storage.md)                                                                       |
| `packages/shared/src/mobileAppIdentity.ts`                              | [`shared.md`](shared.md)<br>[`mobile.md`](mobile.md)                                                                                                   |
| `packages/shared/src/ntpoConnect.ts`                                    | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/src/path.ts`                                           | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/src/serverSettings.ts`                                 | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/src/sshDestination.ts`                                 | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/shared/src/sshFailure.ts`                                     | [`shared.md`](shared.md)                                                                                                                               |
| `packages/shared/src/sshRuntimeProtocol.ts`                             | [`shared.md`](shared.md)<br>[`ssh.md`](ssh.md)                                                                                                         |
| `packages/shared/src/themePalettes.ts`                                  | [`shared.md`](shared.md)                                                                                                                               |
| `packages/source-control-azure-devops`                                  | [`server.md`](server.md)                                                                                                                               |
| `packages/source-control-bitbucket`                                     | [`server.md`](server.md)                                                                                                                               |
| `packages/source-control-core`                                          | [`server.md`](server.md)                                                                                                                               |
| `packages/source-control-cursor-origin`                                 | [`server.md`](server.md)                                                                                                                               |
| `packages/source-control-definitions/src/registry.ts`                   | [`server.md`](server.md)                                                                                                                               |
| `packages/source-control-forgejo`                                       | [`server.md`](server.md)                                                                                                                               |
| `packages/source-control-gitcafe`                                       | [`server.md`](server.md)                                                                                                                               |
| `packages/source-control-github`                                        | [`server.md`](server.md)                                                                                                                               |
| `packages/source-control-gitlab`                                        | [`server.md`](server.md)                                                                                                                               |
| `packages/source-control-testing`                                       | [`server.md`](server.md)                                                                                                                               |
| `packages/ssh`                                                          | [`ssh.md`](ssh.md)<br>[`desktop.md`](desktop.md)                                                                                                       |
| `packages/ssh/package.json`                                             | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/ssh/src/auth.ts`                                              | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/ssh/src/command.ts`                                           | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/ssh/src/config.ts`                                            | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/ssh/src/errors.ts`                                            | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/ssh/src/hostKey.ts`                                           | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/ssh/src/preflight.ts`                                         | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/ssh/src/runtimeAvailability.ts`                               | [`ssh.md`](ssh.md)                                                                                                                                     |
| `packages/ssh/src/tunnel.ts`                                            | [`ssh.md`](ssh.md)<br>[`settings-and-storage.md`](settings-and-storage.md)                                                                             |
| `scripts/build-computer-use-helper.ts`                                  | [`desktop.md`](desktop.md)                                                                                                                             |
| `scripts/desktop-artifact-computer-use.ts`                              | [`desktop.md`](desktop.md)                                                                                                                             |
