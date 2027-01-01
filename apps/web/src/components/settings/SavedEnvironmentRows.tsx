import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";
import { AuthRelayWriteScope, connectReachabilityHelpUrl } from "@ntpo/contracts";

import { SettingsRow } from "./settingsLayout";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";

import { Button } from "../ui/button";
import { useNtpoConnectAuthPrompt } from "../clerk/useNtpoConnectAuthPrompt";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { isElectron } from "~/env";
import { useCloudLinkController } from "~/cloud/useCloudLinkController";

import { readEnvironmentScope } from "~/state/session";
import { usePrimaryEnvironmentId } from "~/state/environments";

function CloudLinkSwitch({
  checked,
  disabled,
  disabledReason,
  onCheckedChange,
  ariaLabel,
}: {
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly disabledReason: string | null;
  readonly onCheckedChange?: (enabled: boolean) => void;
  readonly ariaLabel?: string;
}) {
  const gt = useGT();
  const control = (
    <Switch
      aria-label={ariaLabel ?? gt("Enable ntpo Connect")}
      checked={checked}
      disabled={disabled}
      {...(onCheckedChange ? { onCheckedChange } : {})}
    />
  );
  return disabledReason ? (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex">{control}</span>} />
      <TooltipPopup side="top">{disabledReason}</TooltipPopup>
    </Tooltip>
  ) : (
    control
  );
}

