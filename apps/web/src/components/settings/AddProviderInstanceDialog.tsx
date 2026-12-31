import { msg, useGT, useMessages } from "gt-react";
import { deriveInstanceId } from "@ntpo/client-runtime/provider-instance-ids";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";

import { useAtomValue } from "@effect/atom-react";
import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { CheckIcon, MonitorIcon, CloudIcon } from "~/components/solar";
import { useState } from "react";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import {
  AuthProvidersManageScope,
  ProviderInstanceId,
  ProviderDriverKind,
  type EnvironmentId,
  type ProviderInstanceConfig,
  type ProviderInstanceEnvironment,
} from "@ntpo/contracts";

import {
  useEnvironmentSettings,
  usePersistEnvironmentProviderInstanceMutation,
} from "../../hooks/useSettings";

import { cn } from "../../lib/utils";
import { ProviderLogo } from "../chat/ProviderLogo";
import { normalizeProviderAccentColor } from "../../providerInstances";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { CollapsibleRegion, DisclosureChevron } from "../ui/collapsible";
import { ChatGptConnectionButton } from "./ChatGptConnectionButton";
import { Dialog } from "../ui/dialog";
import { Input } from "../ui/input";
import { RadioGroup } from "../ui/radio-group";
import { toastManager } from "../ui/toast";
import { providerBadgeLabel, providerClients } from "./providerDriverMeta";
import { ProviderAccentColorPicker } from "./ProviderAccentColorPicker";
import { SettingsGroup } from "./SettingsGroup";
import { SettingsRow } from "./settingsLayout";
import { ProviderSettingsForm, deriveProviderSettingsFields } from "./ProviderSettingsForm";
import { WizardPanel, WizardPopup, WizardHeader, WizardFooter } from "../ui/wizard";
import {
  ADD_PROVIDER_WIZARD_STEPS,
  deriveAvailableInstanceId,
  resolveWizardNavigation,
  setupStepIndex,
  summarizeDriverSetupState,
  type DriverSetupBadge,
  type ProviderIdentityDraft,
  type WizardNavigation,
} from "./AddProviderInstanceDialog.logic";
import { AddProviderInstanceWizardSteps } from "./AddProviderInstanceWizardSteps";
import { ProviderWizardAuthenticationStep } from "./ProviderWizardAuthenticationStep";
import { AddManagedCodexAccountDialog } from "./CodexSetupSection";
import { MultipleAccountsNote } from "./MultipleAccountsNote";
import {
  OPEN_CODE_GATEWAYS,
  openCodeGatewayEnvironment,
  type OpenCodeGateway,
} from "./openCodeGateways";

const INSTANCE_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]*$/;
const DEFAULT_DRIVER_KIND = ProviderDriverKind.make("codex");
const FAVORITES = ["codex", "claudeAgent", "antigravity"];
const SECONDARY = ["cursor", "grok", "opencode", "pi"];
const listed = providerClients.definitions;
const orderedDrivers = (kinds: string[]) =>
  kinds.flatMap((kind) => listed.filter((option) => option.driverKind === kind));
const favorites = orderedDrivers(FAVORITES);
const secondary = orderedDrivers(SECONDARY);
const cloud = listed.filter((option) => option.badgeLabel === "Cloud");
const more = listed.filter(
  (option) => !favorites.includes(option) && !secondary.includes(option) && !cloud.includes(option),
);
const DEFAULT_DRIVER_OPTION = providerClients.definitions[0]!;
const EMPTY_CONFIG_DRAFT: Record<string, unknown> = {};
function validateInstanceId(
  id: string,
  existing: ReadonlySet<string>,
  gt: ReturnType<typeof useGT>,
): string | null {
  if (id.length === 0) return gt("Instance ID is required.");
  if (id.length > 64) return gt("Instance ID must be 64 characters or fewer.");
  if (!INSTANCE_ID_PATTERN.test(id)) {
    return gt("Instance ID must start with a letter and use only letters, digits, '-', or '_'.");
  }
  if (existing.has(id)) return gt("An instance named {id} already exists.", { id });
  return null;
}

const OPEN_CODE_DRIVER_KIND = ProviderDriverKind.make("opencode");
const OPTION_CLASS_NAME =
  "flex min-h-10 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground/60 motion-safe:transition-colors data-checked:bg-accent data-checked:hover:bg-accent";

