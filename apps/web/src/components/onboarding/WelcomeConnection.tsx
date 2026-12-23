import { useAuth } from "@clerk/react";
import { type EnvironmentId } from "@ntpo/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import { ArrowRightIcon, CloudIcon, LinkIcon, MonitorIcon } from "~/components/solar";
import { useEffect, useRef, useState } from "react";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { useNtpoConnectAuthPrompt } from "../clerk/useNtpoConnectAuthPrompt";
import { useEnvironments } from "../../state/environments";
import {
  isOnboardingRelayEnvironment,
  isOnboardingEnvironmentAvailable,
  resolveOnboardingSetup,
} from "../../onboarding/targetEnvironment.logic";
import { useAtomCommand } from "../../state/use-atom-command";
import { connectPairing } from "../../connection/onboarding";
import { CloudEnvironmentConnectRows } from "../cloud/CloudEnvironmentConnectList";
import { presentSavedCloudEnvironmentConnection } from "../cloud/cloudEnvironmentConnectionPresentation";
import { Alert, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import { CommandBlock } from "../CommandBlock";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { useGT } from "gt-react";
import { useResearchText } from "../../research/i18n";
import { OnboardingSshSection } from "../../research/onboarding/OnboardingSshSection";
export function ConnectionStep({
  autoSelectedComputers,
  expandPairingInitially,
  selectedIds,
  onToggleEnvironment,
  onContinue,
  onPaired,
}: {
  readonly autoSelectedComputers: Set<EnvironmentId>;
  readonly expandPairingInitially: boolean;
  readonly selectedIds: ReadonlySet<EnvironmentId>;
  readonly onToggleEnvironment: (environmentId: EnvironmentId, checked: boolean) => void;
  readonly onContinue: () => void;
  readonly onPaired: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const text = useResearchText();
  const { environments: savedEnvironments } = useEnvironments();
  const environments = savedEnvironments.filter(isOnboardingEnvironmentAvailable);
  const cloudEnabled = hasCloudPublicConfig();
  const directEnvironments = environments.filter(
    (environment) => !cloudEnabled || !isOnboardingRelayEnvironment(environment),
  );

  const [isPairing, setIsPairing] = useState(false);
  const { ready, skippedIds } = resolveOnboardingSetup(environments, selectedIds);
  const skippedLabels = environments
    .filter((environment) => skippedIds.includes(environment.environmentId))
    .map((environment) => environment.label);
  const continueRef = useRef<HTMLButtonElement>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- focus Continue once a connection becomes available.
  useEffect(() => {
    if (
      ready &&
      (document.activeElement === document.body ||
        document.activeElement?.getAttribute("role") === "dialog")
    ) {
      continueRef.current?.focus();
    }
  }, [ready]);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">
        {gt("Connect your computers")}
      </h1>
      <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
        {gt("Choose one or more computers. We’ll set up agents and projects on each.")}
      </p>
      {directEnvironments.length > 0 ? (
        <fieldset className="mt-5 space-y-2">
          <legend className="sr-only">{gt("Computers to set up")}</legend>
          {directEnvironments.map((environment) => (
            <label
              key={environment.environmentId}
              className="flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-background px-3 py-3"
            >
              <Checkbox
                checked={selectedIds.has(environment.environmentId)}
                onCheckedChange={(checked) =>
                  onToggleEnvironment(environment.environmentId, checked)
                }
              />
              <MonitorIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-sm font-medium break-words">
                    {environment.label}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {!environment.entry.enabled && environment.connection.phase !== "unsupported"
                      ? gt("Off")
                      : gt(
                          presentSavedCloudEnvironmentConnection(environment.connection)
                            .buttonLabel,
                        )}
                  </span>
                </span>
                {environment.displayUrl ? (
                  <span className="mt-0.5 block text-xs break-all text-muted-foreground">
                    {environment.displayUrl}
                  </span>
                ) : null}
                {environment.connection.phase === "unsupported" && environment.connection.error ? (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {environment.connection.error}
                  </span>
                ) : null}
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}
      <div className="mt-4 space-y-2">
        {cloudEnabled ? (
          <ConnectAccountOption
            autoSelectedComputers={autoSelectedComputers}
            disabled={isPairing}
            selectedIds={selectedIds}
            onToggleEnvironment={onToggleEnvironment}
          />
        ) : null}
        <div className="rounded-lg border border-border bg-background">
          <section>
            <h3 className="flex min-h-14 items-center gap-2 px-3 text-sm font-medium">
              {" "}
              <LinkIcon className="size-4 text-muted-foreground" />
              <span className="flex-1 text-left">{gt("Add a computer")}</span>
            </h3>{" "}
            <div className="px-3 pb-3">
              <PairingForm
                isPairing={isPairing}
                setIsPairing={setIsPairing}
                onPaired={(environmentId) => {
                  onPaired(environmentId);
                  requestAnimationFrame(() => continueRef.current?.focus());
                }}
              />
            </div>
          </section>
        </div>
      </div>
      <OnboardingSshSection />
      {skippedLabels.length > 0 ? (
        <p className="mt-4 text-xs text-muted-foreground">
          Not connected, so setup skips {skippedLabels.join(", ")}. You can set{" "}
          {skippedLabels.length === 1 ? "it" : "them"} up later from Settings.
        </p>
      ) : null}
      <div className="mt-6 flex flex-col-reverse gap-4 sm:flex-row sm:items-center sm:justify-end sm:gap-6">
        <Button
          className="shrink-0 self-end"
          ref={continueRef}
          autoFocus={!expandPairingInitially}
          disabled={!ready || isPairing}
          onClick={onContinue}
        >
          {text.onboardingNext}
          <ArrowRightIcon className="size-3.5" />
        </Button>
      </div>
    </>
  );
}

function ConnectAccountOption({
  autoSelectedComputers,
  disabled,
  selectedIds,
  onToggleEnvironment,
}: {
  readonly autoSelectedComputers: Set<EnvironmentId>;
  readonly disabled: boolean;
  readonly selectedIds: ReadonlySet<EnvironmentId>;
  readonly onToggleEnvironment: (environmentId: EnvironmentId, checked: boolean) => void;
}) {
  const gt = useGT();
  const { environments } = useEnvironments();
  const { isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: true });
  const { openAuthPrompt } = useNtpoConnectAuthPrompt();

  const [discoveryReady, setDiscoveryReady] = useState(false);
  const onDiscoveryReady = () => setDiscoveryReady(true);

  return (
    <div className="rounded-lg border border-border bg-background">
      <section>
        <div className="flex min-h-14 items-center gap-2 px-3 text-sm font-medium">
          {" "}
          <CloudIcon className="size-4 text-muted-foreground" />
          <span className="flex-1 text-left">{gt("ntpo Connect")}</span>
          {!isLoaded ? (
            gt("Loading sign-in…")
          ) : !isSignedIn ? (
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => openAuthPrompt()}>
              {gt("Sign in")}
            </Button>
          ) : !discoveryReady ? (
            gt("Loading computers…")
          ) : null}
        </div>
        <div className="px-3 pb-3">
          <div className="mb-3 space-y-1.5">
            {isSignedIn ? (
              <CloudEnvironmentConnectRows
                primaryEnvironmentId={null}
                savedEnvironments={environments}
                showSavedEnvironments
                onDiscoveryReady={onDiscoveryReady}
                selection={{ selectedIds, onChange: onToggleEnvironment, autoSelectedComputers }}
                refreshWhileEmpty
                empty={
                  <p className="py-3 text-sm text-muted-foreground">
                    {gt("No computers linked yet.")}
                  </p>
                }
              />
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            Run this on each computer you want to connect.
          </p>
          <CommandBlock command="ntpo connect" className="mt-3" />
          <p className="mt-3 text-xs text-muted-foreground">
            {gt("Keep ntpo running. Select the computers you want to set up above.")}
          </p>
        </div>
      </section>
    </div>
  );
}

function PairingForm({
  isPairing,
  setIsPairing,
  onPaired,
}: {
  readonly isPairing: boolean;
  readonly setIsPairing: (value: boolean) => void;
  readonly onPaired: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const connectPairingEnvironment = useAtomCommand(connectPairing, { reportFailure: false });
  const [pairingUrl, setPairingUrl] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const mountedRef = useRef(true);

  // oxlint-disable-next-line ntpo/react-effect-budget -- ignore pending pairing replies after the form closes.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const submit = async () => {
    if (isPairing || pairingUrl.trim().length === 0) return;
    setIsPairing(true);
    setErrorMessage("");
    const result = await connectPairingEnvironment({ pairingUrl: pairingUrl.trim() });
    if (!mountedRef.current) return;
    setIsPairing(false);
    if (result._tag === "Success") {
      onPaired(result.value);
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const cause = squashAtomCommandFailure(result);
    setErrorMessage(cause instanceof Error ? cause.message : "Pairing failed.");
  };

  return (
    <>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div>
          <label className="block text-sm text-muted-foreground" htmlFor="onboarding-pairing-url">
            Pairing link
          </label>
          <Input
            id="onboarding-pairing-url"
            autoFocus
            aria-invalid={errorMessage.length > 0}
            aria-describedby={errorMessage ? "onboarding-pairing-error" : undefined}
            className="mt-2"
            size="lg"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            nativeInput
            readOnly={isPairing}
            placeholder="https://your-server:5230/pair#token=…"
            value={pairingUrl}
            onChange={(event) => setPairingUrl(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                (event.nativeEvent.isComposing || event.keyCode === 229)
              ) {
                event.preventDefault();
              }
            }}
          />
        </div>
        {errorMessage ? (
          <Alert id="onboarding-pairing-error" variant="error">
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        ) : null}
        <section>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm text-muted-foreground">Need a pairing link?</h3>
            <Button type="submit" disabled={isPairing || pairingUrl.trim().length === 0}>
              {isPairing ? "Pairing..." : "Pair"}
            </Button>
          </div>

          <p className="pt-3 text-sm text-muted-foreground">
            {gt("On the computer with your code, start ntpo or run")}{" "}
            <code className="font-mono">ntpo serve</code>
            {gt(", then run:")}
          </p>
          <CommandBlock command="ntpo pair" className="mt-2" />
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            On a tailnet, run <code className="font-mono">ntpo pair --tailscale</code> instead.
          </p>
        </section>
      </form>
    </>
  );
}
