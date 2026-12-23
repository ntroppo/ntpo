import { gtFallback, useGT } from "gt-react";
import type { DesktopUpdateState } from "@ntpo/contracts";
import { TriangleAlertIcon } from "~/components/solar";
import { type ComponentProps, useId, useRef, useState } from "react";

import { createPortal, flushSync } from "react-dom";
import { settlePromise, squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import { isElectron } from "../../env";
import { cn } from "../../lib/utils";
import { useDesktopUpdateState } from "../../state/desktopUpdate";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  type DesktopUpdateTranslate,
  getArm64IntelBuildWarningDescription,
  getDesktopUpdateButtonTooltip,
  getDesktopUpdateDownloadedVersion,
  isDesktopUpdateButtonDisabled,
  resolveDesktopUpdateButtonAction,
  shouldShowArm64IntelBuildWarning,
  translateDesktopUpdateMessage,
} from "../desktopUpdate.logic";
import { downloadLocalUpdate, installLocalUpdate, useLocalUpdate } from "../desktopUpdate.toast";
import { useCheckProviderUpdates } from "../ProviderUpdatesAction";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Popover, PopoverCreateHandle, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SidebarMenuItem } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  DesktopUpdateStatusIcon,
  type DesktopUpdateStatusIconState,
} from "./DesktopUpdateStatusIcon";
import { DesktopUpdateNotice } from "./DesktopUpdateNotice";
import { SidebarUpdateReleaseNotes } from "./SidebarUpdateReleaseNotes";
import { SidebarUpdateCapsule } from "./SidebarUpdateCapsule";
import { type UpdateDialogSelection, UpdateEverythingDialog } from "./UpdateEverythingDialog";
import {
  describeUpdateTabs,
  type UpdateEverythingRun,
  type UpdateRunLocalState,
} from "./updateEverything.logic";
import {
  clearSavedUpdateEverythingResult,
  saveUpdateEverythingResult,
  useUpdateEverythingRun,
} from "./updateEverythingRun";
import { useUpdateEverything } from "./useUpdateEverything";
import { formatPreStageProgress, useUpdatePreStaging } from "./updatePreStaging";

type SidebarUpdatePopoverChangeDetails = Parameters<
  NonNullable<ComponentProps<typeof Popover>["onOpenChange"]>
>[1];
type SidebarUpdatePopoverHandle = ReturnType<typeof PopoverCreateHandle>;

function shouldUseSidebarUpdateReleaseNotesPopover(
  showUpdateDetails: boolean,
  state: DesktopUpdateState | null,
): boolean {
  return showUpdateDetails && (state?.releaseNotes.length ?? 0) > 0;
}

function handleSidebarUpdateReleaseNotesPopoverOpenChange(
  _open: boolean,
  details: Pick<SidebarUpdatePopoverChangeDetails, "reason" | "cancel">,
): void {
  if (details.reason === "trigger-press") details.cancel();
}

function openSidebarUpdateReleaseNotesPopoverOnForwardTab(
  event: { readonly key: string; readonly shiftKey: boolean },
  handle: Pick<SidebarUpdatePopoverHandle, "open">,
  triggerId: string,
): void {
  if (event.key !== "Tab" || event.shiftKey) return;

  flushSync(() => handle.open(triggerId));
}

export function resolveSidebarUpdateHeading(
  {
    local,
    remote,
    run,
  }: {
    readonly local: boolean;

    readonly remote: { readonly providers: boolean; readonly servers: boolean } | null;
    readonly run: Pick<UpdateEverythingRun, "localVersion" | "machines"> | null;
  },
  gt: DesktopUpdateTranslate = gtFallback,
): string {
  if (run !== null) {
    if (run.localVersion !== null) return gt("Updating everything");
    const providers = run.machines.some((machine) => machine.updatesProviders);
    const servers = run.machines.some(
      (machine) => machine.server !== null || machine.sshRuntime !== null,
    );
    if (providers && !servers) return gt("Updating providers");
    if (servers && !providers) return gt("Updating servers");
    return gt("Updating providers and servers");
  }
  if (remote !== null) {
    if (local) return gt("Update everything");
    if (remote.providers && !remote.servers) return gt("Provider updates");
    if (remote.servers && !remote.providers) return gt("Server updates");
    return gt("Provider and server updates");
  }
  return gt("ntpo app update");
}