function GatewayMark({ gateway, large }: { gateway: OpenCodeGateway; large?: boolean }) {
  return <ProviderLogo driver={gateway.id} className={large ? "size-7" : "size-5"} />;
}

const DRIVER_SETUP_LABELS: Record<DriverSetupBadge, string> = {
  signedIn: msg("Signed in"),
  installed: msg("Installed"),
  missing: msg("Not installed"),
};

export interface AddProviderInstanceResult {
  readonly instanceId: ProviderInstanceId;
  readonly signedIn: boolean;
}

interface AddProviderInstanceDialogProps {
  readonly open: boolean;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly onOpenChange: (open: boolean) => void;
  /** Preselects a driver on the provider list. */
  readonly initialDriver?: ProviderDriverKind | undefined;
  /** Opens straight to the setup step of an instance that already exists. */
  readonly initialInstanceId?: ProviderInstanceId | undefined;
  readonly onCreated?: (instanceId: ProviderInstanceId) => void;
  /** Called when the dialog closes after an instance was created or opened for setup. */
  readonly onFinished?: (result: AddProviderInstanceResult) => void;
}

export function AddProviderInstanceDialog({
  open,
  environmentId,
  environmentLabel,
  onOpenChange,
  onCreated,
  onFinished,
  initialDriver,
  initialInstanceId,
}: AddProviderInstanceDialogProps) {
  const gt = useGT();
  const m = useMessages();
  const settings = useEnvironmentSettings(environmentId);
  const persistProviderInstance = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const canManageProviders = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const initialInstanceDriver = initialInstanceId
    ? (settings.providerInstances?.[initialInstanceId]?.driver ??
      providers.find((provider) => provider.instanceId === initialInstanceId)?.driver)
    : undefined;
  const startDriver = initialInstanceDriver ?? initialDriver ?? DEFAULT_DRIVER_KIND;
  const startStep = initialInstanceId ? setupStepIndex(ADD_PROVIDER_WIZARD_STEPS) : 0;

  const [wizardStep, setWizardStep] = useState(startStep);
  const [addingChatGptAccount, setAddingChatGptAccount] = useState(false);
  const [driver, setDriver] = useState<ProviderDriverKind>(startDriver);
  const [gatewayId, setGatewayId] = useState<OpenCodeGateway["id"] | null>(null);
  const [apiKeys, setApiKeys] = useState<Partial<Record<OpenCodeGateway["id"], string>>>({});
  const [identityByDriver, setIdentityByDriver] = useState<Record<string, ProviderIdentityDraft>>(
    {},
  );
  const [expanded, setExpanded] = useState({ more: false, cloud: false });
  // Driver-specific config drafts keyed by driver so toggling between drivers
  // during the same dialog session does not lose in-progress input.
  const [configByDriver, setConfigByDriver] = useState<Record<string, Record<string, unknown>>>({});
  // Errors are suppressed until the user has tried to submit once. After that
  // they update live so fixing the problem clears the message in place.
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [createdInstanceId, setCreatedInstanceId] = useState<ProviderInstanceId | null>(
    initialInstanceId ?? null,
  );
  const createdProvider = createdInstanceId
    ? providers.find((provider) => provider.instanceId === createdInstanceId)
    : undefined;

  const handleOpenChange = (nextOpen: boolean, signedIn?: boolean) => {
    if (!nextOpen) {
      if (createdInstanceId) {
        onFinished?.({
          instanceId: createdInstanceId,
          signedIn: signedIn ?? createdProvider?.auth.status === "authenticated",
        });
      }
      setWizardStep(startStep);
      setAddingChatGptAccount(false);
      setDriver(startDriver);
      setGatewayId(null);
      setApiKeys({});
      setIdentityByDriver({});
      setConfigByDriver({});
      setExpanded({ more: false, cloud: false });
      setHasAttemptedSubmit(false);
      setIsSaving(false);
      setCreatedInstanceId(initialInstanceId ?? null);
    }
    onOpenChange(nextOpen);
  };

  // Reserve Codex/Claude default ids because they run before configuration; other unconfigured slots are
  // available.
  const existingIds = new Set([
    "codex",
    "claudeAgent",
    ...Object.keys(settings.providerInstances ?? {}),
  ]);

  const driverOption = providerClients.get(driver) ?? DEFAULT_DRIVER_OPTION;
  const gateway = OPEN_CODE_GATEWAYS.find((option) => option.id === gatewayId) ?? null;
  // Drafts belong to the visible choice, so a gateway never inherits OpenCode's own.
  const choice = gateway?.id ?? driver;
  const choiceLabel = gateway?.label ?? driverOption.label;
  const apiKey = gateway ? (apiKeys[gateway.id] ?? "").trim() : "";
  const showApiKeyError = gateway !== null && hasAttemptedSubmit && apiKey === "";
  const setupBadge = gateway ? null : summarizeDriverSetupState(providers, driver);
  const groups = [
    { key: "more", options: more, label: gt("{count} more agents", { count: more.length }) },
    { key: "cloud", options: cloud, label: gt("Runs in the cloud") },
  ] as const;
  const defaultIdentity: ProviderIdentityDraft = {
    label: choiceLabel,
    accentColor: "",
    instanceIdOverride: null,
  };
  const { label, accentColor, instanceIdOverride } = identityByDriver[choice] ?? defaultIdentity;
  const instanceId =
    instanceIdOverride ??
    deriveAvailableInstanceId(
      (candidateLabel) => {
        if (!candidateLabel.trim() || candidateLabel === driverOption.label) {
          return driver;
        }
        return deriveInstanceId(driver, candidateLabel);
      },
      label,
      existingIds,
    );
  const driverSettingsFields = deriveProviderSettingsFields(driverOption);
  const instanceIdError = validateInstanceId(instanceId, existingIds, gt);
  const showInstanceIdError = hasAttemptedSubmit && instanceIdError !== null;
  const identityStep = 1;
  const previewLabel = label.trim() || gt("{provider} workspace", { provider: choiceLabel });

  const configDraft = configByDriver[choice] ?? EMPTY_CONFIG_DRAFT;
  const wizardSteps = ADD_PROVIDER_WIZARD_STEPS;
  const setupStep = setupStepIndex(wizardSteps);
  const wizardStepSummaries = [choiceLabel, previewLabel, null, null] as const;
  const setConfigDraft = (config: Record<string, unknown> | undefined) => {
    setConfigByDriver((existing) => {
      const next = { ...existing };
      if (config === undefined || Object.keys(config).length === 0) {
        delete next[choice];
      } else {
        next[choice] = config;
      }
      return next;
    });
  };
  const setIdentityDraft = (update: Partial<ProviderIdentityDraft>) => {
    setIdentityByDriver((existing) => ({
      ...existing,
      [choice]: { ...(existing[choice] ?? defaultIdentity), ...update },
    }));
  };

  const applyWizardNavigation = (navigation: WizardNavigation) => {
    if (isSaving || createdInstanceId) return;
    if (navigation.kind === "blocked") {
      setHasAttemptedSubmit(true);
    }
    // Entering the setup step is what creates the instance.
    if (navigation.kind === "navigate" && navigation.step === setupStep) {
      void handleSave();
      return;
    }
    setWizardStep(navigation.step);
  };

  const navigateToStep = (requestedStep: number) => {
    if (gateway && !apiKey) {
      setHasAttemptedSubmit(true);
      return;
    }
    applyWizardNavigation(
      resolveWizardNavigation(wizardStep, requestedStep, ADD_PROVIDER_WIZARD_STEPS.length, {
        instanceIdError,
      }),
    );
  };

  const handleSave = async () => {
    if (!readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
    if (isSaving || createdInstanceId) return;
    setHasAttemptedSubmit(true);
    if (instanceIdError !== null || (gateway && !apiKey)) return;

    const config =
      driver === "codex"
        ? { ...configByDriver[driver], setupMode: "existing" }
        : (configByDriver[choice] ?? {});
    const hasConfig = Object.keys(config).length > 0;
    const normalizedAccentColor = normalizeProviderAccentColor(accentColor);

    setIsSaving(true);
    let environment: ProviderInstanceEnvironment | undefined;
    if (gateway) {
      try {
        environment = await openCodeGatewayEnvironment(gateway.id, apiKey);
      } catch {
        setIsSaving(false);
        toastManager.add({
          type: "error",
          title: gt("Could not load {provider} models", { provider: gateway.label }),
          description: gt("Check your internet connection and try again."),
        });
        return;
      }
    }

    const nextInstance: ProviderInstanceConfig = {
      driver,
      enabled: true,
      ...(environment ? { environment } : {}),
      ...(label.trim().length > 0 ? { displayName: label.trim() } : {}),
      ...(normalizedAccentColor ? { accentColor: normalizedAccentColor } : {}),
      ...(hasConfig ? { config } : {}),
    };
    const brandedId = ProviderInstanceId.make(instanceId);
    const result = await persistProviderInstance({
      operation: "create",
      instanceId: brandedId,
      instance: nextInstance,
    });
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      setIsSaving(false);
      toastManager.add({
        type: "error",
        title: gt("Could not add provider instance"),
        description: error instanceof Error ? error.message : gt("The settings update failed."),
      });
      return;
    }
    onCreated?.(brandedId);
    setCreatedInstanceId(brandedId);
    setIsSaving(false);
    setWizardStep(setupStep);
  };

  const renderOption = (option: (typeof listed)[number]) => {
    const status = summarizeDriverSetupState(providers, option.driverKind);
    return (
      <RadioPrimitive.Root
        key={option.driverKind}
        value={option.driverKind}
        className={OPTION_CLASS_NAME}
      >
        <ProviderInstanceIcon
          driverKind={option.driverKind}
          displayName={option.label}
          iconClassName="size-5"
        />
        <span className="min-w-0 flex-1 text-sm font-medium text-foreground wrap-anywhere">
          {option.label}
          {option.badgeLabel && option.badgeLabel !== "Cloud" ? (
            <span className="ml-1.5 text-xs text-muted-foreground">
              {providerBadgeLabel(option.badgeLabel, gt)}
            </span>
          ) : null}
        </span>
        {status ? (
          <span
            className={cn(
              "max-w-[42%] text-xs text-muted-foreground wrap-anywhere",
              secondary.includes(option) && "max-sm:sr-only",
            )}
          >
            {m(DRIVER_SETUP_LABELS[status])}
          </span>
        ) : null}
        <RadioPrimitive.Indicator aria-hidden className="shrink-0 text-foreground">
          <CheckIcon className="size-4" />
        </RadioPrimitive.Indicator>
      </RadioPrimitive.Root>
    );
  };

  const renderGateway = (option: OpenCodeGateway) => (
    <RadioPrimitive.Root key={option.id} value={option.id} className={OPTION_CLASS_NAME}>
      <GatewayMark gateway={option} />
      <span className="min-w-0 flex-1 text-sm font-medium text-foreground wrap-anywhere">
        {option.label}
      </span>
      <RadioPrimitive.Indicator aria-hidden className="shrink-0 text-foreground">
        <CheckIcon className="size-4" />
      </RadioPrimitive.Indicator>
    </RadioPrimitive.Root>
  );

  if (addingChatGptAccount) {
    return (
      <AddManagedCodexAccountDialog
        environmentId={environmentId}
        onClose={() => handleOpenChange(false)}
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => handleOpenChange(nextOpen)}>
      <WizardPopup size="wide">
        <WizardHeader
          title={
            wizardStep === 0 ? (
              <span className="flex min-w-0 items-center gap-3">
                {gt("Add provider")}
                <span className="inline-flex min-w-0 max-w-[48%] items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs font-normal text-muted-foreground">
                  <MonitorIcon aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">{environmentLabel}</span>
                </span>
              </span>
            ) : (
              gt("Add provider")
            )
          }
          description={
            wizardStep === 0
              ? undefined
              : gt("Add an account or configure a provider on {environment}.", {
                  environment: environmentLabel,
                })
          }
        >
          {wizardStep > 0 && (
            <AddProviderInstanceWizardSteps
              currentStep={wizardStep}
              summaries={wizardStepSummaries}
              instanceIdError={instanceIdError}
              steps={wizardSteps}
              disabled={isSaving || createdInstanceId !== null}
              onNavigation={applyWizardNavigation}
            />
          )}
        </WizardHeader>

        {createdInstanceId ? (
          <ProviderWizardAuthenticationStep
            environmentId={environmentId}
            environmentLabel={environmentLabel}
            instanceId={createdInstanceId}
            provider={createdProvider}
            onFinish={({ signedIn }) => handleOpenChange(false, signedIn)}
          />
        ) : (
          <>
            <WizardPanel>
              {wizardStep === 0 && (
                <div className="grid min-w-0 gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.94fr)]">
                  <div className="min-w-0 sm:border-r sm:border-border sm:pr-5">
                    <RadioGroup
                      value={choice}
                      onValueChange={(value) => {
                        const picked = OPEN_CODE_GATEWAYS.find((option) => option.id === value);
                        setGatewayId(picked?.id ?? null);
                        setDriver(picked ? OPEN_CODE_DRIVER_KIND : ProviderDriverKind.make(value));
                        setHasAttemptedSubmit(false);
                      }}
                      aria-label={gt("Provider")}
                    >
                      <div className="grid gap-1">{favorites.map(renderOption)}</div>
                      <div className="grid grid-cols-2 gap-0.5 border-t border-border pt-3 sm:grid-cols-1">
                        {secondary.flatMap((option) => [
                          renderOption(option),
                          ...(option.driverKind === OPEN_CODE_DRIVER_KIND
                            ? OPEN_CODE_GATEWAYS.map(renderGateway)
                            : []),
                        ])}
                      </div>
                      <div className="grid gap-1 border-t border-border pt-2">
                        {groups.map(({ key, options, label }) => {
                          if (!options.length) return null;
                          const active = options.includes(driverOption);
                          const shown = expanded[key] || active;
                          return (
                            <div key={key} className="grid min-w-0 gap-1">
                              <Button
                                type="button"
                                variant="ghost-muted"
                                size="sm"
                                className="justify-self-start"
                                aria-expanded={shown}
                                disabled={active}
                                onClick={() =>
                                  setExpanded((prev) => ({ ...prev, [key]: !prev[key] }))
                                }
                              >
                                <DisclosureChevron open={shown} placement="leading" />
                                {label}
                              </Button>
                              <CollapsibleRegion open={shown}>
                                <div className="grid min-w-0 gap-1">
                                  {options.map(renderOption)}
                                </div>
                              </CollapsibleRegion>
                            </div>
                          );
                        })}
                      </div>
                    </RadioGroup>
                  </div>
                  <div className="min-w-0 self-start border-t border-border pt-5 sm:sticky sm:top-5 sm:self-center sm:border-0 sm:p-3">
                    <div aria-live="polite" className="grid gap-2">
                      <div className="flex items-center gap-3 text-section font-semibold">
                        {gateway ? (
                          <GatewayMark gateway={gateway} large />
                        ) : (
                          <ProviderInstanceIcon
                            driverKind={driver}
                            displayName={driverOption.label}
                            iconClassName="size-7"
                          />
                        )}
                        {choiceLabel}
                      </div>
                      <div className="flex items-center gap-2 text-detail text-muted-foreground">
                        {cloud.includes(driverOption) ? (
                          <CloudIcon aria-hidden className="size-4 shrink-0" />
                        ) : (
                          <MonitorIcon aria-hidden className="size-4 shrink-0" />
                        )}
                        <span className="min-w-0 wrap-anywhere">
                          {cloud.includes(driverOption)
                            ? gt("Runs in the cloud")
                            : environmentLabel}
                        </span>
                        {setupBadge && (
                          <span className="shrink-0">{m(DRIVER_SETUP_LABELS[setupBadge])}</span>
                        )}
                      </div>
                      {gateway ? (
                        <p className="text-detail text-muted-foreground">
                          {gt("Runs on OpenCode. You only need an API key.")}
                        </p>
                      ) : null}
                    </div>
                    {gateway ? (
                      <div className="mt-5 grid gap-1.5">
                        <label
                          htmlFor="add-provider-api-key"
                          className="text-sm font-medium text-foreground"
                        >
                          {gt("API key")}
                        </label>
                        <Input
                          key={gateway.id}
                          id="add-provider-api-key"
                          type="password"
                          autoComplete="off"
                          spellCheck={false}
                          placeholder={gateway.keyPlaceholder}
                          value={apiKeys[gateway.id] ?? ""}
                          aria-invalid={showApiKeyError}
                          aria-describedby={
                            showApiKeyError ? "add-provider-api-key-error" : undefined
                          }
                          onChange={(event) => {
                            const { value } = event.target;
                            setApiKeys((existing) => ({ ...existing, [gateway.id]: value }));
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") navigateToStep(1);
                          }}
                        />
                        {showApiKeyError ? (
                          <span
                            id="add-provider-api-key-error"
                            role="alert"
                            className="text-xs text-destructive"
                          >
                            {gt("Enter an API key.")}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    <div className={cn("grid gap-2", gateway ? "mt-3" : "mt-5")}>
                      {driver === "codex" ? (
                        <>
                          <ChatGptConnectionButton onClick={() => setAddingChatGptAccount(true)} />
                          <Button variant="outline" onClick={() => navigateToStep(1)}>
                            {gt("Configure manually")}
                          </Button>
                        </>
                      ) : (
                        <Button onClick={() => navigateToStep(1)}>{gt("Next")}</Button>
                      )}
                      {gateway ? null : (
                        <MultipleAccountsNote
                          key={driver}
                          environmentId={environmentId}
                          driver={driver}
                          collapsible
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}

              <SettingsGroup
                variant="plain"
                className={cn(wizardStep !== identityStep && "hidden")}
              >
                <SettingsRow
                  title={<label htmlFor="add-provider-label">{gt("Label")}</label>}
                  description={
                    <span id="add-provider-label-description">
                      {gt("Shown in the provider list.")}
                    </span>
                  }
                  control={
                    <Input
                      id="add-provider-label"
                      aria-describedby="add-provider-label-description"
                      size="sm"
                      className="w-full @min-[32rem]/settings-row:w-56"
                      placeholder={gt("e.g. Work")}
                      value={label}
                      onChange={(event) => setIdentityDraft({ label: event.target.value })}
                    />
                  }
                />
                <SettingsRow
                  title={<label htmlFor="add-provider-instance-id">{gt("Instance ID")}</label>}
                  description={
                    <span id="add-provider-instance-id-description">
                      {gt("Letters, digits, '-', or '_'.")}
                    </span>
                  }
                  status={
                    showInstanceIdError ? (
                      <span
                        id="add-provider-instance-id-error"
                        role="alert"
                        className="text-destructive"
                      >
                        {instanceIdError}
                      </span>
                    ) : undefined
                  }
                  control={
                    <Input
                      id="add-provider-instance-id"
                      aria-describedby={
                        showInstanceIdError
                          ? "add-provider-instance-id-description add-provider-instance-id-error"
                          : "add-provider-instance-id-description"
                      }
                      size="sm"
                      className="w-full @min-[32rem]/settings-row:w-56"
                      placeholder={`${driver}_work`}
                      value={instanceId}
                      onChange={(event) => {
                        setIdentityDraft({ instanceIdOverride: event.target.value });
                      }}
                      aria-invalid={showInstanceIdError}
                    />
                  }
                />
                <SettingsRow
                  title={gt("Accent color")}
                  description={gt("Optional marker shown in the picker.")}
                  control={
                    <ProviderAccentColorPicker
                      displayName={label || choiceLabel}
                      value={accentColor || undefined}
                      onCommit={(value) => setIdentityDraft({ accentColor: value })}
                      layout="inline"
                    />
                  }
                />
              </SettingsGroup>

              {driverSettingsFields.length > 0 ? (
                <SettingsGroup variant="plain" className={cn(wizardStep !== 2 && "hidden")}>
                  <ProviderSettingsForm
                    definition={driverOption}
                    value={configDraft}
                    idPrefix={`add-provider-${driver}`}
                    variant="settings"
                    onChange={setConfigDraft}
                  />
                </SettingsGroup>
              ) : wizardStep === 2 ? (
                <div className="grid gap-2">
                  <p className="text-sm text-muted-foreground">
                    {gt("This driver has no required configuration. You can add the instance now.")}
                  </p>
                </div>
              ) : null}
            </WizardPanel>

            {wizardStep > 0 && (
              <WizardFooter>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSaving}
                  onClick={() => setWizardStep((step) => Math.max(0, step - 1))}
                >
                  {gt("Back")}
                </Button>
                {wizardStep < setupStep - 1 ? (
                  <Button size="sm" onClick={() => navigateToStep(wizardStep + 1)}>
                    {gt("Next")}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    disabled={isSaving || !canManageProviders}
                    onClick={() => void handleSave()}
                  >
                    {isSaving ? gt("Adding...") : gt("Add and set up")}
                  </Button>
                )}
              </WizardFooter>
            )}
          </>
        )}
      </WizardPopup>
    </Dialog>
  );
}
