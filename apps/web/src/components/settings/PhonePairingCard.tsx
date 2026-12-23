import { useGT } from "gt-react";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { settlePromise } from "@ntpo/client-runtime/state/runtime";
import {
  AuthAccessWriteScope,
  AuthEnvironmentMaintainScope,
  AuthStandardClientScopes,
  type AdvertisedEndpoint,
  type AuthEnvironmentScope,
  type AuthPairingCredentialResult,
  type DesktopServerExposureState,
  type EnvironmentId,
} from "@ntpo/contracts";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import { useEffect, useRef, useState } from "react";
import { createServerPairingCredential } from "~/environments/primary";
import { readEnvironmentScope } from "~/state/session";
import { QrCodeIcon } from "~/components/solar";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { QRCodeSvg } from "../ui/qr-code";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import {
  buildHubPhoneQrPayload,
  isTailscaleHttpsEndpoint,
  missingTailscaleEndpointDescription,
  selectHubPhoneQrTarget,
  type HubPhoneQrTarget,
} from "./ConnectionsSettings.logic";
import { finishConnectFlowResume, peekConnectFlowResume } from "./connectFlowResume";
import {
  type ConnectReachabilityActions,
  ConnectReachabilityNotice,
  connectReachabilityStep,
  tailscaleUnreachableMessage,
} from "./ConnectReachabilityNotice";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useDeadlinePassed } from "../../hooks/useDeadline";

type PhonePairingCardProps = {
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly isDesktop: boolean;
  readonly canWriteAccess: boolean;
  readonly canManageLocalBackend: boolean;
  readonly delegatableScopes: ReadonlyArray<AuthEnvironmentScope>;
  readonly endpoints: ReadonlyArray<AdvertisedEndpoint>;

  readonly exposureState: DesktopServerExposureState | null;
  readonly connectActions: ConnectReachabilityActions & {
    readonly onTurnOffTailscaleHttps: () => void;
  };
  readonly isNetworkAccessPending: boolean;
  readonly networkAccessError: string | null;
  readonly onPairingLinkCreated: (created: AuthPairingCredentialResult) => void;
};

type IssuedPhoneQr = {
  readonly result: AuthPairingCredentialResult;
  readonly target: HubPhoneQrTarget;
};

function HubPhoneQrView({ issued }: { readonly issued: IssuedPhoneQr }) {
  const gt = useGT();
  const expired = useDeadlinePassed(DateTime.toEpochMillis(issued.result.expiresAt));
  if (expired) {
    return <p role="status">{gt("This QR has expired. Close this dialog and show a new QR.")}</p>;
  }
  return (
    <div className="space-y-3">
      <p className="break-all text-xs text-muted-foreground">{issued.target.endpointOrigin}</p>
      {issued.target.kind !== "tailscale-https" ? (
        <p className="text-xs text-muted-foreground">
          {issued.target.kind === "tailnet"
            ? gt("Keep your phone connected to the same tailnet.")
            : gt("Keep your phone on the same local network.")}
        </p>
      ) : null}
      <div className="flex justify-center">
        <QRCodeSvg
          value={buildHubPhoneQrPayload(issued.target, issued.result.credential)}
          size={240}
          level="M"
          marginSize={4}
          title={gt("Scan to pair the ntpo app")}
        />
      </div>
    </div>
  );
}

