import * as Schema from "effect/Schema";
import { useAtomValue } from "@effect/atom-react";
import {
  AuthProvidersManageScope,
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
  defaultInstanceIdForDriver,
  type EnvironmentId,
  ProviderDriverKind,
  type ProviderInstanceId,
  type ServerConfig,
  type ServerProvider,
  ThreadId,
} from "@ntpo/contracts";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "../../appearanceFonts";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import {
  getOnboardingProviderState,
  resolveOnboardingProviderInstallCommand,
  resolveOnboardingProviderLoginCommand,
  selectOnboardingProvidersByDriver,
} from "../../onboarding/providerReadiness.logic";
import { randomUUID } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { useThreadRunningTerminalIds } from "../../state/terminalSessions";
import { useAtomCommand } from "../../state/use-atom-command";
import { AddManagedCodexAccountDialog, CodexSetupSection } from "../settings/CodexSetupSection";
import { readCodexSetupMode } from "../settings/CodexSetupSection.logic";
import { usePersistEnvironmentProviderInstanceMutation } from "../../hooks/useSettings";
import { TerminalViewport } from "../ThreadTerminalDrawer";
import { AgentCard } from "./OnboardingAgentCard";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { useStableCallback } from "../../hooks/useStableCallback";
const AGENT_ONBOARDING_THREAD_ID = ThreadId.make("onboarding-agent-setup");
const PRIMARY_AGENT_DRIVERS = ["codex", "claudeAgent"] as const;
export type OnboardingAgentDriver = (typeof PRIMARY_AGENT_DRIVERS)[number];

interface AgentTerminalSession {
  readonly environmentId: EnvironmentId;
  readonly driver: OnboardingAgentDriver;
  readonly providerInstanceId: ServerProvider["instanceId"];
  readonly cwd: string;
  readonly command: string;
  readonly keybindings: ServerConfig["keybindings"];
}