export type SidebarUpdatePlacement = "footer" | "rail";

export function SidebarUpdateArchitectureWarning() {
  return isElectron ? <SidebarUpdateArchitectureWarningContent /> : null;
}

function SidebarUpdateArchitectureWarningContent() {
  const gt = useGT();
  const state = useDesktopUpdateState();
  const visible = shouldShowArm64IntelBuildWarning(state);
  const description = state && visible ? getArm64IntelBuildWarningDescription(state, gt) : null;

  if (!visible || !description) return null;

  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>{gt("Intel build on Apple Silicon")}</AlertTitle>
      <AlertDescription>{description}</AlertDescription>
    </Alert>
  );
}

export function SidebarUpdatePill({
  placement = "footer",
}: {
  placement?: SidebarUpdatePlacement;
}) {
  return <SidebarUpdateControl placement={placement} />;
}

function SidebarUpdateControl({ placement }: { placement: SidebarUpdatePlacement }) {
  const gt = useGT();
  const inRail = placement === "rail";
  const state = useDesktopUpdateState();
  const localUpdate = useLocalUpdate();
  const [isActionPending, setIsActionPending] = useState(false);
  const [checkingProviders, setCheckingProviders] = useState(false);
  const [providerCheckFailures, setProviderCheckFailures] = useState<ReadonlyArray<string>>([]);
  const [isConfirmingEverything, setIsConfirmingEverything] = useState(false);
  const [releaseNotesPopoverHandle] = useState(() => PopoverCreateHandle());
  const suppressReleaseNotesFocusOpen = useRef(false);
  const releaseNotesPopupRef = useRef<HTMLDivElement>(null);
  const releaseNotesTriggerId = useId();
  const action =
    isElectron && state?.enabled && getDesktopUpdateDownloadedVersion(state)
      ? resolveDesktopUpdateButtonAction(state)
      : "none";
  const isDownloading = isElectron && state?.status === "downloading";
  const hasLocalAction = inRail && action !== "none";
  const localUpdateVersion =
    state && action !== "none" ? getDesktopUpdateDownloadedVersion(state) : null;
  const downloadedVersion =
    isElectron && state?.status === "downloaded" ? state.downloadedVersion : null;
  const preStageProgress = useUpdatePreStaging(downloadedVersion);
  const preStageLabel = formatPreStageProgress(preStageProgress, gt);
  const everything = useUpdateEverything(localUpdateVersion);
  const checkProviderUpdates = useCheckProviderUpdates();
  // An app offer stays a direct download even if a server or provider update arrives too.
  const runsEverything = everything.hasUpdates && !isDownloading && !hasLocalAction;
  const run = useUpdateEverythingRun();
  const isRunningEverything = run !== null;
  const showUpdateDetails =
    action !== "none" || runsEverything || isRunningEverything || isDownloading;
  const iconStatus: DesktopUpdateStatusIconState = isDownloading
    ? "downloading"
    : run
      ? run.localVersion !== null && action === "install"
        ? "downloaded"
        : "everything"
      : runsEverything
        ? "everything"
        : action === "install"
          ? "downloaded"
          : "available";
  const heading = resolveSidebarUpdateHeading(
    {
      local: action !== "none" || isDownloading,
      remote: runsEverything ? everything.remote : null,
      run,
    },
    gt,
  );
  const detail = runsEverything
    ? describeUpdateTabs(everything.counts)
    : showUpdateDetails
      ? state
        ? getDesktopUpdateButtonTooltip(state, gt)
        : gt("Update available")
      : null;
  const installationDetail =
    (state?.installationNotice
      ? translateDesktopUpdateMessage(state.installationNotice, gt)
      : null) ??
    (state && !state.enabled && state.message
      ? translateDesktopUpdateMessage(state.message, gt)
      : null);

  const downloadError =
    state?.enabled && state.errorContext === "download" && state.message
      ? translateDesktopUpdateMessage(state.message, gt)
      : null;
  const tooltip = [
    heading,
    detail,
    action === "download" && !runsEverything
      ? gt("The app will restart when the download finishes.")
      : null,
    preStageLabel,
    installationDetail && !detail?.includes(installationDetail) ? installationDetail : null,
    downloadError,
  ]
    .filter(Boolean)
    .join("\n");
  const ariaLabel = detail === null ? heading : `${heading}: ${detail.split("\n")[0]}`;
  const disabled = !runsEverything && isDesktopUpdateButtonDisabled(state);
  const isInteractionDisabled =
    disabled || isActionPending || localUpdate.pending || isRunningEverything;
  const showReleaseNotesPopover =
    !isRunningEverything && shouldUseSidebarUpdateReleaseNotesPopover(showUpdateDetails, state);

  const noticeVersion = state?.downloadedVersion ?? state?.availableVersion;
  const noticeKey = noticeVersion && state ? JSON.stringify([state.channel, noticeVersion]) : null;
  const isUpdateFailure = state?.errorContext === "download" || state?.errorContext === "install";
  const [failureDismissed, setFailureDismissed] = useState(
    () => window.sessionStorage.getItem("desktop-update-failure-dismissed") === noticeKey,
  );
  const [previousFailure, setPreviousFailure] = useState(isUpdateFailure);
  if (previousFailure !== isUpdateFailure) {
    setPreviousFailure(isUpdateFailure);
    if (isUpdateFailure) setFailureDismissed(false);
  }
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);
  const [releaseNotesTriggerFocusVisible, setReleaseNotesTriggerFocusVisible] = useState(false);

  const [releaseNotesShownBefore, setReleaseNotesShownBefore] = useState(showReleaseNotesPopover);
  if (releaseNotesShownBefore !== showReleaseNotesPopover) {
    setReleaseNotesShownBefore(showReleaseNotesPopover);
    setReleaseNotesOpen(showReleaseNotesPopover && releaseNotesTriggerFocusVisible);
  }

  const openUpdateDialog = () => {
    setIsConfirmingEverything(true);
    setCheckingProviders(true);
    setProviderCheckFailures([]);
    void checkProviderUpdates({ quiet: true })
      .then(setProviderCheckFailures)
      .finally(() => setCheckingProviders(false));
  };

  const handleAction = async (localOnly = false) => {
    const bridge = window.desktopBridge;
    if (isInteractionDisabled) return;
    if (runsEverything && !localOnly) return openUpdateDialog();
    if (!bridge || !state || action === "none") return;
    await localUpdate.run(bridge, state);
  };

  const runEverything = async ({ rows }: UpdateDialogSelection) => {
    const bridge = window.desktopBridge;
    setIsConfirmingEverything(false);
    setIsActionPending(true);
    const result = await settlePromise(() =>
      everything.runUpdates(rows, {
        ...(bridge && action === "download"
          ? {
              downloadLocal: (reportError) => downloadLocalUpdate(bridge, gt, reportError),
            }
          : {}),
        ...(bridge && action !== "none"
          ? { installLocal: (reportError) => installLocalUpdate(bridge, gt, reportError) }
          : {}),
      }),
    );
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not update everything"),
          description: error instanceof Error ? error.message : gt("An unexpected error occurred."),
        }),
      );
    }
    setIsActionPending(false);
  };

  // The desktop polls in the background. Manual checks remain in Settings.
  if (!showUpdateDetails && !isConfirmingEverything) return null;

  const renderStatusIcon = (size: "sm" | "md") => (
    <DesktopUpdateStatusIcon
      key={iconStatus}
      downloadPercent={state?.downloadPercent ?? null}
      size={size}
      status={iconStatus}
    />
  );
  const statusIcon = renderStatusIcon("sm");
  const controlIcon = inRail ? renderStatusIcon("md") : statusIcon;

  const restartLabel =
    !inRail && iconStatus === "downloaded"
      ? localUpdate.pending
        ? gt("Restarting…")
        : gt("Restart to update")
      : null;
  const confirmDialog = (
    <UpdateEverythingDialog
      open={isConfirmingEverything}
      onOpenChange={setIsConfirmingEverything}
      everything={everything}
      onConfirm={(selection) => void runEverything(selection)}
      checking={checkingProviders}
      checkFailures={providerCheckFailures}
      preStageProgress={preStageProgress}
    />
  );

  if (run !== null) {
    const local: UpdateRunLocalState =
      run.localVersion === null
        ? null
        : state?.status === "downloading"
          ? { status: "downloading", percent: state.downloadPercent }
          : { status: "waiting" };
    const runningControl = (
      <>
        <SidebarUpdateCapsule
          run={run}
          local={local}
          icon={statusIcon}
          {...(run.localVersion === null && action === "install" && window.desktopBridge
            ? {
                onRestart: async () => {
                  saveUpdateEverythingResult({
                    localVersion: localUpdateVersion,
                    updatedServers: 0,
                    updatedProviders: 0,
                    failures: [],
                    restarting: [],
                  });
                  if (!(await installLocalUpdate(window.desktopBridge!, gt))) {
                    clearSavedUpdateEverythingResult();
                  }
                },
              }
            : {})}
        />
        {confirmDialog}
      </>
    );
    return inRail ? (
      <Popover>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={heading}
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-sidebar-control-surface text-sidebar-foreground outline-hidden ring-ring hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset"
            />
          }
        >
          {controlIcon}
        </PopoverTrigger>
        <PopoverPopup side="top" align="end" padding="compact" width="sm">
          <div className="flex min-w-0">{runningControl}</div>
        </PopoverPopup>
      </Popover>
    ) : (
      <SidebarMenuItem className="@container/sidebar-update ml-auto flex min-w-8 flex-1">
        {runningControl}
      </SidebarMenuItem>
    );
  }

  if (!showUpdateDetails) return confirmDialog;

  const updateButton = (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-description={
        action === "download" && !runsEverything ? gt("Update and Restart") : undefined
      }
      aria-disabled={isInteractionDisabled || undefined}
      className={cn(
        "inline-flex items-center justify-center outline-hidden ring-ring transition-colors focus-visible:ring-2 focus-visible:ring-inset",

        inRail
          ? "size-8 shrink-0 rounded-lg"
          : restartLabel
            ? "h-8 gap-1.5 rounded-full pr-3 pl-2 text-xs font-medium"
            : "size-8 rounded-full",
        isInteractionDisabled ? "cursor-not-allowed" : "cursor-pointer",
        iconStatus === "available"
          ? "group/update rounded-full"
          : cn(
              "bg-sidebar-control-surface text-sidebar-foreground",
              !isInteractionDisabled && (inRail ? "hover:bg-accent" : "hover:bg-sidebar-row-hover"),
            ),
      )}
      onClick={() => void handleAction()}
      onBlur={() => {
        suppressReleaseNotesFocusOpen.current = false;
        setReleaseNotesTriggerFocusVisible(false);
      }}
      onFocus={(event) => {
        const focusVisible = event.currentTarget.matches(":focus-visible");
        setReleaseNotesTriggerFocusVisible(focusVisible);
        if (!showReleaseNotesPopover || !focusVisible) return;
        if (suppressReleaseNotesFocusOpen.current) {
          suppressReleaseNotesFocusOpen.current = false;
          return;
        }
        flushSync(() => releaseNotesPopoverHandle.open(releaseNotesTriggerId));
      }}
      onKeyDown={(event) => {
        if (!showReleaseNotesPopover) return;
        openSidebarUpdateReleaseNotesPopoverOnForwardTab(
          event,
          releaseNotesPopoverHandle,
          releaseNotesTriggerId,
        );
      }}
    >
      {controlIcon}
      {restartLabel ? <span className="whitespace-nowrap">{restartLabel}</span> : null}
    </button>
  );

  const control = (
    <>
      <Popover
        handle={releaseNotesPopoverHandle}
        open={releaseNotesOpen && showReleaseNotesPopover}
        triggerId={releaseNotesTriggerId}
        onOpenChange={(open, details) => {
          if (open && !showReleaseNotesPopover) {
            details.cancel();
            return;
          }
          handleSidebarUpdateReleaseNotesPopoverOpenChange(open, details);
          if (!details.isCanceled) setReleaseNotesOpen(open);
        }}
      >
        <Tooltip disabled={showReleaseNotesPopover}>
          <TooltipTrigger
            id={releaseNotesTriggerId}
            render={
              <PopoverTrigger
                {...(!showReleaseNotesPopover
                  ? {
                      "aria-controls": undefined,
                      "aria-expanded": undefined,
                      "aria-haspopup": undefined,
                    }
                  : {})}
                closeDelay={150}
                handle={releaseNotesPopoverHandle}
                id={releaseNotesTriggerId}
                openOnHover={showReleaseNotesPopover}
                render={updateButton}
              />
            }
          />
          {!showReleaseNotesPopover ? (
            <TooltipPopup align="center" side="top" variant="glass">
              <span className="whitespace-pre-line">{tooltip}</span>
            </TooltipPopup>
          ) : null}
        </Tooltip>
        {showReleaseNotesPopover && state ? (
          <PopoverPopup
            align={inRail ? "end" : "center"}
            aria-label="Update release notes"
            initialFocus={false}
            onKeyDownCapture={(event) => {
              if (
                event.key === "Escape" &&
                releaseNotesPopupRef.current?.contains(document.activeElement)
              ) {
                suppressReleaseNotesFocusOpen.current = true;
              }
            }}
            ref={releaseNotesPopupRef}
            side="top"
            tooltipStyle
          >
            <SidebarUpdateReleaseNotes
              shell={window.desktopBridge}
              state={state}
              tooltip={tooltip}
            />
          </PopoverPopup>
        ) : null}
      </Popover>
      {isElectron &&
        state?.enabled &&
        noticeVersion &&
        noticeKey &&
        isUpdateFailure &&
        !failureDismissed &&
        !isDownloading &&
        action !== "none" &&
        createPortal(
          <DesktopUpdateNotice
            key={noticeKey}
            state={state}
            target={noticeVersion}
            preStageLabel={preStageLabel}
            install={action === "install"}
            disabled={isInteractionDisabled}
            onAction={() => void handleAction(true)}
            onClose={() => {
              window.sessionStorage.setItem("desktop-update-failure-dismissed", noticeKey);
              setFailureDismissed(true);
            }}
          />,
          document.body,
        )}
      {confirmDialog}
    </>
  );

  return inRail ? (
    <div className="flex shrink-0 items-center gap-1">
      {hasLocalAction && everything.hasUpdates ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={gt("Update everything")}
                disabled={isInteractionDisabled}
                className="grid size-8 cursor-pointer place-items-center rounded-lg text-sidebar-muted-foreground transition-colors outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed"
                onClick={openUpdateDialog}
              >
                <DesktopUpdateStatusIcon size="md" status="everything" />
              </button>
            }
          />
          <TooltipPopup side="top">{gt("Update everything")}</TooltipPopup>
        </Tooltip>
      ) : null}
      {control}
    </div>
  ) : (
    <SidebarMenuItem className="ml-auto shrink-0">{control}</SidebarMenuItem>
  );
}