export function PhonePairingCard({
  primaryEnvironmentId,
  isDesktop,
  canWriteAccess,
  canManageLocalBackend,
  delegatableScopes,
  endpoints,
  exposureState,
  connectActions,
  isNetworkAccessPending,
  networkAccessError,
  onPairingLinkCreated,
}: PhonePairingCardProps) {
  const gt = useGT();
  const setting = useTranslatedSearchableSetting();
  const [dialogOpen, setDialogOpen] = useState(false);

  const [resuming, setResuming] = useState(
    () => isDesktop && peekConnectFlowResume() === "phone-qr",
  );
  const [isCreating, setIsCreating] = useState(false);
  const [issued, setIssued] = useState<IssuedPhoneQr | null>(null);
  const [error, setError] = useState<string | null>(null);

  const creatingRef = useRef(false);
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const target = selectHubPhoneQrTarget(endpoints);
  const tailscaleHttpsEndpoint = endpoints.find(isTailscaleHttpsEndpoint) ?? null;
  const showTailscaleRow = isDesktop && canManageLocalBackend;
  const exposure = showTailscaleRow ? exposureState : null;
  const open = dialogOpen || resuming;
  const scopes = AuthStandardClientScopes.filter((scope) => delegatableScopes.includes(scope));
  const allowed =
    isDesktop &&
    canManageLocalBackend &&
    primaryEnvironmentId !== null &&
    canWriteAccess &&
    scopes.length > 0;
  const unavailable = isNetworkAccessPending || networkAccessError !== null;
  const issuedTargetIsCurrent =
    issued !== null &&
    target !== null &&
    issued.target.endpointOrigin === target.endpointOrigin &&
    issued.target.kind === target.kind;

  async function issueCredential(selected: HubPhoneQrTarget) {
    if (
      !allowed ||
      unavailable ||
      creatingRef.current ||
      primaryEnvironmentId === null ||
      !readEnvironmentScope(primaryEnvironmentId, AuthAccessWriteScope) ||
      !readEnvironmentScope(primaryEnvironmentId, AuthEnvironmentMaintainScope) ||
      !scopes.every((scope) => readEnvironmentScope(primaryEnvironmentId, scope))
    )
      return;
    creatingRef.current = true;
    setIsCreating(true);
    setError(null);
    const settled = await settlePromise(() =>
      createServerPairingCredential({
        label: "Phone",
        scopes,
      }),
    );
    creatingRef.current = false;
    if (!mountedRef.current) return;
    setIsCreating(false);
    if (settled._tag === "Failure") {
      const cause = Cause.squash(settled.cause);
      setError(cause instanceof Error ? cause.message : "");
      return;
    }
    onPairingLinkCreated(settled.value);
    finishConnectFlowResume("phone-qr");
    setIssued({ result: settled.value, target: selected });
  }

  function changeOpen(next: boolean) {
    if (creatingRef.current) return;
    setDialogOpen(next);
    if (!next && resuming) {
      setResuming(false);
      finishConnectFlowResume("phone-qr");
    }
    setIssued(null);
    setError(null);

    if (next && target?.kind === "tailscale-https") void issueCredential(target);
  }

  const serveOn = exposure?.tailscaleServeEnabled ?? false;
  const tailscaleRow = showTailscaleRow ? (
    <SettingsRow
      title={setting("tailscale-https").title}
      description={
        tailscaleHttpsEndpoint?.status === "available"
          ? tailscaleHttpsEndpoint.httpBaseUrl
          : serveOn
            ? tailscaleUnreachableMessage(tailscaleHttpsEndpoint, gt)
            : tailscaleHttpsEndpoint
              ? gt("Use Tailscale Serve to expose this backend through a MagicDNS HTTPS URL.")
              : missingTailscaleEndpointDescription(exposureState, gt)
      }
      control={
        tailscaleHttpsEndpoint || serveOn ? (
          <Switch
            checked={serveOn || tailscaleHttpsEndpoint?.status === "available"}
            disabled={isNetworkAccessPending}
            onCheckedChange={(checked) => {
              if (!checked) connectActions.onTurnOffTailscaleHttps();
              else if (tailscaleHttpsEndpoint)
                connectActions.onTurnOnTailscaleHttps(tailscaleHttpsEndpoint);
            }}
            aria-label={setting("tailscale-https").title}
          />
        ) : connectReachabilityStep(exposure, null) === "network-access" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={isNetworkAccessPending}
            onClick={connectActions.onTurnOnNetworkAccess}
          >
            {gt("Turn on Network access")}
          </Button>
        ) : null
      }
    />
  ) : null;

  const phoneDescription = !isDesktop ? (
    <>
      {gt(
        "To use this server as a hub, run {command} on the server. Create a pairing link under Authorized clients.",
        { command: "ntpo serve --tailscale-serve" },
      )}
    </>
  ) : primaryEnvironmentId === null ? (
    gt("Connect an environment to pair your phone.")
  ) : !canManageLocalBackend ? (
    gt(
      "Phone QR needs access to this device’s network settings. Create a link under Authorized clients.",
    )
  ) : !allowed ? (
    gt("This connection cannot create pairing links.")
  ) : (
    gt("Scan a QR with your phone to pair the ntpo app.")
  );

  if (!isNtpoFeatureEnabled("phonePairing"))
    return tailscaleRow ? (
      <SettingsSection {...setting("hub-device")} title={gt("Connect devices")}>
        {tailscaleRow}
      </SettingsSection>
    ) : null;

  return (
    <SettingsSection {...setting("hub-device")}>
      {tailscaleRow}
      <SettingsRow
        title={gt("Phone pairing")}
        description={phoneDescription}
        status={networkAccessError ? <span role="alert">{networkAccessError}</span> : undefined}
        control={
          isDesktop ? (
            <Dialog open={open} onOpenChange={changeOpen}>
              <DialogTrigger
                render={<Button size="sm" variant="outline" disabled={!allowed || unavailable} />}
              >
                <QrCodeIcon aria-hidden />
                {gt("Show phone QR")}
              </DialogTrigger>
              <DialogPopup showCloseButton={!isCreating}>
                <DialogHeader>
                  <DialogTitle>{gt("Pair your phone")}</DialogTitle>
                  <DialogDescription>
                    {gt("Scan with the ntpo app on your phone: Connect hub → Scan QR code.")}
                  </DialogDescription>
                </DialogHeader>
                <DialogPanel>
                  {isNetworkAccessPending ? (
                    <p role="status">
                      <Spinner size="sm" /> {gt("Checking network settings…")}
                    </p>
                  ) : networkAccessError !== null ? (
                    <p role="status">
                      {gt("Could not read network settings. Close this dialog and try again.")}
                    </p>
                  ) : !allowed ? (
                    <p role="status">{gt("This connection cannot create pairing links.")}</p>
                  ) : isCreating ? (
                    <p role="status">
                      <Spinner size="sm" /> {gt("Creating phone QR…")}
                    </p>
                  ) : issued ? (
                    issuedTargetIsCurrent ? (
                      <HubPhoneQrView issued={issued} />
                    ) : (
                      <p role="status">
                        {gt("The network address changed. Close this dialog and show a new QR.")}
                      </p>
                    )
                  ) : (
                    <div className="space-y-3">
                      {target?.kind !== "tailscale-https" ? (
                        connectReachabilityStep(exposure, tailscaleHttpsEndpoint) !== null ? (
                          <ConnectReachabilityNotice
                            flow="phone-qr"
                            state={exposure}
                            tailscaleHttpsEndpoint={tailscaleHttpsEndpoint}
                            onBeforeAction={() => changeOpen(false)}
                            actions={connectActions}
                          />
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            {gt(
                              "Start Tailscale on this computer and your phone for a secure HTTPS address.",
                            )}
                          </p>
                        )
                      ) : null}
                      {target?.kind === "tailnet" || target?.kind === "lan" ? (
                        <>
                          <p className="break-all text-xs text-muted-foreground">
                            {target.endpointOrigin}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {target.kind === "tailnet"
                              ? gt("Your phone must be on the same tailnet.")
                              : gt(
                                  "Your phone must be on the same local network. This address will not work away from it.",
                                )}
                          </p>
                          <Button onClick={() => void issueCredential(target)}>
                            {target.kind === "tailnet"
                              ? gt("Use tailnet address")
                              : gt("Use local network")}
                          </Button>
                        </>
                      ) : target?.kind === "tailscale-https" ? (
                        <Button onClick={() => void issueCredential(target)}>
                          {gt("Create phone QR")}
                        </Button>
                      ) : exposure?.mode === "local-only" ? null : (
                        <p className="text-xs text-muted-foreground">
                          {gt("No reachable address is available yet.")}
                        </p>
                      )}
                    </div>
                  )}
                  {error !== null ? (
                    <p role="alert">
                      {gt("Could not create a phone QR.")} {error}
                    </p>
                  ) : null}
                </DialogPanel>
                <DialogFooter>
                  <Button variant="outline" disabled={isCreating} onClick={() => changeOpen(false)}>
                    {gt("Done")}
                  </Button>
                </DialogFooter>
              </DialogPopup>
            </Dialog>
          ) : undefined
        }
      />
    </SettingsSection>
  );
}
