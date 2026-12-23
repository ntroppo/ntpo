import { useDeviceActions } from "../fleet/deviceTasks";
import { ConfiguredSshHost } from "../fleet/FleetTmux";
import { useResearchLocale } from "~/research/i18n";
import { CloudEnvironmentConnectRows } from "../cloud/CloudEnvironmentConnectList";
import { useGT } from "gt-react";
import { useAddEnvironmentForm } from "./useAddEnvironmentForm";
import { isNtpoConnectUnavailable } from "./EnvironmentRow.logic";
import { disposableRouteRefusal, isHubNodesUnsupportedError } from "@ntpo/client-runtime/hub-nodes";
import * as Schema from "effect/Schema";
import { HandoffReview } from "../chat/HandoffReview";
import { desktopOwnsSshHostConfig } from "~/connection/platform";
import { SshRuntimeSettingsRow } from "./SshRuntimeSettingsRow";
import { PendingSshAddRow } from "./PendingSshAddRow";
import { type PendingSshAdd, pendingSshAddsAtom, startPendingSshAdd } from "./pendingSshAdds";
import { runSshAdd } from "./runSshAdd";
import { useConnectionRowLiveState } from "./useConnectionRowLiveState";
import { SshPreflightChecklist } from "./SshPreflightChecklist";
import {
  parseDesktopSshTarget,
  sshPreflightAction,
  sshPreflightFlow,
  unsavedManagedSshAlias,
} from "./SshPreflightChecklist.logic";
import { sshRuntime } from "~/state/sshRuntime";
import { sshRuntimeTargetKey } from "@ntpo/client-runtime/state/sshRuntime";
import {
  configuredSshAliases,
  formatDesktopSshConnectionError,
  parsePairingUrlFields,
  parseRemotePairingFields,
  savedConnectionPresentation,
  savedConnectionSshRoute,
  sshHostSuggestionValue,
  unsavedSshHostSuggestions,
} from "./ConnectionsSettings.logic";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { ConnectionDetails } from "./ConnectionDetails";
import {
  ChevronsLeftRightEllipsisIcon,
  CopyIcon,
  EllipsisIcon,
  PlusIcon,
  TerminalIcon,
} from "~/components/solar";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import {
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  SshHostAlias,
  SshHostProbeError,
  type SshHostProbeResult,
  type SshHostResult,
  type SshPreflightReport,
  AuthEnvironmentMaintainScope,
  type DesktopDiscoveredSshHost,
  type DesktopSshEnvironmentTarget,
  type EnvironmentId,
  resolveEnvironmentMachineKind,
} from "@ntpo/contracts";
import {
  RelayConnectionRegistration,
  RelayConnectionTarget,
  connectionRoutes,
  environmentMcpUrl,
  hasSavedBearerRoute,
  connectionAttemptRunning,
} from "@ntpo/client-runtime/connection";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import * as Option from "effect/Option";
import { useConnectionClipboardActions } from "./useConnectionClipboardActions";
import { useCopyConnectionDiagnostic } from "../../hooks/useCopyConnectionDiagnostic";
import { cn } from "../../lib/utils";
import { AutoConnectSshSetting } from "./AutoConnectSshSetting";
import { SettingsSection } from "./settingsLayout";
import { searchableSetting } from "./settingsSearch";
import { EnvironmentIconMenu } from "./EnvironmentIconPicker";
import { WorktreeCheckoutHealthNotice } from "./WorktreeCheckoutHealthNotice";
import {
  ConnectionDiagnosisPanel,
  ConnectionDiagnosisSummary,
  useConnectionDiagnosis,
} from "./ConnectionDiagnosisDetails";
import { usePreparedConnection } from "~/state/session";
import {
  EnvironmentRow,
  environmentTransportLabel,
  formatDesktopSshTarget,
} from "./EnvironmentRow";
import { Input } from "../ui/input";
import { CommandShortcut } from "../ui/command";
import {
  Autocomplete,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  AutocompletePopup,
} from "../ui/autocomplete";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import {
  AlertDialog,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { Alert, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import { AnimatedHeight } from "../AnimatedHeight";

import { isDesktopLocalConnectionTarget } from "~/connection/desktopLocal";
import {
  resolveServerConfigVersionMismatch,
  resolveServerSelfUpdateCapability,
  supportsDesktopAppUpdate,
  supportsServerUpdateThreadContinuation,
} from "~/versionSkew";
import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { RemoveNtpoConnectEnvironmentDialog } from "../clerk/RemoveNtpoConnectEnvironmentDialog";
import { environmentCatalog } from "~/connection/catalog";
import {
  connectPairing as connectPairingAtom,
  connectSshEnvironment as connectSshEnvironmentAtom,
} from "~/connection/onboarding";
import { readEnvironmentScope } from "~/state/session";
import { useEnvironmentQuery } from "~/state/query";
import { useRegisteredAliases } from "~/state/registeredSshHosts";
import { desktopSshHostsStateAtom, filterDiscoveredSshHosts } from "~/state/desktopSshHosts";
import {
  type EnvironmentPresentation,
  useEnvironments,
  usePrimaryEnvironment,
  useRelayEnvironmentDiscovery,
} from "~/state/environments";
import { APP_VERSION } from "~/branding";
import { requestConfirmDialog } from "~/confirmDialog";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  environmentUpdateStatesAtom,
  primaryServerKeybindingsAtom,
  serverEnvironment,
} from "~/state/server";
import { environmentIdsKey } from "~/state/environmentAtomList";
import {
  OutdatedServerUpdateAction,
  ServerUpdateAction,
  ServerUpdateProgress,
  ServerUpdatesAction,
  type ServerUpdateTarget,
} from "../ServerUpdateAction";
import {
  resolveShortcutCommand,
  shortcutLabelForCommand,
  threadJumpCommandForIndex,
  threadJumpIndexFromCommand,
} from "../../keybindings";

const EMPTY_DISCOVERED_SSH_HOSTS: ReadonlyArray<DesktopDiscoveredSshHost> = [];
const NO_SSH_RUNTIME_STATUS = Atom.make(null);
const isSshHostAlias = Schema.is(SshHostAlias);
const isSshHostProbeError = Schema.is(SshHostProbeError);

function sshHostProbeErrorText(
  error: typeof SshHostProbeError.Type,
  port: number,
  gt: ReturnType<typeof useGT>,
) {
  switch (error.reason) {
    case "unreachable":
      return gt("Can't reach {host}. Check the address and that SSH is running, then try again.", {
        host: error.host,
      });
    case "connection_refused":
      return gt(
        "{host} refused the connection on port {port}. Check the SSH port, then try again.",
        { host: error.host, port },
      );
    case "alias_conflict":
      return gt("{host} is already used by another SSH host. Pick a different name.", {
        host: error.host,
      });
    case "invalid_request":
    case "operation_failed":
      return error.message;
  }
}

function sshSetupError(result: SshHostResult, host: string, gt: ReturnType<typeof useGT>) {
  return result.kind === "error"
    ? result.code === "host_unreachable"
      ? gt("Can't reach {host}. Check that it's running and reachable, then try again.", { host })
      : result.message
    : null;
}

function savedDesktopSshTarget(environment: EnvironmentPresentation) {
  return window.desktopBridge === undefined
    ? null
    : (savedConnectionSshRoute(environment)?.target ?? null);
}

type SavedBackendListRowProps = {
  environment: EnvironmentPresentation;
  removingEnvironmentId: EnvironmentId | null;
  onSetEnabled: (environmentId: EnvironmentId, enabled: boolean) => void;
  onRemove: (environment: EnvironmentPresentation) => void;
  onAddRoute: (environment: EnvironmentPresentation) => void;
  onForget: ((environment: EnvironmentPresentation) => void) | undefined;
  onReviewTrust: (environment: EnvironmentPresentation) => void;
};

function savedSshEnvironmentKeys(environments: ReadonlyArray<EnvironmentPresentation>) {
  const keys = new Set<string>();
  for (const environment of environments) {
    const profile = environment.entry.profile;
    if (
      environment.entry.target._tag !== "SshConnectionTarget" ||
      Option.isNone(profile) ||
      profile.value._tag !== "SshConnectionProfile"
    ) {
      continue;
    }
    const target = profile.value.target;
    keys.add(target.alias);
    keys.add(formatDesktopSshTarget(target));
  }
  return keys;
}

function SavedBackendListRow({
  environment,
  removingEnvironmentId,
  onSetEnabled,
  onRemove,
  onAddRoute,
  onForget,
  onReviewTrust,
}: SavedBackendListRowProps) {
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const [refreshHost, setRefreshHost] = useState<HTMLDivElement | null>(null);
  const environmentId = environment.environmentId;
  const unsupported = environment.connection.phase === "unsupported";
  const blocked = unsupported && !hasSavedBearerRoute(environment.entry);
  const enabled = environment.entry.enabled && !unsupported;
  const isConnected = environment.connection.phase === "connected";
  const isRemoving = removingEnvironmentId === environmentId;
  const savedSshTarget = savedDesktopSshTarget(environment);
  const runtimeAtom =
    savedSshTarget === null
      ? NO_SSH_RUNTIME_STATUS
      : sshRuntime.statusAtom({ environmentId, target: savedSshTarget });
  const runtimeResult = useAtomValue(runtimeAtom);
  const runtimeStatus = runtimeResult?.status;
  const errorTraceId = environment.connection.traceId;
  const copyDiagnostic = useCopyConnectionDiagnostic(environment);
  const { copyTraceId, copyMcpUrl } = useConnectionClipboardActions();
  const versionMismatch = resolveServerConfigVersionMismatch(environment.serverConfig);
  const serverUpdateState = useAtomValue(serverEnvironment.updateStateAtom(environmentId));
  const resumingServerUpdate =
    serverUpdateState.status === "running" && serverUpdateState.stage === "resuming";
  const status = savedConnectionPresentation({ environment, runtimeStatus, ko });
  const retryNow = useAtomCommand(environmentCatalog.retryNow);
  const retry = () => void retryNow(environmentId);
  const { connection } = environment;
  const live = useConnectionRowLiveState({ environmentId, connection, enabled, retry });
  const {
    diagnosis: currentDiagnosis,
    state: connectionState,
    relayOnly,
  } = useConnectionDiagnosis(environment);

  const diagnosis =
    resumingServerUpdate ||
    isNtpoConnectUnavailable(environment.entry) ||
    status.preparationPhase !== undefined ||
    (runtimeStatus?.state === "preparing" && status.tone !== "error")
      ? null
      : currentDiagnosis;
  const serverVersion = environment.serverConfig?.environment.serverVersion ?? null;

  const relayDiscovery = useRelayEnvironmentDiscovery();
  const discoveredDescriptor = Option.getOrNull(
    relayDiscovery.environments.get(environmentId)?.status ?? Option.none(),
  )?.descriptor;
  const [lastDescriptor, setLastDescriptor] = useState(discoveredDescriptor);
  if (discoveredDescriptor !== undefined && discoveredDescriptor !== lastDescriptor) {
    setLastDescriptor(discoveredDescriptor);
  }
  const discoveredRelayHttpBaseUrl =
    relayDiscovery.environments.get(environmentId)?.environment.endpoint.httpBaseUrl;
  const prepared = usePreparedConnection(environmentId);
  const snapshotAge = live.snapshotAge;
  const connectedTarget = isConnected && prepared._tag === "Some" ? prepared.value.target : null;
  const mcpUrl = environmentMcpUrl({
    entry: environment.entry,
    relayHttpBaseUrl: discoveredRelayHttpBaseUrl,
    connectedTarget,
  });
  const machineKind = resolveEnvironmentMachineKind(
    environment.serverConfig ??
      (lastDescriptor === undefined ? null : { environment: lastDescriptor }),
  );
  const routeCount = connectionRoutes(environment.entry).length;
  const transport = environmentTransportLabel(environment, connectedTarget);
  const normalRuntime =
    runtimeStatus?.state === "ready" &&
    !runtimeStatus.refreshDeferred &&
    runtimeStatus.runtimeVersion === runtimeStatus.requestedVersion;
  const subtitleText = [
    diagnosis ? null : resumingServerUpdate ? (ko ? "다시 시작 중" : "Restarting") : status.text,
    snapshotAge,
    enabled && versionMismatch ? serverVersion : null,
    normalRuntime ? null : status.runtimeText,
  ]
    .filter(Boolean)
    .join(" · ");

  const showUpdateAction =
    enabled &&
    isConnected &&
    versionMismatch !== null &&
    (serverUpdateState.status === "idle" || serverUpdateState.status === "failed");

  const statusTooltip = isNtpoConnectUnavailable(environment.entry)
    ? gt("Coming soon. Connect with Tailscale for now.")
    : [
        [status.tooltipText, snapshotAge].filter(Boolean).join(" · "),
        versionMismatch
          ? gt("Update available: {serverVersion} → {clientVersion}", {
              serverVersion: versionMismatch.serverVersion,
              clientVersion: versionMismatch.clientVersion,
            })
          : null,
      ]
        .filter(Boolean)
        .join("\n");

  return (
    <EnvironmentRow
      kind={machineKind}
      label={environment.label}
      sourceLabel={gt("Saved")}
      dimmed={!enabled}
      subtitle={
        <span className="flex min-w-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              payload={statusTooltip}
              render={
                <span
                  className={cn(
                    "min-w-0 wrap-anywhere break-keep",
                    enabled && isConnected && !resumingServerUpdate && "text-success-foreground",
                    enabled &&
                      status.tone === "error" &&
                      !resumingServerUpdate &&
                      !diagnosis &&
                      "text-destructive",
                  )}
                />
              }
            >
              {subtitleText}
            </TooltipTrigger>
            <TooltipPopup side="top" className="whitespace-pre-wrap">
              {statusTooltip}
            </TooltipPopup>
          </Tooltip>
        </span>
      }
      below={
        <>
          {diagnosis ? (
            <ConnectionDiagnosisSummary
              diagnosis={diagnosis}
              retryAt={connectionState.phase === "backoff" ? connectionState.retryAt : null}
              attempt={connectionState.attempt}
            />
          ) : null}
          {savedSshTarget ? (
            <SshRuntimeSettingsRow
              environmentId={environmentId}
              target={savedSshTarget}
              enabled={environment.entry.enabled && !isRemoving}
              preparationInSubtitle={
                (!resumingServerUpdate && status.preparationPhase !== undefined) ||
                (runtimeStatus?.state === "preparing" && status.runtimeText !== null)
              }
              {...(status.preparationPhase !== undefined
                ? { preparationProgress: { phase: status.preparationPhase } }
                : {})}
              onReviewTrust={() => onReviewTrust(environment)}
              onRetry={retry}
              connecting={enabled && connectionAttemptRunning(connection)}
              onRefreshConnection={live.refreshConnection}
              {...(!live.refreshConnection &&
              !diagnosis &&
              status.tone !== "error" &&
              !connection.unreachable
                ? { refreshHost }
                : {})}
            />
          ) : serverUpdateState.status !== "idle" ? (
            <div className="mt-1 max-w-md">
              <ServerUpdateProgress state={serverUpdateState} />
            </div>
          ) : null}
        </>
      }
      detail={
        <>
          {diagnosis ? (
            <ConnectionDiagnosisPanel
              hostLabel={environment.label}
              diagnosis={diagnosis}
              onRetry={() => void retryNow(environmentId)}
              onAddRoute={relayOnly ? () => onAddRoute(environment) : null}
            />
          ) : null}
          {enabled ? (
            <WorktreeCheckoutHealthNotice
              health={environment.serverConfig?.worktreeCheckoutHealth}
              hostLabel={environment.label}
            />
          ) : null}

          <ConnectionDetails environment={environment} onAddRoute={() => onAddRoute(environment)}>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-muted-foreground wrap-anywhere">
              <span>
                {transport === `SSH ${environment.label}` ? "SSH" : transport}
                {routeCount > 1 && (
                  <>
                    {" "}
                    ·{" "}
                    {ko
                      ? `경로 ${routeCount}개`
                      : gt("{count, plural, one {# route} other {# routes}}", {
                          count: routeCount,
                        })}
                  </>
                )}
              </span>
              {normalRuntime && status.runtimeText && <span>{status.runtimeText}</span>}
              {savedSshTarget && <div ref={setRefreshHost} className="empty:hidden" />}
            </div>
          </ConnectionDetails>
        </>
      }
    >
      {savedSshTarget === null &&
      unsupported &&
      environment.entry.serverUpdateRequired === true &&
      serverUpdateState.status !== "running" ? (
        <OutdatedServerUpdateAction
          environmentId={environmentId}
          serverLabel={gt("{environment} server", { environment: environment.label })}
          fromVersion={lastDescriptor?.serverVersion}
          targetVersion={APP_VERSION}
          label={serverUpdateState.status === "failed" ? gt("Retry update") : gt("Update")}
        />
      ) : null}
      {savedSshTarget === null && showUpdateAction ? (
        <ServerUpdateAction
          environmentId={environmentId}
          serverLabel={gt("{environment} server", { environment: environment.label })}
          selfUpdate={resolveServerSelfUpdateCapability(environment.serverConfig)}
          installation={environment.serverConfig?.environment.capabilities.serverInstallation}
          desktopAppUpdate={supportsDesktopAppUpdate(environment.serverConfig)}
          threadContinuation={supportsServerUpdateThreadContinuation(environment.serverConfig)}
          targetVersion={versionMismatch.clientVersion}
          label={serverUpdateState.status === "failed" ? gt("Retry update") : gt("Update")}
          appearance="icon"
        />
      ) : null}
      <Tooltip>
        <TooltipTrigger
          render={
            <Switch
              size="sm"
              checked={enabled}
              disabled={isRemoving || blocked}
              aria-label={
                enabled
                  ? gt("Switch off {environment}", { environment: environment.label })
                  : gt("Switch on {environment}", { environment: environment.label })
              }
              onCheckedChange={(checked) => onSetEnabled(environmentId, checked)}
            />
          }
        />
        <TooltipPopup side="top">
          {blocked ? gt("Client not supported") : enabled ? gt("Switch off") : gt("Switch on")}
        </TooltipPopup>
      </Tooltip>
      <Menu>
        <MenuTrigger
          render={
            <Button
              type="button"
              variant="ghost-muted"
              size="icon-sm"
              disabled={isRemoving}
              aria-label={gt("More actions for {environment}", { environment: environment.label })}
            />
          }
        >
          <EllipsisIcon className="size-3.5" />
        </MenuTrigger>
        <MenuPopup align="end">
          <EnvironmentIconMenu
            environmentId={environmentId}
            serverConfig={environment.serverConfig}
          />
          {mcpUrl ? (
            <MenuItem onClick={() => copyMcpUrl(mcpUrl)}>
              <CopyIcon />
              {gt("Copy MCP URL")}
            </MenuItem>
          ) : null}
          {errorTraceId ? (
            <MenuItem onClick={() => copyTraceId(errorTraceId)}>
              <CopyIcon />
              {gt("Copy trace ID")}
            </MenuItem>
          ) : null}
          <MenuItem onClick={copyDiagnostic}>
            <CopyIcon />
            {gt("Copy diagnostic")}
          </MenuItem>
          <MenuSeparator />
          {savedSshTarget && isSshHostAlias(savedSshTarget.alias) && onForget ? (
            <MenuItem variant="destructive" onClick={() => onForget(environment)}>
              {gt("Forget host…")}
            </MenuItem>
          ) : null}
          <MenuItem variant="destructive" onClick={() => onRemove(environment)}>
            {isRemoving ? gt("Removing…") : gt("Remove from this device…")}
          </MenuItem>
        </MenuPopup>
      </Menu>
    </EnvironmentRow>
  );
}

export function ConnectionEnvironmentsSection({
  sshDialogRef,
  title,
  searchable = true,
  headerAction,
}: {
  readonly title?: string;

  readonly searchable?: boolean;
  readonly headerAction?: ReactNode;
  readonly sshDialogRef?: Ref<{ openSsh: (alias?: string) => void }>;
}) {
  const gt = useGT();
  const desktopBridge = window.desktopBridge;
  const { environments } = useEnvironments();
  const primaryEnvironment = usePrimaryEnvironment();
  const primaryEnvironmentId = primaryEnvironment?.environmentId ?? null;
  const savedEnvironments = environments.filter(
    (environment) => environment.entry.target._tag !== "PrimaryConnectionTarget",
  );
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const connectPairing = useAtomCommand(connectPairingAtom, { reportFailure: false });
  const connectSshEnvironment = useAtomCommand(connectSshEnvironmentAtom, {
    reportFailure: false,
  });
  const preflightSshHost = useAtomCommand(serverEnvironment.preflightSshHost, {
    reportFailure: false,
  });
  const probeSshHost = useAtomCommand(serverEnvironment.probeSshHost, { reportFailure: false });
  const trustSshHost = useAtomCommand(serverEnvironment.trustSshHost, { reportFailure: false });
  const forgetSshHost = useAtomCommand(serverEnvironment.forgetSshHost, { reportFailure: false });
  const removeEnvironment = useAtomCommand(environmentCatalog.remove, { reportFailure: false });
  const registerEnvironment = useAtomCommand(environmentCatalog.register, {
    reportFailure: false,
  });
  const relayDiscoveryState = useRelayEnvironmentDiscovery();
  const setEnvironmentEnabled = useAtomCommand(environmentCatalog.setEnabled, {
    reportFailure: false,
  });

  const listedEnvironments = savedEnvironments.filter(
    (environment) => !isDesktopLocalConnectionTarget(environment.entry.target),
  );

  const savedUpdateStates = useAtomValue(
    environmentUpdateStatesAtom(
      environmentIdsKey(savedEnvironments.map(({ environmentId }) => environmentId)),
    ),
  );
  const savedServerUpdateStates = savedEnvironments.map((environment, index) => ({
    environment,
    updateStatus: savedUpdateStates[index]!.status,
  }));
  const savedServerUpdateTargets = savedServerUpdateStates.flatMap(
    ({ environment, updateStatus }): ServerUpdateTarget[] => {
      const mismatch = resolveServerConfigVersionMismatch(environment.serverConfig);
      const selfUpdate = resolveServerSelfUpdateCapability(environment.serverConfig);
      const desktopAppUpdate = supportsDesktopAppUpdate(environment.serverConfig);
      if (
        !mismatch ||
        updateStatus === "running" ||
        !environment.entry.enabled ||
        environment.connection.phase !== "connected" ||
        isDesktopLocalConnectionTarget(environment.entry.target) ||
        selfUpdate === null ||
        (selfUpdate === "desktop-managed" && !desktopAppUpdate)
      ) {
        return [];
      }
      return [
        {
          environmentId: environment.environmentId,
          serverLabel: environment.label,
          selfUpdate,
          installation: environment.serverConfig?.environment.capabilities.serverInstallation,
          desktopAppUpdate,
          threadContinuation: supportsServerUpdateThreadContinuation(environment.serverConfig),
          continueThreadsAfterServerUpdate:
            environment.serverConfig?.settings.continueThreadsAfterServerUpdate ?? false,
          targetVersion: mismatch.clientVersion,
        },
      ];
    },
  );
  const savedDesktopSshEnvironmentKeys = savedSshEnvironmentKeys(savedEnvironments);
  const [addBackendDialogOpen, setAddBackendDialogOpen] = useState(false);

  const [routeTarget, setRouteTarget] = useState<EnvironmentPresentation | null>(null);
  const addForm = useAddEnvironmentForm();
  const [savedBackendMode, setSavedBackendMode] = addForm.mode;
  const [savedBackendHost, setSavedBackendHost] = addForm.host;
  const [savedBackendPairingCode, setSavedBackendPairingCode] = addForm.pairingCode;
  const [savedBackendSshHost, setSavedBackendSshHost] = addForm.sshHost;
  const [savedBackendSshUsername, setSavedBackendSshUsername] = addForm.sshUsername;
  const [savedBackendSshPort, setSavedBackendSshPort] = addForm.sshPort;
  const [sshHostSuggestionsOpen, setSshHostSuggestionsOpen] = addForm.suggestionsOpen;

  const highlightedSshHostRef = useRef<DesktopDiscoveredSshHost | undefined>(undefined);
  const [sshPreflight, setSshPreflight] = useState<{
    readonly report: SshPreflightReport;
    readonly target: DesktopSshEnvironmentTarget;
  } | null>(null);
  const [isCheckingSsh, setIsCheckingSsh] = useState(false);
  const [sshProbe, setSshProbe] = useState<SshHostProbeResult | null>(null);
  const sshAddInFlight = useRef(false);
  const atomRegistry = useContext(RegistryContext);
  const pendingSshAdds = useAtomValue(pendingSshAddsAtom);
  const sshReviewGeneration = useRef(0);
  const [pendingForget, setPendingForget] = useState<EnvironmentPresentation | null>(null);
  const forgetAlias = pendingForget ? savedDesktopSshTarget(pendingForget)?.alias : undefined;
  const [removeForgottenConnection, setRemoveForgottenConnection] = useState(false);
  const [forgetBusy, setForgetBusy] = useState(false);
  const [forgetError, setForgetError] = useState<string | null>(null);
  const canAddHubNode = useAtomValue(
    serverEnvironment.addHubNode.permissionAtom(primaryEnvironmentId),
  );
  const addHubNode = useAtomCommand(serverEnvironment.addHubNode, { reportFailure: false });
  const registerSavedHubNode = async (target: DesktopSshEnvironmentTarget, label: string) => {
    if (!desktopBridge || !primaryEnvironmentId || !canAddHubNode) return;
    const result = await addHubNode({
      environmentId: primaryEnvironmentId,
      input: {
        kind: "ssh",
        alias: target.alias,
        hostname: target.hostname,
        username: target.username,
        port: target.port,
        label: (label.trim() || target.alias).slice(0, 120),
      },
    });
    if (
      result._tag === "Failure" &&
      !isAtomCommandInterrupted(result) &&
      !isHubNodesUnsupportedError(result.cause)
    ) {
      toastManager.add({
        type: "error",
        title: "Device saved on this desktop, but couldn't be added to the hub",
        actionProps: {
          children: "Retry",
          onClick: () => {
            void deviceTasks.refresh(target.alias);
            void registerSavedHubNode(target, label);
          },
        },
      });
    }
  };
  const canWriteSsh = useAtomValue(
    serverEnvironment.trustSshHost.permissionAtom(primaryEnvironmentId),
  );
  const canPreflightSsh = useAtomValue(
    serverEnvironment.preflightSshHost.permissionAtom(primaryEnvironmentId),
  );
  const primaryHttpBaseUrl =
    primaryEnvironment?.entry.target._tag === "PrimaryConnectionTarget"
      ? primaryEnvironment.entry.target.httpBaseUrl
      : null;
  const ownsSshConfig = desktopOwnsSshHostConfig(desktopBridge, primaryHttpBaseUrl);
  const [savedBackendError, setSavedBackendError] = useState<string | null>(null);
  const [isAddingSavedBackend, setIsAddingSavedBackend] = useState(false);
  const [removingSavedEnvironmentId, setRemovingSavedEnvironmentId] =
    useState<EnvironmentId | null>(null);
  const isSshDiscoveryActive =
    desktopBridge !== undefined && addBackendDialogOpen && savedBackendMode === "ssh";
  const deviceTasks = useDeviceActions();
  const sshKo = useResearchLocale() === "ko";
  const [registeredAliases] = useRegisteredAliases();
  const desktopSshHosts = useEnvironmentQuery(
    isSshDiscoveryActive ||
      (ownsSshConfig && desktopBridge?.readTmux && registeredAliases.length > 0)
      ? desktopSshHostsStateAtom
      : null,
  );

  const hubNodes = useEnvironmentQuery(
    primaryEnvironmentId === null
      ? null
      : serverEnvironment.hubNodesLive({ environmentId: primaryEnvironmentId, input: {} }),
  ).data?.nodes;

  const refreshDesktopSshHosts = desktopSshHosts.refresh;
  useEffect(() => {
    if (isSshDiscoveryActive) refreshDesktopSshHosts();
  }, [isSshDiscoveryActive, refreshDesktopSshHosts]);
  const discoveredSshHosts = desktopSshHosts.data ?? EMPTY_DISCOVERED_SSH_HOSTS;
  const sshConfigDestination = sshPreflight?.report.destination.alias
    ? sshPreflight.report.destination
    : null;
  const configuredSshAlias =
    sshConfigDestination !== null ||
    discoveredSshHosts.some(
      (target) =>
        target.source === "ssh-config" &&
        target.alias.toLowerCase() === savedBackendSshHost.trim().toLowerCase(),
    );
  const unsavedDiscoveredSshHosts = unsavedSshHostSuggestions(
    discoveredSshHosts,
    savedDesktopSshEnvironmentKeys,
  );
  const filteredDiscoveredSshHosts = filterDiscoveredSshHosts(
    unsavedDiscoveredSshHosts,
    savedBackendSshHost,
  );
  const isLoadingDiscoveredSshHosts = desktopSshHosts.isPending && desktopSshHosts.data === null;
  const discoveredSshHostsError = desktopSshHosts.error;
  const hasSshHostSuggestionContent =
    desktopBridge !== undefined &&
    (isLoadingDiscoveredSshHosts || unsavedDiscoveredSshHosts.length > 0);

  const connectSavedBackendSshTarget = (target: DesktopSshEnvironmentTarget) => {
    if (primaryEnvironmentId === null) return;
    if (
      target.alias.startsWith("ntpo-") &&
      !readEnvironmentScope(primaryEnvironmentId, AuthEnvironmentMaintainScope)
    ) {
      setSavedBackendError(
        gt("This device can't set up hosts on this environment. Ask its owner for full access."),
      );
      return;
    }
    const route = routeTarget;
    const environmentId = primaryEnvironmentId;
    const started = startPendingSshAdd(atomRegistry, {
      key: sshRuntimeTargetKey({ environmentId, target }),
      environmentId,
      target,
      label: route?.label ?? target.alias,
      routeEnvironmentId: route?.environmentId ?? null,
      run: (report) =>
        runSshAdd(connectSshEnvironment, {
          environmentId,
          target,
          expectedEnvironmentId: route?.environmentId ?? null,
          report,
        }),
      onConnected: () => {
        void deviceTasks.refresh(target.alias);
        void registerSavedHubNode(target, route?.label ?? target.alias);
        toastManager.add({
          type: "success",
          title: route ? gt("Route added") : gt("Environment connected"),
          description: route
            ? gt("{environment} can now be reached over SSH {host}.", {
                environment: route.label,
                host: target.alias,
              })
            : gt("{host} is ready over an SSH-managed tunnel.", { host: target.alias }),
        });
      },
    });
    if (started === null) {
      setSavedBackendError(
        gt("ntpo is already adding {host}. Its progress is in the Connections list.", {
          host: target.alias,
        }),
      );
      return;
    }
    invalidateSshPreflight();
    addForm.reset();
    setAddBackendDialogOpen(false);
  };
  const reviewPendingSshTrust = (add: PendingSshAdd) => {
    const route =
      savedEnvironments.find(
        (environment) => environment.environmentId === add.routeEnvironmentId,
      ) ?? null;
    const configAlias = add.target.alias !== add.target.hostname;
    invalidateSshPreflight();
    setRouteTarget(route);
    setSavedBackendMode("ssh");
    setSavedBackendSshHost(add.target.alias);
    setSavedBackendSshUsername(configAlias ? "" : (add.target.username ?? ""));
    setSavedBackendSshPort(configAlias || add.target.port === null ? "" : String(add.target.port));
    setAddBackendDialogOpen(true);
  };

  const invalidateSshPreflight = () => {
    sshReviewGeneration.current += 1;
    sshAddInFlight.current = false;
    setSshPreflight(null);
    setSshProbe(null);
    setIsCheckingSsh(false);
    setIsAddingSavedBackend(false);
    setSavedBackendError(null);
  };

  const openSsh = (alias?: string) => {
    if (!desktopBridge || addBackendDialogOpen || isAddingSavedBackend) return;
    invalidateSshPreflight();
    addForm.reset();
    setRouteTarget(null);
    setSavedBackendMode("ssh");
    if (alias) setSavedBackendSshHost(alias);
    setAddBackendDialogOpen(true);
  };
  useImperativeHandle(sshDialogRef, () => ({ openSsh }));

  const unsavedManagedAlias = unsavedManagedSshAlias(
    sshPreflight?.report ?? null,
    savedEnvironments.map((environment) => environment.entry),
  );
  const forgetUnsavedSshHost = async (alias: string) => {
    if (primaryEnvironmentId === null || !ownsSshConfig || sshAddInFlight.current) return;
    const confirmed = await requestConfirmDialog(
      [
        gt("Forget {host}?", { host: alias }),
        gt(
          "ntpo removes the SSH entry and pinned key it added for this host. Your own SSH config and keys stay.",
        ),
      ].join("\n"),
      { variant: "destructive" },
    );
    if (confirmed !== true) return;
    sshAddInFlight.current = true;
    setIsAddingSavedBackend(true);
    const result = await forgetSshHost({
      environmentId: primaryEnvironmentId,
      input: { host: alias, stopRuntime: "no" },
    });
    sshAddInFlight.current = false;
    setIsAddingSavedBackend(false);
    const message =
      result._tag === "Failure"
        ? gt("Could not forget this host. Check your permissions and try again.")
        : sshSetupError(result.value, alias, gt);
    if (message) {
      setSavedBackendError(message);
      return;
    }
    invalidateSshPreflight();
    setSavedBackendSshHost("");
    setSavedBackendSshUsername("");
    setSavedBackendSshPort("");
    refreshDesktopSshHosts();
  };

  const checkSavedBackendSshTarget = async (target: DesktopSshEnvironmentTarget) => {
    if (sshAddInFlight.current) return;
    if (!ownsSshConfig || primaryEnvironmentId === null) {
      setSavedBackendError(gt("Add new SSH hosts from the machine that runs this environment."));
      return;
    }
    if (!canPreflightSsh) {
      setSavedBackendError(gt("Manage settings permission is required to check an SSH host."));
      return;
    }
    const generation = ++sshReviewGeneration.current;
    sshAddInFlight.current = true;
    setIsCheckingSsh(true);
    setSshPreflight(null);
    setSavedBackendError(null);
    const result = await preflightSshHost({
      environmentId: primaryEnvironmentId,
      input: {
        host: target.alias,
        ...(target.username ? { user: target.username } : {}),
        ...(target.port !== null ? { port: target.port } : {}),
      },
    });
    if (generation !== sshReviewGeneration.current) return;
    if (result._tag === "Success") {
      const report = result.value;
      const destination = report.destination;

      if (destination.alias !== undefined && destination.alias !== target.alias) {
        setSavedBackendSshHost(destination.alias);
        setSavedBackendSshUsername("");
        setSavedBackendSshPort("");
      }
      setSshPreflight({
        report,
        target: {
          alias: destination.alias ?? target.alias,
          hostname: destination.hostname,
          username: destination.user,
          port: target.port,
        },
      });
      if (sshPreflightFlow(report) === "review" && canWriteSsh) {
        const probe = await probeSshHost({
          environmentId: primaryEnvironmentId,
          input: {
            address: target.alias,
            ...(target.username ? { user: target.username } : {}),
            ...(target.port !== null ? { port: target.port } : {}),
          },
        });
        if (generation !== sshReviewGeneration.current) return;
        if (probe._tag === "Success") setSshProbe(probe.value);
        else {
          const error = squashAtomCommandFailure(probe);
          setSavedBackendError(
            isSshHostProbeError(error)
              ? sshHostProbeErrorText(error, destination.port, gt)
              : gt("Could not review this SSH host. Try checking it again."),
          );
        }
      }
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      setSavedBackendError(
        isSshHostProbeError(error)
          ? sshHostProbeErrorText(error, target.port ?? 22, gt)
          : error instanceof Error
            ? error.message
            : gt("Could not check this SSH host. Try again."),
      );
    }
    sshAddInFlight.current = false;
    setIsCheckingSsh(false);
  };

  const answerSshTrust = async (accepted: boolean) => {
    if (sshProbe === null || primaryEnvironmentId === null || sshAddInFlight.current) return;
    if (!ownsSshConfig) {
      setSshProbe(null);
      setSavedBackendError(gt("Add new SSH hosts from the machine that runs this environment."));
      return;
    }
    const probe = sshProbe;
    const generation = sshReviewGeneration.current;
    sshAddInFlight.current = true;
    setIsAddingSavedBackend(true);
    const result = await trustSshHost({
      environmentId: primaryEnvironmentId,
      input: { probeId: probe.probeId, accepted },
    });
    if (generation !== sshReviewGeneration.current) return;
    sshAddInFlight.current = false;
    setIsAddingSavedBackend(false);
    setSshProbe(null);
    if (!accepted) {
      setSshPreflight(null);
      return;
    }
    if (result._tag === "Failure") {
      setSavedBackendError(gt("Could not approve this host. Try checking it again."));
      return;
    }
    const message = sshSetupError(result.value, probe.host, gt);
    if (message) {
      setSavedBackendError(message);
      return;
    }
    const alias = result.value.status?.host ?? probe.host;
    setSavedBackendSshHost(alias);
    setSavedBackendSshUsername("");
    setSavedBackendSshPort("");
    await checkSavedBackendSshTarget({ alias, hostname: alias, username: null, port: null });
  };

  const checkSavedBackendSshFields = async () => {
    let target: DesktopSshEnvironmentTarget;
    try {
      target = parseDesktopSshTarget({
        host: savedBackendSshHost,
        username: configuredSshAlias ? "" : savedBackendSshUsername,
        port: configuredSshAlias ? "" : savedBackendSshPort,
      });
    } catch (error) {
      setSavedBackendError(formatDesktopSshConnectionError(error));
      return;
    }
    await checkSavedBackendSshTarget(target);
  };

  const handleAddSavedBackend = async () => {
    if (savedBackendMode === "ssh") {
      if (
        isCheckingSsh ||
        isAddingSavedBackend ||
        sshProbe !== null ||
        !canPreflightSsh ||
        !ownsSshConfig
      )
        return;
      const flow = sshPreflightFlow(sshPreflight?.report ?? null);
      if (flow === "connect" && sshPreflight) connectSavedBackendSshTarget(sshPreflight.target);
      else if (flow === "check") await checkSavedBackendSshFields();
      return;
    }

    setIsAddingSavedBackend(true);
    setSavedBackendError(null);
    let remotePairingInput: ReturnType<typeof parseRemotePairingFields>;
    try {
      remotePairingInput = parseRemotePairingFields({
        host: savedBackendHost,
        pairingCode: savedBackendPairingCode,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to add backend.";
      setSavedBackendError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not add backend"),
          description: message,
        }),
      );
      setIsAddingSavedBackend(false);
      return;
    }

    const result = await connectPairing({
      ...remotePairingInput,
      ...(routeTarget ? { expectedEnvironmentId: routeTarget.environmentId } : {}),
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        const message = error instanceof Error ? error.message : "Failed to add backend.";
        setSavedBackendError(message);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt("Could not add backend"),
            description: message,
          }),
        );
      }
      setIsAddingSavedBackend(false);
      return;
    }

    addForm.reset();
    setAddBackendDialogOpen(false);
    toastManager.add(
      routeTarget
        ? {
            type: "success",
            title: gt("Route added"),
            description: gt("{environment} now has another way to connect.", {
              environment: routeTarget.label,
            }),
          }
        : {
            type: "success",
            title: gt("Device added"),
            description: gt("This device is saved and will reconnect when ntpo starts."),
          },
    );
    setIsAddingSavedBackend(false);
  };

  const handleSavedBackendSshFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter" && savedBackendSshHost.trim().length > 0) {
      event.preventDefault();
      void handleAddSavedBackend();
    }
  };

  const handleSelectSshHostSuggestion = async (target: DesktopDiscoveredSshHost) => {
    if (isAddingSavedBackend || !desktopBridge) return;
    invalidateSshPreflight();
    setSavedBackendSshHost(target.alias);
    setSavedBackendSshUsername("");

    const port = target.source === "known-hosts" ? target.port : null;
    setSavedBackendSshPort(port === null ? "" : String(port));
    await checkSavedBackendSshTarget({
      alias: target.alias,
      hostname: target.alias,
      username: null,
      port,
    });
  };

  const handleSavedBackendSshHostKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;

    const isSshHostPopupVisible = sshHostSuggestionsOpen && hasSshHostSuggestionContent;
    if (isSshHostPopupVisible) {
      const command = resolveShortcutCommand(event, keybindings, {
        platform: navigator.platform,
        context: { modelPickerOpen: false },
      });
      const index = threadJumpIndexFromCommand(command ?? "");

      if (index !== null) {
        event.preventDefault();
        event.stopPropagation();
        const target = filteredDiscoveredSshHosts[index];
        if (target) {
          setSshHostSuggestionsOpen(false);
          void handleSelectSshHostSuggestion(target);
        }
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    const hasHighlightedSshHost =
      isSshHostPopupVisible && highlightedSshHostRef.current !== undefined;
    if (
      !event.defaultPrevented &&
      !hasHighlightedSshHost &&
      event.key === "Enter" &&
      savedBackendSshHost.trim().length > 0
    ) {
      event.preventDefault();
      void handleAddSavedBackend();
    }
  };

  const handleSetSavedBackendEnabled = async (environmentId: EnvironmentId, enabled: boolean) => {
    setSavedBackendError(null);
    const result = await setEnvironmentEnabled({ environmentId, enabled });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message =
        error instanceof Error
          ? error.message
          : enabled
            ? gt("Failed to switch the backend on.")
            : gt("Failed to switch the backend off.");
      setSavedBackendError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: enabled ? gt("Could not switch backend on") : gt("Could not switch backend off"),
          description: message,
        }),
      );
    }
  };

  const removeSavedBackend = async (environment: EnvironmentPresentation) => {
    const environmentId = environment.environmentId;
    setRemovingSavedEnvironmentId(environmentId);
    setSavedBackendError(null);
    const target = savedDesktopSshTarget(environment);
    if (target) sshRuntime.forget(appAtomRegistry, { environmentId, target });
    const result = await removeEnvironment(environmentId);
    setRemovingSavedEnvironmentId(null);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message = error instanceof Error ? error.message : gt("Failed to remove backend.");
      setSavedBackendError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not remove backend"),
          description: message,
        }),
      );
    }
  };

  const [pendingNtpoConnectRemoval, setPendingNtpoConnectRemoval] =
    useState<EnvironmentPresentation | null>(null);
  const handleRemoveSavedBackend = async (environment: EnvironmentPresentation) => {
    if (environment.relayManaged && hasCloudPublicConfig()) {
      setPendingNtpoConnectRemoval(environment);
      return;
    }

    const confirmed = await requestConfirmDialog(
      [
        gt("Remove {environment} from this device?", { environment: environment.label }),
        gt(
          "This forgets its pairing, credentials, and cached threads here. Switch it off instead to keep it saved.",
        ),
      ].join("\n"),
      { variant: "destructive" },
    );
    if (confirmed === true) await removeSavedBackend(environment);
  };

  const confirmForgetSshHost = async () => {
    const environment = pendingForget;
    const target = environment && savedDesktopSshTarget(environment);
    if (
      !target ||
      primaryEnvironmentId === null ||
      forgetBusy ||
      !desktopOwnsSshHostConfig(desktopBridge, primaryHttpBaseUrl)
    )
      return;
    setForgetBusy(true);
    setForgetError(null);
    const forgetHost = async () => {
      const result = await forgetSshHost({
        environmentId: primaryEnvironmentId,
        input: { host: target.alias, stopRuntime: "if_idle" },
      });
      if (result._tag === "Failure") {
        setForgetError(gt("Could not forget this host. Check your permissions and try again."));
        return;
      }
      const message = sshSetupError(result.value, target.alias, gt);
      if (message) {
        setForgetError(message);
        return;
      }
      sshRuntime.forget(appAtomRegistry, { environmentId: environment.environmentId, target });
      if (removeForgottenConnection) await removeSavedBackend(environment);
      setPendingForget(null);
    };
    await forgetHost().finally(() => {
      setForgetBusy(false);
    });
  };

  const handleSavedBackendHostChange = (value: string) => {
    const parsedPairingUrl = parsePairingUrlFields(value);
    if (parsedPairingUrl) {
      setSavedBackendHost(parsedPairingUrl.host);
      setSavedBackendPairingCode(parsedPairingUrl.pairingCode);
      return;
    }
    setSavedBackendHost(value);
  };

  const renderConnectionModeCard = (input: {
    readonly mode: "remote" | "ssh";
    readonly title: string;
    readonly description: string;
    readonly icon?: ReactNode;
  }) => {
    const selected = savedBackendMode === input.mode;
    return (
      <button
        type="button"
        aria-pressed={selected}
        className={cn(
          "group flex min-h-24 items-start gap-3 rounded-lg border p-4 text-left",
          selected ? "border-primary/50 bg-primary/5" : "border-border/60 hover:bg-muted/40",
        )}
        disabled={isAddingSavedBackend}
        onClick={() => {
          if (sshProbe !== null) void answerSshTrust(false);
          invalidateSshPreflight();
          setSavedBackendMode(input.mode);
        }}
      >
        {input.icon ? (
          <span
            className={cn(
              "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border",
              selected
                ? "border-primary/30 bg-primary/10 text-primary"
                : "border-border/70 bg-background text-muted-foreground group-hover:text-foreground",
            )}
          >
            {input.icon}
          </span>
        ) : null}
        <span className="min-w-0">
          <span className="block text-sm font-medium text-foreground">{input.title}</span>
          <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
            {input.description}
          </span>
        </span>
      </button>
    );
  };

  const renderRemoteFields = () => (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-foreground">
            {gt("ntpo server")}
          </span>
          <Input
            value={savedBackendHost}
            onChange={(event) => handleSavedBackendHostChange(event.target.value)}
            placeholder="hub.tailnet-name.ts.net"
            disabled={isAddingSavedBackend}
            spellCheck={false}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-foreground">
            {gt("Pairing code")}
          </span>
          <Input
            value={savedBackendPairingCode}
            onChange={(event) => setSavedBackendPairingCode(event.target.value)}
            placeholder="PAIRCODE"
            disabled={isAddingSavedBackend}
            spellCheck={false}
          />
        </label>
      </div>
      <div>
        <span className="mt-1 block text-2xs text-muted-foreground">
          {gt("Paste a pairing link from an ntpo server on your tailnet to fill both fields.")}
        </span>
      </div>
    </div>
  );

  const relayRouteOffer =
    hasCloudPublicConfig() &&
    routeTarget !== null &&
    !routeTarget.relayManaged &&
    relayDiscoveryState.environments.has(routeTarget.environmentId)
      ? relayDiscoveryState.environments.get(routeTarget.environmentId)!.environment
      : null;
  const addRelayRoute = async () => {
    if (relayRouteOffer === null || routeTarget === null) return;
    setIsAddingSavedBackend(true);
    const result = await registerEnvironment(
      new RelayConnectionRegistration({
        target: new RelayConnectionTarget({
          environmentId: relayRouteOffer.environmentId,
          label: routeTarget.label,
        }),
      }),
    );
    setIsAddingSavedBackend(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        setSavedBackendError(
          error instanceof Error ? error.message : gt("Could not add the route."),
        );
      }
      return;
    }
    addForm.reset();
    setAddBackendDialogOpen(false);
    toastManager.add({
      type: "success",
      title: gt("Route added"),
      description: gt(
        "{environment} falls back to ntpo Connect when its other routes are unreachable.",
        { environment: routeTarget.label },
      ),
    });
  };
  const renderRemoteModeBody = () => (
    <div className="space-y-4">
      {relayRouteOffer !== null ? (
        <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
          <p className="text-xs text-muted-foreground">
            {gt("This machine is on your ntpo Connect account. Use it as a fallback route.")}
          </p>
          <Button
            size="xs"
            variant="outline"
            disabled={isAddingSavedBackend}
            onClick={() => void addRelayRoute()}
          >
            {gt("Add ntpo Connect")}
          </Button>
        </div>
      ) : null}
      {renderRemoteFields()}
      {savedBackendError ? <p className="text-xs text-destructive">{savedBackendError}</p> : null}
      <Button
        variant="outline"
        className="w-full"
        disabled={isAddingSavedBackend}
        onClick={() => void handleAddSavedBackend()}
      >
        <PlusIcon className="size-3.5" />
        {isAddingSavedBackend ? gt("Adding…") : routeTarget ? gt("Add route") : gt("Add device")}
      </Button>
    </div>
  );
  const sshAction = sshPreflightAction({
    report: sshPreflight?.report ?? null,
    checking: isCheckingSsh,
    busy: isAddingSavedBackend,
    reviewing: sshProbe !== null,
    allowed: canPreflightSsh && ownsSshConfig,
    hasHost: savedBackendSshHost.trim().length > 0,
  });
  const renderSshFields = () => (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="block">
          <label
            htmlFor="saved-backend-ssh-host"
            className="mb-1.5 block text-xs font-medium text-foreground"
          >
            {gt("SSH host or alias")}
          </label>
          <Autocomplete
            items={filteredDiscoveredSshHosts}
            itemToStringValue={sshHostSuggestionValue}
            mode="none"
            openOnInputClick
            open={sshHostSuggestionsOpen}
            onOpenChange={setSshHostSuggestionsOpen}
            onItemHighlighted={(target) => {
              highlightedSshHostRef.current = target;
            }}
            value={savedBackendSshHost}
            onValueChange={(value, eventDetails) => {
              invalidateSshPreflight();
              setSavedBackendSshHost(value);
              if (eventDetails.reason !== "item-press") return;

              const target = filteredDiscoveredSshHosts.find(
                (host) => sshHostSuggestionValue(host) === value,
              );
              if (target) void handleSelectSshHostSuggestion(target);
            }}
          >
            <AutocompleteInput
              id="saved-backend-ssh-host"
              onKeyDown={handleSavedBackendSshHostKeyDown}
              placeholder={gt("Search hosts or type devbox")}
              disabled={isAddingSavedBackend}
              spellCheck={false}
            />
            {hasSshHostSuggestionContent ? (
              <AutocompletePopup>
                {isLoadingDiscoveredSshHosts ? (
                  <div className="px-3 py-2 text-xs text-muted-foreground">
                    {gt("Loading hosts…")}
                  </div>
                ) : filteredDiscoveredSshHosts.length > 0 ? (
                  <AutocompleteList scrollAreaClassName="max-h-72">
                    {filteredDiscoveredSshHosts.map((target, index) => {
                      const address = formatDesktopSshTarget(target);
                      const shortcutCommand = index < 9 ? threadJumpCommandForIndex(index) : null;
                      const shortcutLabel = shortcutCommand
                        ? shortcutLabelForCommand(keybindings, shortcutCommand, navigator.platform)
                        : null;
                      return (
                        <AutocompleteItem
                          key={`${target.alias}:${target.hostname}:${target.port ?? ""}`}
                          value={target}
                          className="h-8 min-h-8 whitespace-nowrap"
                        >
                          <span className="min-w-0 truncate text-sm font-medium">
                            {target.alias}
                          </span>
                          {address !== target.alias ? (
                            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                              {address}
                            </span>
                          ) : (
                            <span className="flex-1" />
                          )}
                          {shortcutLabel ? (
                            <CommandShortcut className="shrink-0">{shortcutLabel}</CommandShortcut>
                          ) : null}
                        </AutocompleteItem>
                      );
                    })}
                  </AutocompleteList>
                ) : (
                  <AutocompleteEmpty className="break-all">
                    {gt('No hosts match "{host}".', { host: savedBackendSshHost.trim() })}
                  </AutocompleteEmpty>
                )}
              </AutocompletePopup>
            ) : null}
          </Autocomplete>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-foreground">
              {gt("Username")}
            </span>
            <Input
              value={
                configuredSshAlias ? (sshConfigDestination?.user ?? "") : savedBackendSshUsername
              }
              readOnly={configuredSshAlias}
              aria-describedby={configuredSshAlias ? "saved-backend-ssh-config-hint" : undefined}
              onChange={(event) => {
                invalidateSshPreflight();
                setSavedBackendSshUsername(event.target.value);
              }}
              onKeyDown={handleSavedBackendSshFieldKeyDown}
              placeholder="root"
              disabled={isAddingSavedBackend}
              spellCheck={false}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-foreground">{gt("Port")}</span>
            <Input
              value={
                configuredSshAlias
                  ? sshConfigDestination
                    ? String(sshConfigDestination.port)
                    : ""
                  : savedBackendSshPort
              }
              readOnly={configuredSshAlias}
              aria-describedby={configuredSshAlias ? "saved-backend-ssh-config-hint" : undefined}
              onChange={(event) => {
                invalidateSshPreflight();
                setSavedBackendSshPort(event.target.value);
              }}
              onKeyDown={handleSavedBackendSshFieldKeyDown}
              placeholder="22"
              inputMode="numeric"
              disabled={isAddingSavedBackend}
              spellCheck={false}
            />
          </label>
        </div>
        {configuredSshAlias ? (
          <DialogDescription id="saved-backend-ssh-config-hint">
            {gt("From ~/.ssh/config")}
          </DialogDescription>
        ) : null}
        {!ownsSshConfig ? (
          <p className="text-sm text-muted-foreground">
            {gt(gt("Add new SSH hosts from the machine that runs this environment."))}
          </p>
        ) : null}
        {isCheckingSsh || sshPreflight ? (
          <SshPreflightChecklist
            report={sshPreflight?.report ?? null}
            checking={isCheckingSsh}
            disabled={
              isAddingSavedBackend || sshProbe !== null || !canPreflightSsh || !ownsSshConfig
            }
            onCheckAgain={() => void checkSavedBackendSshFields()}
            onForget={
              unsavedManagedAlias !== null && canWriteSsh
                ? () => void forgetUnsavedSshHost(unsavedManagedAlias)
                : undefined
            }
          />
        ) : null}
        {sshProbe ? (
          <div className="space-y-3">
            <h4 className="text-sm font-medium">{gt("Trust this SSH host?")}</h4>
            <HandoffReview
              human={sshProbe.human}
              busy={isAddingSavedBackend}
              allowed={canWriteSsh && ownsSshConfig}
              approveLabel="Approve"
              onApprove={() => void answerSshTrust(true)}
              onDecline={() => void answerSshTrust(false)}
            />
          </div>
        ) : null}
        {savedBackendError || discoveredSshHostsError ? (
          <Alert variant="error">
            <AlertDescription>{savedBackendError ?? discoveredSshHostsError}</AlertDescription>
          </Alert>
        ) : null}
        <Button
          variant="outline"
          className="w-full"
          disabled={sshAction.disabled}
          onClick={() => void handleAddSavedBackend()}
        >
          <PlusIcon className="size-3.5" />
          {sshAction.label}
        </Button>
      </div>
    </div>
  );

  return (
    <>
      <SettingsSection
        {...(searchable ? { id: searchableSetting("remote-environments").id } : {})}
        title={title ?? gt("Environments")}
        className="[&>[data-slot=settings-group]:empty]:hidden"
        headerAction={
          <div className="flex items-center gap-1">
            {headerAction}
            {savedServerUpdateTargets.length > 0 ? (
              <ServerUpdatesAction targets={savedServerUpdateTargets} variant="ghost-muted" />
            ) : null}
            <Dialog
              open={addBackendDialogOpen}
              onOpenChange={(open) => {
                if (!open && isAddingSavedBackend) return;
                if (!open) {
                  if (sshProbe !== null) void answerSshTrust(false);
                  invalidateSshPreflight();
                  addForm.reset();
                  highlightedSshHostRef.current = undefined;
                }
                setAddBackendDialogOpen(open);
                if (open) {
                  setRouteTarget(null);
                } else {
                  setSavedBackendError(null);
                }
              }}
            >
              <Tooltip>
                <TooltipTrigger
                  render={
                    <DialogTrigger
                      render={
                        <Button size="xs" variant="ghost-muted" aria-label={gt("Add device")}>
                          <PlusIcon className="size-3" />
                          <span>{gt("Add device")}</span>
                        </Button>
                      }
                    />
                  }
                />
                <TooltipPopup side="top">{gt("Add device")}</TooltipPopup>
              </Tooltip>
              <DialogPopup className="max-h-[80dvh] sm:max-w-3xl">
                <DialogHeader>
                  <DialogTitle>
                    {routeTarget
                      ? gt("Add a route to {environment}", { environment: routeTarget.label })
                      : gt("Add device")}
                  </DialogTitle>
                  <DialogDescription>
                    {routeTarget
                      ? gt(
                          "Pair this machine again over another address, such as its Tailscale name. It joins the existing routes instead of adding a second machine.",
                        )
                      : desktopBridge
                        ? gt("Connect another device using SSH or an ntpo server on your tailnet.")
                        : gt("Connect to an ntpo server on your tailnet.")}
                  </DialogDescription>
                </DialogHeader>
                <DialogPanel>
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      {desktopBridge
                        ? renderConnectionModeCard({
                            mode: "ssh",
                            title: "SSH",
                            description: "Connect using this device’s SSH settings.",
                            icon: <TerminalIcon aria-hidden className="size-4" />,
                          })
                        : null}
                      {renderConnectionModeCard({
                        mode: "remote",
                        title: "Tailscale (ntpo server)",
                        description: "Pair with an ntpo server on your tailnet.",
                        icon: <ChevronsLeftRightEllipsisIcon aria-hidden className="size-4" />,
                      })}
                    </div>
                    <AnimatedHeight>
                      {savedBackendMode === "ssh" ? renderSshFields() : renderRemoteModeBody()}
                    </AnimatedHeight>
                  </div>
                </DialogPanel>
              </DialogPopup>
            </Dialog>
          </div>
        }
      >
        {listedEnvironments.map((environment) => (
          <SavedBackendListRow
            key={environment.environmentId}
            environment={environment}
            removingEnvironmentId={removingSavedEnvironmentId}
            onSetEnabled={handleSetSavedBackendEnabled}
            onRemove={handleRemoveSavedBackend}
            onForget={
              ownsSshConfig && canWriteSsh
                ? (target) => {
                    setPendingForget(target);
                    setRemoveForgottenConnection(false);
                    setForgetError(null);
                  }
                : undefined
            }
            onReviewTrust={(target) => {
              const sshTarget = savedDesktopSshTarget(target);
              if (!sshTarget) return;
              invalidateSshPreflight();
              setRouteTarget(null);
              setSavedBackendMode("ssh");
              setSavedBackendSshHost(sshTarget.hostname);
              setSavedBackendSshUsername(sshTarget.username ?? "");
              setSavedBackendSshPort(sshTarget.port === null ? "" : String(sshTarget.port));
              setAddBackendDialogOpen(true);
            }}
            onAddRoute={(target) => {
              const refused = disposableRouteRefusal(hubNodes ?? [], target.environmentId);
              if (refused !== undefined) {
                toastManager.add(
                  stackedThreadToast({
                    type: "error",
                    title: gt("Could not add a route"),
                    description: refused,
                  }),
                );
                return;
              }
              setRouteTarget(target);
              setSavedBackendError(null);
              setAddBackendDialogOpen(true);
            }}
          />
        ))}
        {pendingSshAdds.map((add) => (
          <PendingSshAddRow
            key={add.key}
            add={add}
            originLabel={primaryEnvironment?.label ?? "this machine"}
            onReviewTrust={
              add.routeEnvironmentId === null ||
              savedEnvironments.some(
                (environment) => environment.environmentId === add.routeEnvironmentId,
              )
                ? () => reviewPendingSshTrust(add)
                : undefined
            }
          />
        ))}
        {ownsSshConfig &&
          desktopBridge?.readTmux &&
          configuredSshAliases(unsavedDiscoveredSshHosts, listedEnvironments, pendingSshAdds)
            .filter((alias) => registeredAliases.includes(alias))
            .map((alias) => (
              <ConfiguredSshHost
                key={alias}
                alias={alias}
                ko={sshKo}
                onAddSsh={openSsh}
                inConnectionList
              />
            ))}
        {ownsSshConfig && desktopBridge?.readTmux && <AutoConnectSshSetting />}
        {hasCloudPublicConfig() && (
          <CloudEnvironmentConnectRows
            primaryEnvironmentId={primaryEnvironmentId}
            savedEnvironments={savedEnvironments}
          />
        )}
      </SettingsSection>
      {hasCloudPublicConfig() ? (
        <RemoveNtpoConnectEnvironmentDialog
          environmentLabel={pendingNtpoConnectRemoval?.label ?? null}
          onCancel={() => setPendingNtpoConnectRemoval(null)}
          onConfirm={() => {
            if (!pendingNtpoConnectRemoval) return;
            setPendingNtpoConnectRemoval(null);
            void removeSavedBackend(pendingNtpoConnectRemoval);
          }}
        />
      ) : null}
      <AlertDialog
        open={pendingForget !== null}
        onOpenChange={(open) => {
          if (!open && !forgetBusy) setPendingForget(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {forgetAlias ? gt("Forget {host}?", { host: forgetAlias }) : gt("Forget host?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {gt(
                "ntpo removes its SSH entry and stops its server there when no work is running. Projects and files on the host stay.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={removeForgottenConnection}
              disabled={forgetBusy}
              onCheckedChange={(checked) => setRemoveForgottenConnection(checked === true)}
            />
            {gt("Also remove this connection from Connections")}
          </label>
          {forgetError ? (
            <p role="alert" className="text-sm text-destructive">
              {forgetError}
            </p>
          ) : null}
          <AlertDialogFooter>
            <Button variant="outline" disabled={forgetBusy} onClick={() => setPendingForget(null)}>
              {gt("Cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={forgetBusy || !canWriteSsh || !ownsSshConfig}
              onClick={() => void confirmForgetSshHost()}
            >
              {forgetBusy ? gt("Forgetting…") : gt("Forget host")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