export function ConnectedAgentsStep({
  onlyInstance,
  environmentId,
  machineLabel,
}: {
  readonly environmentId: EnvironmentId;
  readonly machineLabel: string;
  readonly onlyInstance?: ProviderInstanceId;
}) {
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const [terminalSession, setTerminalSession] = useState<AgentTerminalSession | null>(null);
  const [addingAccount, setAddingAccount] = useState(false);
  const [createdAccount, setCreatedAccount] = useState<{
    instanceId: ProviderInstanceId;
    displayName: string;
    autoStart: boolean;
  } | null>(null);
  const canOperateTerminal = useEnvironmentScope(environmentId, AuthTerminalOperateScope);

  // oxlint-disable-next-line ntpo/react-effect-budget -- refresh account availability on opening device setup.
  useEffect(() => {
    void refreshProviders({ environmentId, input: {} });
  }, [environmentId, refreshProviders]);

  const byDriver = selectOnboardingProvidersByDriver(providers);

  const primaryAgents = PRIMARY_AGENT_DRIVERS.flatMap((driver) => {
    const instances =
      onlyInstance || driver === "codex"
        ? providers?.filter((provider) => provider.driver === driver)
        : undefined;
    return instances?.length
      ? instances.map((provider) => ({ driver, provider, instanceId: provider.instanceId }))
      : [{ driver, provider: byDriver.get(driver), instanceId: byDriver.get(driver)?.instanceId }];
  });
  if (createdAccount) {
    const index = primaryAgents.findIndex(
      (agent) => agent.instanceId === createdAccount.instanceId,
    );
    const [existing] = index >= 0 ? primaryAgents.splice(index, 1) : [];
    primaryAgents.unshift(
      existing ?? {
        driver: "codex",
        provider: undefined,
        instanceId: createdAccount.instanceId,
      },
    );
  }
  return (
    <section>
      <h2 className="mb-2 text-sm font-medium">{machineLabel}</h2>
      {!canOperateTerminal ? (
        <p className="mb-2 text-sm text-muted-foreground">
          This connection cannot control terminals.
        </p>
      ) : null}
      <div className="space-y-1.5">
        {primaryAgents
          .filter((a) => !onlyInstance || a.instanceId === onlyInstance)
          .map(({ driver, provider, instanceId }) =>
            driver === "codex" && serverConfig !== null ? (
              <OnboardingCodexSetup
                key={instanceId ?? driver}
                environmentId={environmentId}
                provider={provider}
                serverConfig={serverConfig}
                createdAccount={instanceId === createdAccount?.instanceId ? createdAccount : null}
                onAutoStartConsumed={() =>
                  setCreatedAccount((account) =>
                    account ? { ...account, autoStart: false } : null,
                  )
                }
                terminalOpen={terminalSession?.driver === driver}
                onOpenTerminal={() => {
                  if (
                    provider === undefined ||
                    !readEnvironmentScope(environmentId, AuthTerminalOperateScope)
                  )
                    return;
                  setTerminalSession({
                    environmentId,
                    driver,
                    providerInstanceId: provider.instanceId,
                    cwd: serverConfig.cwd,
                    command: provider.installed
                      ? resolveOnboardingProviderLoginCommand(
                          provider,
                          serverConfig.settings,
                          serverConfig.environment.platform.os,
                        )
                      : resolveOnboardingProviderInstallCommand(
                          driver,
                          serverConfig.environment.platform.os,
                        ),
                    keybindings: serverConfig.keybindings,
                  });
                }}
              />
            ) : (
              <AgentCard
                key={driver}
                driver={driver}
                provider={provider}
                terminalOpen={terminalSession?.driver === driver}
                terminalAvailable={serverConfig !== null && canOperateTerminal}
                onOpenTerminal={() => {
                  if (
                    provider === undefined ||
                    serverConfig === null ||
                    !readEnvironmentScope(environmentId, AuthTerminalOperateScope)
                  )
                    return;
                  setTerminalSession({
                    environmentId,
                    driver,
                    providerInstanceId: provider.instanceId,
                    cwd: serverConfig.cwd,
                    command: provider.installed
                      ? resolveOnboardingProviderLoginCommand(
                          provider,
                          serverConfig.settings,
                          serverConfig.environment.platform.os,
                        )
                      : resolveOnboardingProviderInstallCommand(
                          driver,
                          serverConfig.environment.platform.os,
                        ),
                    keybindings: serverConfig.keybindings,
                  });
                }}
              />
            ),
          )}
      </div>
      {!onlyInstance &&
      providers?.some(
        (provider) =>
          provider.driver === "codex" && getOnboardingProviderState(provider) === "ready",
      ) ? (
        <div className="mt-3">
          <Button size="xs" variant="ghost-muted" onClick={() => setAddingAccount(true)}>
            Connect another ChatGPT account
          </Button>
        </div>
      ) : null}
      {addingAccount ? (
        <AddManagedCodexAccountDialog
          environmentId={environmentId}
          onClose={() => setAddingAccount(false)}
          onAccountCreated={(instanceId, displayName) =>
            setCreatedAccount({ instanceId, displayName, autoStart: true })
          }
        />
      ) : null}
      {terminalSession !== null ? (
        <AgentInstallTerminal
          key={`${terminalSession.environmentId}:${terminalSession.providerInstanceId}:${terminalSession.driver}`}
          session={terminalSession}
          onCommandFinished={() =>
            void refreshProviders({
              environmentId: terminalSession.environmentId,
              input: { instanceId: terminalSession.providerInstanceId },
            })
          }
          onClose={() => {
            setTerminalSession(null);
            void refreshProviders({ environmentId, input: {} });
          }}
        />
      ) : null}
    </section>
  );
}