function ConfiguredCloudLinkRow({ canManageRelay }: { readonly canManageRelay: boolean }) {
  const gt = useGT();
  const setting = useTranslatedSearchableSetting();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const {
    isSignedIn,
    linkState: primaryCloudLinkState,
    linkRevoked,
    managedTunnelActive,
    managedTunnelOutOfSync,
    publishAgentActivity,
    holdWebhooksWhileOffline,
    operationError,
    reconcileCloudState,
  } = useCloudLinkController();
  const { openAuthPrompt } = useNtpoConnectAuthPrompt();
  const [isUpdating, setIsUpdating] = useState(false);
  const [isUpdatingPreference, setIsUpdatingPreference] = useState(false);

  const disabledReason = canManageRelay
    ? null
    : gt("Your session does not have permission to manage ntpo Connect access.");
  const isBusy = isUpdating || isUpdatingPreference;
  const switchDisabled =
    !canManageRelay ||
    !isSignedIn ||
    primaryCloudLinkState.data === null ||
    primaryCloudLinkState.isPending ||
    isBusy;

  const signedOut = isSignedIn === false;
  const signInButton = (
    <Button size="sm" variant="outline" onClick={openAuthPrompt}>
      {gt("Sign in")}
    </Button>
  );
  const refreshLinkState = useEffectEvent(primaryCloudLinkState.refresh);

  useEffect(() => {
    const interval = window.setInterval(() => refreshLinkState(), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  const reachability = managedTunnelActive ? primaryCloudLinkState.data?.reachability : undefined;
  const reachabilityStatus =
    reachability?.status === "reachable" ? (
      [
        gt("Tunnel connected"),
        reachability.readyConnections === null
          ? null
          : gt("{count, plural, one {# connection} other {# connections}}", {
              count: reachability.readyConnections,
            }),
        reachability.protocol?.toUpperCase(),
      ]
        .filter(Boolean)
        .join(" · ")
    ) : reachability?.status === "unreachable" ? (
      <span className="block text-destructive">
        {[reachability.reason, reachability.hint, gt("Fix: {fix}", { fix: reachability.fix })]
          .filter(Boolean)
          .join(" ")}{" "}
        <a
          href={connectReachabilityHelpUrl(reachability.cause)}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          {gt("More info")}
        </a>
      </span>
    ) : null;

  const updateManagedTunnel = async (enabled: boolean) => {
    if (
      primaryEnvironmentId === null ||
      !readEnvironmentScope(primaryEnvironmentId, AuthRelayWriteScope)
    )
      return;
    setIsUpdating(true);
    const ok = await reconcileCloudState({ managedTunnel: enabled, publish: publishAgentActivity });
    if (ok) {
      toastManager.add({
        type: "success",
        title: enabled
          ? gt("ntpo Connect linked")
          : publishAgentActivity
            ? gt("ntpo Connect tunnel disabled")
            : gt("ntpo Connect unlinked"),
        description: enabled
          ? gt("This environment is available through ntpo Connect.")
          : publishAgentActivity
            ? gt("The managed tunnel was removed. Agent activity publishing stays on.")
            : gt("This environment is no longer available through ntpo Connect."),
      });
    }
    setIsUpdating(false);
  };

  const updatePublishAgentActivity = async (enabled: boolean) => {
    if (
      primaryEnvironmentId === null ||
      !readEnvironmentScope(primaryEnvironmentId, AuthRelayWriteScope)
    )
      return;
    setIsUpdatingPreference(true);
    const ok = await reconcileCloudState({ managedTunnel: managedTunnelActive, publish: enabled });
    if (ok) {
      toastManager.add({
        type: "success",
        title: enabled ? gt("Agent activity enabled") : gt("Agent activity disabled"),
        description: enabled
          ? gt("This environment publishes agent activity to your mobile clients.")
          : gt("This environment will stop publishing agent activity."),
      });
    }
    setIsUpdatingPreference(false);
  };

  const updateHoldWebhooks = async (enabled: boolean) => {
    setIsUpdatingPreference(true);
    const ok = await reconcileCloudState({
      managedTunnel: managedTunnelActive,
      publish: publishAgentActivity,
      holdWebhooksWhileOffline: enabled,
    });
    if (ok) {
      toastManager.add({
        type: "success",
        title: enabled ? gt("Webhooks held while offline") : gt("Webhooks no longer held"),
        description: enabled
          ? gt(
              "ntpo Connect keeps webhook requests for up to 24 hours while this environment is offline.",
            )
          : gt(
              "Requests to an offline environment now fail. Anything already held is still delivered.",
            ),
      });
    }
    setIsUpdatingPreference(false);
  };

  return (
    <>
      {isElectron ? (
        <SettingsRow
          title={setting("ntpo-connect").title}
          description={
            signedOut
              ? gt(
                  "Sign in to make this environment available to your other devices through ntpo Connect.",
                )
              : linkRevoked
                ? gt("This environment was removed from ntpo Connect. Turn it on to link it again.")
                : managedTunnelActive
                  ? reachability?.status === "unreachable"
                    ? gt("ntpo Connect is on, but other devices cannot reach this environment.")
                    : reachability?.status === "reachable"
                      ? gt(
                          "This environment is available to your other devices through ntpo Connect.",
                        )
                      : gt("ntpo Connect is on. Reachability has not been checked yet.")
                  : managedTunnelOutOfSync
                    ? gt(
                        "ntpo Connect is out of sync. This environment is linked only to publish agent activity, so other devices cannot connect. Turn ntpo Connect on to repair it.",
                      )
                    : gt(
                        "Make this environment available to your other devices through ntpo Connect.",
                      )
          }
          status={operationError ?? primaryCloudLinkState.error ?? reachabilityStatus}
          control={
            signedOut ? (
              signInButton
            ) : (
              <CloudLinkSwitch
                checked={managedTunnelActive}
                disabled={switchDisabled}
                disabledReason={disabledReason}
                onCheckedChange={(enabled) => void updateManagedTunnel(enabled)}
              />
            )
          }
        />
      ) : linkRevoked ? (
        <SettingsRow
          title={setting("ntpo-connect").title}
          description={gt(
            "This environment was removed from ntpo Connect. Run the ntpo connect command on the host to link it again.",
          )}
        />
      ) : null}
      {signedOut && isElectron ? null : (
        <SettingsRow
          title={setting("publish-agent-activity").title}
          description={
            signedOut
              ? gt("Sign in to send activity to mobile notifications and Live Activities.")
              : gt(
                  "Send activity to mobile notifications and Live Activities without ntpo Connect.",
                )
          }
          control={
            signedOut ? (
              signInButton
            ) : (
              <CloudLinkSwitch
                ariaLabel={gt("Publish agent activity to mobile clients")}
                checked={publishAgentActivity}
                disabled={switchDisabled}
                disabledReason={disabledReason}
                onCheckedChange={(enabled) => void updatePublishAgentActivity(enabled)}
              />
            )
          }
        />
      )}
      {managedTunnelActive && !signedOut ? (
        <SettingsRow
          title={setting("hold-webhooks-while-offline").title}
          description={gt(
            "Keep webhook requests for up to 24 hours while this environment is offline, then deliver them. Off: ntpo Connect only forwards requests and stores nothing.",
          )}
          control={
            <CloudLinkSwitch
              ariaLabel={gt("Hold webhook requests while this environment is offline")}
              checked={holdWebhooksWhileOffline}
              disabled={switchDisabled}
              disabledReason={disabledReason}
              onCheckedChange={(enabled) => void updateHoldWebhooks(enabled)}
            />
          }
        />
      ) : null}
    </>
  );
}

export function CloudLinkRow({
  canReadRelay,
  canManageRelay,
}: {
  readonly canReadRelay: boolean;
  readonly canManageRelay: boolean;
}) {
  const gt = useGT();
  if (!hasCloudPublicConfig()) return null;
  if (!canReadRelay) {
    return (
      <SettingsRow
        title="ntpo Connect"
        description={gt(
          "To edit these settings, pair this connection with both View relay and Manage relay permissions.",
        )}
      />
    );
  }
  return <ConfiguredCloudLinkRow canManageRelay={canManageRelay} />;
}