export function OnboardingCodexSetup({
  createdAccount,
  onAutoStartConsumed,
  environmentId,
  provider,
  serverConfig,
  terminalOpen,
  onOpenTerminal,
}: {
  readonly environmentId: EnvironmentId;
  readonly provider: ServerProvider | undefined;
  readonly serverConfig: ServerConfig;
  readonly terminalOpen: boolean;
  readonly onOpenTerminal: () => void;
  readonly createdAccount: {
    instanceId: ProviderInstanceId;
    displayName: string;
    autoStart: boolean;
  } | null;
  readonly onAutoStartConsumed: () => void;
}) {
  const canOperateTerminal = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const update = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const instanceId =
    createdAccount?.instanceId ??
    provider?.instanceId ??
    defaultInstanceIdForDriver(ProviderDriverKind.make("codex"));
  const settings = serverConfig.settings;
  const instance = settings.providerInstances[instanceId] ?? {
    driver: ProviderDriverKind.make("codex"),
    config: createdAccount ? { enabled: true, setupMode: "managed" } : {},
  };
  const mode = readCodexSetupMode(instance.config);
  const existingChosen =
    mode === "existing" &&
    instance.config !== null &&
    typeof instance.config === "object" &&
    "setupMode" in instance.config &&
    instance.config.setupMode === "existing";
  const changeMode = (setupMode: "managed" | "existing") => {
    if (!readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
    void update({
      operation: "upsert",
      instanceId,
      expectedInstance: settings.providerInstances[instanceId] ?? null,
      instance: {
        ...instance,
        enabled: true,
        config: {
          ...(instance.config !== null && typeof instance.config === "object"
            ? instance.config
            : {}),
          enabled: true,
          setupMode,
        },
      },
    }).then((result) => {
      if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: "Could not change Codex setup",
        description: error instanceof Error ? error.message : String(error),
      });
    });
  };
  return existingChosen ? (
    <AgentCard
      driver="codex"
      provider={provider}
      terminalOpen={terminalOpen}
      terminalAvailable={canOperateTerminal}
      onOpenTerminal={onOpenTerminal}
    />
  ) : (
    <CodexSetupSection
      presentation="onboarding"
      autoStart={createdAccount?.autoStart === true}
      displayName={createdAccount?.displayName}
      onAutoStartConsumed={onAutoStartConsumed}
      environmentId={environmentId}
      instanceId={instanceId}
      provider={provider}
      mode={mode}
      enabled={provider?.enabled ?? true}
      onModeChange={changeMode}
    />
  );
}

function AgentInstallTerminal({
  session,
  onCommandFinished,
  onClose,
}: {
  readonly session: AgentTerminalSession;
  readonly onCommandFinished: () => void;
  readonly onClose: () => void;
}) {
  const { command, cwd, driver, environmentId, keybindings, providerInstanceId } = session;
  const canOperateTerminal = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const canReadTerminal = useEnvironmentScope(environmentId, AuthTerminalReadScope);
  const [advancedTypography] = useLocalStorage(
    TYPOGRAPHY_ADVANCED_STORAGE_KEY,
    false,
    Schema.Boolean,
  );
  const openTerminal = useStableCallback(
    useAtomCommand(terminalEnvironment.open, { reportFailure: false }),
  );
  const writeTerminal = useStableCallback(
    useAtomCommand(terminalEnvironment.write, { reportFailure: false }),
  );
  const closeTerminal = useStableCallback(
    useAtomCommand(terminalEnvironment.close, { reportFailure: false }),
  );
  const setupQueueRef = useRef(Promise.resolve());
  const [terminalId] = useState(() => `onboarding-${driver}-${randomUUID()}`);
  const threadRef = scopeThreadRef(environmentId, AGENT_ONBOARDING_THREAD_ID);
  const [setupAttempt, setSetupAttempt] = useState(0);
  const [settled, setSettled] = useState<{
    attempt: number;
    session: AgentTerminalSession;
    status: "ready" | "openFailed" | "writeFailed" | "accessChanged";
  } | null>(null);
  const setupState =
    settled?.session === session && settled.attempt === setupAttempt ? settled.status : "preparing";
  const terminalReady = setupState === "ready" || setupState === "writeFailed";
  const commandRunning = useThreadRunningTerminalIds({
    environmentId,
    threadId: AGENT_ONBOARDING_THREAD_ID,
  }).includes(terminalId);
  const commandStartedRef = useRef(false);
  const permissionRevision = useRef(0);
  const handleCommandFinished = useEffectEvent(onCommandFinished);

  // oxlint-disable-next-line ntpo/react-effect-budget -- track the setup terminal lifecycle across permission changes.
  useEffect(() => {
    if (!canOperateTerminal || !canReadTerminal) {
      permissionRevision.current++;
      commandStartedRef.current = false;
    } else if (commandRunning) {
      commandStartedRef.current = true;
    } else if (commandStartedRef.current) {
      commandStartedRef.current = false;
      if (
        readEnvironmentScope(environmentId, AuthTerminalOperateScope) &&
        readEnvironmentScope(environmentId, AuthTerminalReadScope)
      )
        handleCommandFinished();
    }
  }, [canOperateTerminal, canReadTerminal, commandRunning, environmentId]);

  // oxlint-disable-next-line ntpo/react-effect-budget -- open the authorized installation terminal and dispose it on exit.
  useEffect(() => {
    let active = true;

    const setSetupState = (status: "ready" | "openFailed" | "writeFailed" | "accessChanged") =>
      setSettled({ session, attempt: setupAttempt, status });
    const authorizedRevision = permissionRevision.current;
    const mayUseTerminal = () =>
      permissionRevision.current === authorizedRevision &&
      readEnvironmentScope(environmentId, AuthTerminalOperateScope) &&
      readEnvironmentScope(environmentId, AuthTerminalReadScope);

    setupQueueRef.current = setupQueueRef.current.then(async () => {
      if (!active) return;
      if (!mayUseTerminal()) {
        setSetupState("openFailed");
        return;
      }
      const opened = await openTerminal({
        environmentId,
        input: {
          threadId: AGENT_ONBOARDING_THREAD_ID,
          terminalId,
          cwd,
          providerInstanceId,
        },
      });
      if (opened._tag !== "Success") {
        if (active) setSetupState("openFailed");
        return;
      }

      if (!active) return;
      if (!mayUseTerminal()) {
        setSetupState("writeFailed");
        return;
      }

      const wrote = await writeTerminal({
        environmentId,
        input: { threadId: AGENT_ONBOARDING_THREAD_ID, terminalId, data: command },
      });
      if (!active) return;
      setSetupState(
        !mayUseTerminal() ? "accessChanged" : wrote._tag === "Success" ? "ready" : "writeFailed",
      );
    });

    return () => {
      active = false;
      setupQueueRef.current = setupQueueRef.current.then(async () => {
        if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) return;
        await closeTerminal({
          environmentId,
          input: { threadId: AGENT_ONBOARDING_THREAD_ID, terminalId, deleteHistory: true },
        });
      });
    };
  }, [
    closeTerminal,
    command,
    cwd,
    environmentId,
    openTerminal,
    providerInstanceId,

    session,
    setupAttempt,
    terminalId,
    writeTerminal,
  ]);

  return (
    <div
      data-thread-terminal-drawer
      className="mt-4 overflow-hidden rounded-lg border border-border/70 bg-background text-foreground"
    >
      <div className="flex items-center justify-between border-b border-border/60 bg-background/60 px-3 py-1.5">
        <span className="text-2xs font-medium text-muted-foreground">
          {!canOperateTerminal ? (
            "This connection cannot control terminals."
          ) : setupState === "accessChanged" ? (
            "Terminal access changed during setup."
          ) : setupState === "writeFailed" ? (
            <>
              Run <code className="rounded bg-muted px-1 font-mono">{command}</code> in this
              terminal.
            </>
          ) : setupState === "ready" ? (
            "Review the command, then press Enter to run it."
          ) : setupState === "openFailed" ? (
            "Could not open the setup terminal."
          ) : (
            "Preparing command..."
          )}
        </span>
        <div className="flex items-center gap-1">
          {setupState === "openFailed" ? (
            <Button
              size="xs"
              variant="ghost"
              disabled={!canOperateTerminal}
              onClick={() => {
                if (readEnvironmentScope(environmentId, AuthTerminalOperateScope)) {
                  setSetupAttempt((value) => value + 1);
                }
              }}
            >
              Retry
            </Button>
          ) : null}
          <Button size="xs" variant="ghost-muted" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
      <div className="h-64">
        {terminalReady && canReadTerminal ? (
          <TerminalViewport
            threadRef={threadRef}
            threadId={AGENT_ONBOARDING_THREAD_ID}
            terminalId={terminalId}
            terminalLabel={`Install ${driver}`}
            cwd={cwd}
            providerInstanceId={providerInstanceId}
            advancedTypography={advancedTypography}
            onSessionExited={onClose}
            autoFocus
            visible
            keybindings={keybindings}
          />
        ) : null}
      </div>
    </div>
  );
}
