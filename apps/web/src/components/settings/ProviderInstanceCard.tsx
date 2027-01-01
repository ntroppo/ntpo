import { providerBadgeLabel } from "./providerDriverMeta";
import { useGT } from "gt-react";
import { readProviderCustomModels, writeProviderCustomModels } from "./ProviderCustomModels";
import { useCustomModelSaves } from "./useCustomModelSaves";
import { resolveProviderInstanceDisplayName } from "@ntpo/client-runtime/state/provider-instance-display";
import { PlusIcon, XIcon } from "~/components/solar";
import { LockIcon, LockOpenIcon } from "~/components/solar";
import * as Arr from "effect/Array";
import * as Result from "effect/Result";
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  isProviderDriverKind,
  defaultInstanceIdForDriver,
  implicitDefaultInstance,
  resolveProviderInstanceEnabled,
  type ProviderInstanceConfig,
  type ProviderInstanceEnvironmentVariable,
  type SecretReference,
  type ProviderInstanceId,
  type EnvironmentId,
  type ProviderDriverKind,
  type ServerProvider,
  type ServerProviderModel,
  type ServerSettings,
} from "@ntpo/contracts";

import { type CustomModelDefinition } from "@ntpo/shared/model";
import { cn } from "../../lib/utils";
import { normalizeProviderAccentColor } from "../../providerInstances";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { DraftInput } from "../ui/draft-input";
import { SecretInput } from "./SecretInput";
import { SecretReferencePicker } from "./SecretReferencePicker";
import {
  makeEnvironmentDraftRow,
  nextEnvironmentVariableDraftId,
  reseedEnvironmentRows,
  type EnvironmentDraftRow,
} from "./environmentDraftRows";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
  DisclosureChevron,
} from "../ui/collapsible";
import { Switch } from "../ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type {
  ProviderClientDefinition,
  ProviderEnvironmentField,
} from "@ntpo/provider-core/client";
import { ProviderSettingsForm } from "./ProviderSettingsForm";
import { ProviderModelsSection } from "./ProviderModelsSection";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { ProviderAccentColorPicker } from "./ProviderAccentColorPicker";
import { ProviderAuthEmail } from "./ProviderAuthEmail";
import { ProviderInstanceTab } from "./ProviderInstanceTab";
import { ProviderUpdateControl } from "./ProviderUpdateControl";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { getProviderRestartNotice } from "../ProviderUpdateLaunchNotification.logic";
import {
  getProviderVersionAdvisoryPresentation,
  PROVIDER_STATUS_STYLES,
  getProviderStatusKey,
  getProviderSummary,
  getProviderVersionLabel,
} from "./providerStatus";

const ENVIRONMENT_VARIABLE_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function ProviderStatusDiagnostic({
  detail,
  children,
}: {
  detail: string | null;
  children: ReactElement;
}) {
  if (!detail) return children;
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup side="top">{detail}</TooltipPopup>
    </Tooltip>
  );
}

function providerEnvironmentsEqual(
  left: ReadonlyArray<ProviderInstanceEnvironmentVariable>,
  right: ReadonlyArray<ProviderInstanceEnvironmentVariable>,
): boolean {
  return (
    left.length === right.length &&
    left.every((variable, index) => {
      const other = right[index];
      return (
        other !== undefined &&
        variable.name === other.name &&
        variable.value === other.value &&
        variable.sensitive === other.sensitive &&
        variable.valueRedacted === other.valueRedacted &&
        variable.secret?.provider === other.secret?.provider &&
        variable.secret?.reference === other.secret?.reference
      );
    })
  );
}

export function deriveProviderModelsForDisplay(input: {
  readonly liveModels: ReadonlyArray<ServerProviderModel> | undefined;
  readonly customModels: ReadonlyArray<CustomModelDefinition>;
}): ReadonlyArray<ServerProviderModel> {
  const liveCustomModelsBySlug = new Map(
    Arr.filterMap(input.liveModels ?? [], (model) =>
      model.isCustom ? Result.succeed([model.slug, model] as const) : Result.failVoid,
    ),
  );
  const serverModels = input.liveModels?.filter((model) => !model.isCustom) ?? [];
  const serverSlugs = new Set(serverModels.map((model) => model.slug));
  const customModels = input.customModels.flatMap((entry) =>
    serverSlugs.has(entry.slug)
      ? []
      : [
          {
            slug: entry.slug,
            name: entry.name,
            isCustom: true,
            capabilities:
              entry.capabilities ?? liveCustomModelsBySlug.get(entry.slug)?.capabilities ?? null,
          },
        ],
  );
  return [...serverModels, ...customModels];
}

/** Whose CLI sign-in each automatic cloud provider borrows. */
const CLOUD_VENDOR_NAMES: ReadonlyMap<string, string> = new Map([
  ["cursorCloud", "Cursor"],
  ["claudeCloud", "Claude"],
]);

function readProviderEnvironmentVariable(
  environment: ReadonlyArray<ProviderInstanceEnvironmentVariable> | undefined,
  name: string,
): ProviderInstanceEnvironmentVariable | undefined {
  return environment?.find((variable) => variable.name === name);
}

function providerEnvironmentWithoutNames(
  environment: ReadonlyArray<ProviderInstanceEnvironmentVariable> | undefined,
  names: ReadonlySet<string>,
): ReadonlyArray<ProviderInstanceEnvironmentVariable> {
  return (environment ?? []).filter((variable) => !names.has(variable.name));
}

export function nextProviderEnvironmentWithFieldValue(
  environment: ReadonlyArray<ProviderInstanceEnvironmentVariable> | undefined,
  field: ProviderEnvironmentField,
  value: string,
): ReadonlyArray<ProviderInstanceEnvironmentVariable> {
  const trimmed = value.trim();
  const next: ProviderInstanceEnvironmentVariable[] = [];
  let found = false;

  for (const variable of environment ?? []) {
    if (variable.name !== field.name) {
      next.push(variable);
      continue;
    }
    found = true;
    if (trimmed.length > 0) {
      next.push({
        name: variable.name,
        value: trimmed,
        sensitive: field.sensitive ?? true,
      });
    }
  }

  if (!found && trimmed.length > 0) {
    next.push({
      name: field.name,
      value: trimmed,
      sensitive: field.sensitive ?? true,
    });
  }

  return next;
}

function ProviderEnvironmentFieldRow(props: {
  readonly field: ProviderEnvironmentField;
  readonly variable: ProviderInstanceEnvironmentVariable | undefined;
  readonly idPrefix: string;
  readonly onCommit: (field: ProviderEnvironmentField, value: string) => void;
  readonly onRemove: (field: ProviderEnvironmentField) => void;
  readonly environmentId?: EnvironmentId | undefined;
  readonly onSecret: (field: ProviderEnvironmentField, secret: SecretReference | undefined) => void;
}) {
  const gt = useGT();
  const inputId = `${props.idPrefix}-environment-${props.field.name}`;
  const value = props.variable?.valueRedacted ? "" : (props.variable?.value ?? "");

  return (
    <SettingsRow
      title={<label htmlFor={inputId}>{props.field.label}</label>}
      description={props.field.description}
      control={
        <div className="flex w-full min-w-0 items-center gap-2 @min-[32rem]/settings-row:w-56">
          {props.variable?.secret ? null : props.field.sensitive === false ? (
            <DraftInput
              id={inputId}
              size="sm"
              className="min-w-0 flex-1"
              autoComplete="off"
              value={value}
              onCommit={(next) => props.onCommit(props.field, next)}
              placeholder={props.field.placeholder}
              spellCheck={false}
            />
          ) : (
            <SecretInput
              id={inputId}
              size="sm"
              className="min-w-0 flex-1"
              value={value}
              onCommit={(next) => props.onCommit(props.field, next)}
              placeholder={gt("Enter or re-enter secret")}
              configured={props.variable?.valueRedacted === true}
              spellCheck={false}
            />
          )}
          {props.environmentId && props.field.sensitive !== false ? (
            <SecretReferencePicker
              environmentId={props.environmentId}
              value={props.variable?.secret}
              onChange={(secret) => props.onSecret(props.field, secret)}
            />
          ) : null}
          {props.variable ? (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost-destructive"
              onClick={() => props.onRemove(props.field)}
              aria-label={gt("Clear {label}", { label: props.field.label })}
            >
              <XIcon className="size-3.5" />
            </Button>
          ) : null}
        </div>
      }
    />
  );
}

export function ProviderEnvironmentSection(props: {
  readonly environment: ReadonlyArray<ProviderInstanceEnvironmentVariable>;
  readonly onChange: (environment: ReadonlyArray<ProviderInstanceEnvironmentVariable>) => void;
  readonly environmentId?: EnvironmentId | undefined;
}) {
  const gt = useGT();
  const [rows, setRows] = useState<ReadonlyArray<EnvironmentDraftRow>>(() =>
    props.environment.map(makeEnvironmentDraftRow),
  );
  const previousEnvironmentRef = useRef(props.environment);
  const lastPublishedEnvironmentRef = useRef<
    ReadonlyArray<ProviderInstanceEnvironmentVariable> | undefined
  >(undefined);

  useEffect(() => {
    const previousEnvironment = previousEnvironmentRef.current;
    const lastPublishedEnvironment = lastPublishedEnvironmentRef.current;
    previousEnvironmentRef.current = props.environment;
    lastPublishedEnvironmentRef.current = undefined;
    if (
      previousEnvironment === props.environment ||
      providerEnvironmentsEqual(previousEnvironment, props.environment) ||
      (lastPublishedEnvironment !== undefined &&
        providerEnvironmentsEqual(lastPublishedEnvironment, props.environment))
    ) {
      return;
    }
    setRows(reseedEnvironmentRows(props.environment, previousEnvironment));
  }, [props.environment]);
  const publishRows = (nextRows: ReadonlyArray<EnvironmentDraftRow>) => {
    const published: ProviderInstanceEnvironmentVariable[] = [];
    for (const row of nextRows) {
      const name = row.name.trim();
      if (!ENVIRONMENT_VARIABLE_NAME_PATTERN.test(name)) {
        if (
          name.length > 0 ||
          row.value.length > 0 ||
          row.secret !== undefined ||
          row.sensitive !== true ||
          row.valueRedacted !== undefined
        ) {
          return;
        }
        continue;
      }
      const { id: _id, ...rest } = row;
      published.push({ ...rest, name });
    }
    lastPublishedEnvironmentRef.current = published;
    props.onChange(published);
  };

  const updateVariable = (id: string, patch: Partial<Omit<EnvironmentDraftRow, "id">>) => {
    const nextRows = rows.map((row) =>
      row.id === id
        ? {
            ...row,
            ...patch,
            ...(patch.value !== undefined ? { valueRedacted: false } : {}),
          }
        : row,
    );
    setRows(nextRows);
    publishRows(nextRows);
  };

  const removeVariable = (id: string) => {
    const nextRows = rows.filter((row) => row.id !== id);
    setRows(nextRows);
    publishRows(nextRows);
  };

  const updateSecret = (id: string, secret: SecretReference | undefined) => {
    const nextRows = rows.map((row) => {
      if (row.id !== id) return row;
      const { secret: _old, ...rest } = row;
      return {
        ...rest,
        value: "",
        valueRedacted: false,
        sensitive: true,
        ...(secret ? { secret } : {}),
      };
    });
    setRows(nextRows);
    publishRows(nextRows);
  };

  const addVariable = () =>
    setRows([
      ...rows,
      {
        id: nextEnvironmentVariableDraftId(),
        name: "",
        value: "",
        sensitive: true,
      },
    ]);

  return (
    <SettingsRow
      title={gt("Variables")}
      description={gt("API keys, base URLs, and other per-instance CLI settings.")}
      control={
        <Button type="button" size="sm" variant="outline" onClick={addVariable}>
          <PlusIcon className="size-3" />
          {gt("Add variable")}
        </Button>
      }
    >
      {rows.length > 0 ? (
        <div className="mt-3 min-w-0 space-y-2 pb-2">
          {rows.map((variable, index) => (
            <div key={variable.id} className="flex min-w-0 flex-wrap items-center gap-1.5">
              <DraftInput
                size="sm"
                font="mono"
                className="w-full min-w-0 sm:w-44 sm:shrink-0"
                value={variable.name}
                onCommit={(name) => updateVariable(variable.id, { name: name.trim() })}
                disabled={variable.valueRedacted === true}
                placeholder="VARIABLE_NAME"
                spellCheck={false}
                aria-label={gt("Environment variable name {index}", { index: index + 1 })}
              />
              <span className="hidden text-xs text-muted-foreground sm:inline" aria-hidden>
                =
              </span>
              {variable.secret ? null : variable.sensitive ? (
                <SecretInput
                  size="sm"
                  font="mono"
                  className="min-w-0 flex-1"
                  value={variable.valueRedacted ? "" : variable.value}
                  onCommit={(value) => updateVariable(variable.id, { value })}
                  placeholder={variable.name ? gt("Enter or re-enter secret") : gt("value")}
                  configured={variable.valueRedacted === true}
                  spellCheck={false}
                  aria-label={gt("Environment variable value {index}", { index: index + 1 })}
                />
              ) : (
                <DraftInput
                  size="sm"
                  font="mono"
                  className="min-w-0 flex-1"
                  value={variable.valueRedacted ? "" : variable.value}
                  onCommit={(value) => updateVariable(variable.id, { value })}
                  autoComplete="off"
                  placeholder={gt("value")}
                  spellCheck={false}
                  aria-label={gt("Environment variable value {index}", { index: index + 1 })}
                />
              )}
              {props.environmentId ? (
                <SecretReferencePicker
                  environmentId={props.environmentId}
                  value={variable.secret}
                  onChange={(secret) => updateSecret(variable.id, secret)}
                />
              ) : null}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      size="icon-micro"
                      variant="ghost-muted"
                      disabled={variable.valueRedacted === true}
                      onClick={() => {
                        const sensitive = !variable.sensitive;
                        updateVariable(variable.id, {
                          sensitive,
                          ...(sensitive && variable.valueRedacted === undefined
                            ? {}
                            : { valueRedacted: sensitive ? variable.valueRedacted : false }),
                        });
                      }}
                      aria-pressed={variable.sensitive}
                      aria-label={gt("Mark environment variable {name} as sensitive", {
                        name: variable.name || index + 1,
                      })}
                    >
                      {variable.sensitive ? (
                        <LockIcon className="size-3" />
                      ) : (
                        <LockOpenIcon className="size-3" />
                      )}
                    </Button>
                  }
                />
                <TooltipPopup side="top">
                  {variable.sensitive ? gt("Sensitive, stored separately") : gt("Plain text")}
                </TooltipPopup>
              </Tooltip>
              <Button
                type="button"
                size="icon-micro"
                variant="ghost-destructive"
                onClick={() => removeVariable(variable.id)}
                aria-label={gt("Remove environment variable {name}", {
                  name: variable.name || index + 1,
                })}
              >
                <XIcon className="size-3" />
              </Button>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            {gt("Sensitive values are stored separately and never returned to the app.")}
            {rows.some((row) => row.valueRedacted === true)
              ? gt(" Enter a new value to rename a saved one or make it plain text.")
              : null}
          </p>
        </div>
      ) : null}
    </SettingsRow>
  );
}

interface ProjectOverrideControl {
  readonly value: boolean | undefined;
  readonly effectiveEnabled: boolean;
  readonly onChange: (next: boolean) => void;
  readonly onReset: () => void;
}

interface ProviderInstanceCardProps {
  readonly instanceId: ProviderInstanceId;
  readonly instance: ProviderInstanceConfig;
  readonly settings?: Pick<ServerSettings, "providerInstances">;
  readonly driverOption: ProviderClientDefinition | undefined;
  readonly liveProvider: ServerProvider | undefined;
  readonly mode: "list" | "editor";
  readonly selected?: boolean | undefined;
  readonly onSelect?: (() => void) | undefined;
  readonly readOnly?: boolean | undefined;
  readonly canWriteSettings?: boolean;
  readonly onUpdate: (nextInstance: ProviderInstanceConfig) => Promise<boolean> | void;
  readonly onDelete?: (() => void) | undefined;
  readonly onReset?: (() => void) | undefined;
  readonly setup?: ReactNode;
  readonly runtime?: ReactNode;
  readonly hiddenModels: ReadonlyArray<string>;
  readonly favoriteModels: ReadonlyArray<string>;
  readonly modelOrder: ReadonlyArray<string>;
  readonly onHiddenModelsChange: (
    next: ReadonlyArray<string>,
    affectedModels?: ReadonlyArray<string>,
  ) => void;
  readonly onFavoriteModelsChange: (next: ReadonlyArray<string>) => void;
  readonly onToggleFavorite: (model: string) => void;
  readonly onModelOrderChange: (next: ReadonlyArray<string>) => void;
  readonly onRunUpdate?: (() => void) | undefined;
  readonly onInstallRecommended?: (() => void) | undefined;
  readonly isUpdating?: boolean | undefined;
  readonly environmentId?: EnvironmentId | undefined;
  readonly projectOverride?: ProjectOverrideControl | undefined;
}

/** Unknown drivers stay read-only to preserve fork config. projectOverride switches affect only the
 * project, not instance.enabled. */
export function ProviderInstanceCard({
  instanceId,
  instance,
  settings,
  driverOption,
  liveProvider,
  mode,
  selected = false,
  onSelect,
  readOnly = false,
  canWriteSettings = true,
  onUpdate,
  onDelete,
  onReset,
  setup,
  runtime,
  hiddenModels,
  favoriteModels,
  modelOrder,
  onHiddenModelsChange,
  onFavoriteModelsChange,
  onToggleFavorite,
  onModelOrderChange,
  onRunUpdate,
  onInstallRecommended,
  isUpdating = false,
  environmentId,
  projectOverride,
}: ProviderInstanceCardProps) {
  const gt = useGT();
  // A driver this build no longer ships leaves nothing to do but delete it.
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(driverOption === undefined);
  const deviceEnabled =
    settings &&
    isProviderDriverKind(instance.driver) &&
    instanceId === defaultInstanceIdForDriver(instance.driver) &&
    !Object.hasOwn(settings.providerInstances, instanceId)
      ? implicitDefaultInstance(settings, instance.driver).enabled
      : resolveProviderInstanceEnabled(instance);
  const enabled = projectOverride?.effectiveEnabled ?? deviceEnabled;
  const effectiveProvider = liveProvider && { ...liveProvider, enabled };
  const compatibility = enabled ? liveProvider?.compatibilityAdvisory : undefined;
  const statusKey = enabled ? getProviderStatusKey(effectiveProvider) : "disabled";
  const statusStyle = PROVIDER_STATUS_STYLES[statusKey];
  const summary = enabled
    ? getProviderSummary(effectiveProvider, gt)
    : { headline: gt("Disabled"), detail: null };
  const authEmail = liveProvider?.auth.email?.trim();
  const cloudVendor = CLOUD_VENDOR_NAMES.get(instance.driver);
  const cloudSignInLabel = cloudVendor
    ? gt("Uses your {provider} sign-in", { provider: cloudVendor })
    : undefined;
  const isAuthenticated = enabled && liveProvider?.auth.status === "authenticated";
  const authLabel =
    enabled && liveProvider?.auth.status === "authenticated"
      ? ((liveProvider.auth.label ?? liveProvider.auth.type)?.replace(/\s+subscription$/i, "") ??
        null)
      : null;
  const versionLabel = getProviderVersionLabel(liveProvider?.version);
  const versionAdvisory = getProviderVersionAdvisoryPresentation(
    liveProvider?.versionAdvisory,
    liveProvider?.compatibilityAdvisory,
    enabled,
    gt,
  );
  const updateState = liveProvider?.updateState;
  const updateProblem =
    !isUpdating && (updateState?.status === "failed" || updateState?.status === "unchanged")
      ? updateState.message
      : null;
  const restartNotice =
    enabled && !isUpdating && liveProvider ? getProviderRestartNotice(liveProvider) : null;
  const hasCompatibilityWarning =
    compatibility !== undefined &&
    compatibility.status !== "supported" &&
    compatibility.status !== "unknown";
  const onRunVersionAction = readOnly
    ? undefined
    : versionAdvisory?.targetVersion
      ? onInstallRecommended
      : onRunUpdate;
  const displayName = resolveProviderInstanceDisplayName({
    instanceId,
    driver: instance.driver,
    displayName: instance.displayName?.trim() || driverOption?.label || String(instance.driver),
  });
  const accentColor = normalizeProviderAccentColor(instance.accentColor);

  const driverKind: ProviderDriverKind | null = isProviderDriverKind(instance.driver)
    ? instance.driver
    : null;
  const storedCustomModels = readProviderCustomModels(instance.driver, instance.config);
  const [customModels, updateCustomModels] = useCustomModelSaves(
    storedCustomModels,
    (next) => {
      const nextConfig = writeProviderCustomModels(instance.config, next);
      const { config: _omit, ...rest } = instance;
      return onUpdate({ ...rest, config: nextConfig } as ProviderInstanceConfig);
    },
    (next) =>
      readProviderCustomModels(instance.driver, writeProviderCustomModels(instance.config, next)),
  );
  const modelsForDisplay = deriveProviderModelsForDisplay({
    liveModels: liveProvider?.models,
    customModels,
  });
  const updateDisplayName = (value: string) => {
    const trimmed = value.trim();
    const { displayName: _omit, ...rest } = instance;
    onUpdate(
      trimmed.length > 0
        ? ({ ...rest, displayName: trimmed } as ProviderInstanceConfig)
        : (rest as ProviderInstanceConfig),
    );
  };

  const updateEnabled = (value: boolean) => {
    if (projectOverride) {
      projectOverride.onChange(value);
      return;
    }
    onUpdate({ ...instance, enabled: value });
  };

  const updateAccentColor = (value: string) => {
    const normalized = normalizeProviderAccentColor(value);
    const { accentColor: _omit, ...rest } = instance;
    onUpdate(
      normalized
        ? ({ ...rest, accentColor: normalized } as ProviderInstanceConfig)
        : (rest as ProviderInstanceConfig),
    );
  };

  const updateConfig = (nextConfig: Record<string, unknown> | undefined) => {
    const { config: _omit, ...rest } = instance;
    onUpdate(
      nextConfig !== undefined
        ? ({ ...rest, config: nextConfig } as ProviderInstanceConfig)
        : (rest as ProviderInstanceConfig),
    );
  };

  const updateEnvironment = (environment: ReadonlyArray<ProviderInstanceEnvironmentVariable>) => {
    const cleaned = environment.filter((variable) => variable.name.trim().length > 0);
    const { environment: _omit, ...rest } = instance;
    onUpdate(
      cleaned.length > 0
        ? ({ ...rest, environment: cleaned } as ProviderInstanceConfig)
        : (rest as ProviderInstanceConfig),
    );
  };
  const environmentFields = driverOption?.environmentFields ?? [];
  const environmentFieldNames = new Set(environmentFields.map((field) => field.name));
  const genericEnvironment = providerEnvironmentWithoutNames(
    instance.environment,
    environmentFieldNames,
  );
  const updateGenericEnvironment = (
    environment: ReadonlyArray<ProviderInstanceEnvironmentVariable>,
  ) => {
    const dedicatedEnvironment = (instance.environment ?? []).filter((variable) =>
      environmentFieldNames.has(variable.name),
    );
    updateEnvironment([...dedicatedEnvironment, ...environment]);
  };
  const updateEnvironmentField = (field: ProviderEnvironmentField, value: string) => {
    updateEnvironment(nextProviderEnvironmentWithFieldValue(instance.environment, field, value));
  };
  const removeEnvironmentField = (field: ProviderEnvironmentField) => {
    updateEnvironment(providerEnvironmentWithoutNames(instance.environment, new Set([field.name])));
  };
  const updateEnvironmentFieldSecret = (
    field: ProviderEnvironmentField,
    secret: SecretReference | undefined,
  ) => {
    const rest = providerEnvironmentWithoutNames(instance.environment, new Set([field.name]));
    updateEnvironment(
      secret ? [...rest, { name: field.name, value: "", sensitive: true, secret }] : rest,
    );
  };

  const titleIconNode = (
    <ProviderInstanceIcon
      driverKind={driverKind ?? instance.driver}
      displayName={displayName}
      accentColor={accentColor}
      showBadge={Boolean(accentColor)}
      className="size-5"
      iconClassName="size-4 text-foreground/80"
      badgeClassName="right-[-0.125rem] bottom-[-0.125rem] h-3 min-w-3 px-0.5 text-5xs"
    />
  );

  const statusDotNode =
    statusKey === "warning" || statusKey === "error" ? (
      <span className={cn("size-1.5 shrink-0 rounded-full", statusStyle.dot)} aria-hidden />
    ) : null;
  const needsAttention = statusKey === "warning" || statusKey === "error";
  const statusDiagnostic = hasCompatibilityWarning && needsAttention ? summary.detail : null;
  const inlineStatusDetail = hasCompatibilityWarning
    ? compatibility?.status === "broken"
      ? gt("Incompatible")
      : compatibility?.status === "unsupported"
        ? gt("Unsupported")
        : gt("Limited support")
    : summary.detail;
  const editorStatusNode =
    isAuthenticated && authEmail ? (
      <>
        {needsAttention ? statusDotNode : null}
        <span>{cloudSignInLabel ?? gt("Authenticated as")}</span>
        <ProviderAuthEmail email={authEmail} className="max-w-full truncate" />
        {authLabel ? <span>· {authLabel}</span> : null}
        {inlineStatusDetail ? (
          <span className="min-w-0 [overflow-wrap:anywhere]">· {inlineStatusDetail}</span>
        ) : null}
      </>
    ) : isAuthenticated && cloudSignInLabel ? (
      <>
        {needsAttention ? statusDotNode : null}
        <span>{cloudSignInLabel}</span>
      </>
    ) : (
      <>
        {statusDotNode}
        <span>{summary.headline}</span>
        {inlineStatusDetail ? (
          <span className="min-w-0 [overflow-wrap:anywhere]">· {inlineStatusDetail}</span>
        ) : null}
      </>
    );
  const latestVersionLabel =
    versionAdvisory && !versionAdvisory.targetVersion
      ? getProviderVersionLabel(liveProvider?.versionAdvisory?.latestVersion)
      : null;

  if (mode === "list") {
    return (
      <ProviderInstanceTab
        displayName={displayName}
        icon={titleIconNode}
        summary={needsAttention || !authLabel ? summary.headline : authLabel}
        statusDotClassName={needsAttention ? statusStyle.dot : null}
        enabled={enabled}
        selected={selected}
        hasUpdate={versionAdvisory !== null}
        isUpdating={isUpdating}
        onSelect={onSelect}
      />
    );
  }

  const versionContent = (
    <>
      {versionLabel || latestVersionLabel ? (
        <p>{[versionLabel, latestVersionLabel].filter(Boolean).join(" → ")}</p>
      ) : null}
      {hasCompatibilityWarning && versionAdvisory ? (
        <p
          className={cn(
            "[overflow-wrap:anywhere]",
            versionAdvisory.emphasis === "strong" && "text-warning",
          )}
        >
          {versionAdvisory.detail}
        </p>
      ) : null}
      {updateProblem ? (
        <p aria-live="polite" className="text-warning [overflow-wrap:anywhere]">
          {updateProblem}
        </p>
      ) : null}
      {restartNotice ? (
        <p aria-live="polite" className="[overflow-wrap:anywhere]">
          {restartNotice}
        </p>
      ) : null}
    </>
  );
  // The sign-in row already names the account, so the status repeats it only when something is wrong.
  const showStatusRow = enabled && (!setup || statusKey !== "ready" || Boolean(inlineStatusDetail));
  const statusContent = (
    <ProviderStatusDiagnostic detail={statusDiagnostic}>
      <div
        tabIndex={statusDiagnostic ? 0 : undefined}
        className="flex min-w-0 flex-wrap items-baseline gap-x-1.5"
      >
        {editorStatusNode}
      </div>
    </ProviderStatusDiagnostic>
  );

  const runtimeFields = driverOption ? (
    <ProviderSettingsForm
      definition={driverOption}
      environmentId={environmentId}
      value={instance.config}
      idPrefix={`provider-instance-${instanceId}`}
      variant="instance-settings"
      onChange={updateConfig}
    />
  ) : (
    <SettingsRow
      title={gt("Driver")}
      description={
        <span>
          {gt(
            "This instance uses {driver}, which is not available in this build. Its configuration is preserved.",
            { driver: String(instance.driver) },
          )}
        </span>
      }
    />
  );

  return (
    <>
      <SettingsRow
        title={gt("Enable {provider}", { provider: displayName })}
        status={versionContent}
        control={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {driverOption?.badgeLabel ? (
              <Badge variant="secondary" size="sm">
                {providerBadgeLabel(driverOption.badgeLabel, gt)}
              </Badge>
            ) : null}
            <ProviderUpdateControl
              providerName={displayName}
              targetVersionLabel={getProviderVersionLabel(versionAdvisory?.targetVersion)}
              updateCommand={versionAdvisory?.updateCommand ?? null}
              isUpdating={isUpdating}
              hasFailed={updateProblem !== null}
              onRun={versionAdvisory ? onRunVersionAction : undefined}
            />
            {projectOverride?.value !== undefined ? (
              <SettingResetButton
                label={gt("{provider} enablement", { provider: displayName })}
                tooltip={gt("Reset to the device setting")}
                disabled={readOnly || !canWriteSettings}
                onClick={projectOverride.onReset}
              />
            ) : null}
            <Switch
              checked={enabled}
              disabled={readOnly || (projectOverride !== undefined && !canWriteSettings)}
              onCheckedChange={(checked) => updateEnabled(Boolean(checked))}
              aria-label={gt("Enable {provider}", { provider: displayName })}
            />
          </div>
        }
      />
      {showStatusRow ? (
        <SettingsRow
          title={isAuthenticated && (authEmail || authLabel) ? gt("Account") : gt("Status")}
          status={statusContent}
        />
      ) : null}
      {setup}
      {environmentFields.length > 0 ? (
        <ProviderFieldGroup readOnly={readOnly}>
          {environmentFields.map((field) => (
            <ProviderEnvironmentFieldRow
              key={field.name}
              field={field}
              variable={readProviderEnvironmentVariable(instance.environment, field.name)}
              idPrefix={`provider-instance-${instanceId}`}
              onCommit={updateEnvironmentField}
              onSecret={updateEnvironmentFieldSecret}
              environmentId={environmentId}
              onRemove={removeEnvironmentField}
            />
          ))}
        </ProviderFieldGroup>
      ) : null}

      {driverOption !== undefined ? (
        <ProviderModelsSection
          canManageCustomModels={!readOnly}
          canWritePreferences={canWriteSettings}
          instanceId={instanceId}
          driverKind={driverKind}
          models={modelsForDisplay}
          customModels={customModels}
          hiddenModels={hiddenModels}
          favoriteModels={favoriteModels}
          modelOrder={modelOrder}
          onChange={updateCustomModels}
          onHiddenModelsChange={onHiddenModelsChange}
          onFavoriteModelsChange={onFavoriteModelsChange}
          onToggleFavorite={onToggleFavorite}
          onModelOrderChange={onModelOrderChange}
        />
      ) : null}

      <Collapsible open={isAdvancedOpen} onOpenChange={setIsAdvancedOpen}>
        <CollapsibleTrigger className="flex min-h-14 w-full items-center gap-4 px-3 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">{gt("Advanced")}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {gt("Name and color, executable, folders, and environment variables")}
            </span>
          </span>
          <DisclosureChevron open={isAdvancedOpen} placement="trailing" tone="muted" />
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <div className="border-t border-border/50">
            <ProviderFieldGroup readOnly={readOnly}>
              <SettingsRow
                title={gt("Display name")}
                control={
                  <div className="flex w-full min-w-0 items-center justify-end gap-2 @min-[32rem]/settings-row:w-auto">
                    <ProviderAccentColorPicker
                      layout="inline"
                      displayName={displayName}
                      value={accentColor}
                      onCommit={updateAccentColor}
                      commitDelayMs={120}
                    />
                    <DraftInput
                      id={`provider-instance-${instanceId}-display-name`}
                      size="sm"
                      className="min-w-0 flex-1 @min-[32rem]/settings-row:w-56"
                      value={instance.displayName ?? ""}
                      onCommit={updateDisplayName}
                      placeholder={driverOption?.label ?? gt("Instance label")}
                      spellCheck={false}
                    />
                  </div>
                }
              />
              {runtime ?? runtimeFields}
              <ProviderEnvironmentSection
                environment={genericEnvironment}
                onChange={updateGenericEnvironment}
                environmentId={environmentId}
              />
              {onReset ? (
                <SettingsRow
                  title={gt("Reset settings")}
                  control={
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={onReset}
                      aria-label={gt("Reset {provider} settings to default", {
                        provider: displayName,
                      })}
                    >
                      {gt("Reset")}
                    </Button>
                  }
                />
              ) : null}
              {onDelete ? (
                <SettingsRow
                  title={gt("Remove from this list")}
                  control={
                    <Button
                      size="sm"
                      variant="destructive-outline"
                      onClick={onDelete}
                      aria-label={gt("Delete instance {instance}", { instance: instanceId })}
                    >
                      {gt("Delete")}
                    </Button>
                  }
                />
              ) : null}
            </ProviderFieldGroup>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </>
  );
}

function ProviderFieldGroup({
  readOnly,
  children,
}: {
  readonly readOnly: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div
      inert={readOnly}
      aria-disabled={readOnly || undefined}
      className={cn(
        "*:not-first:border-t *:not-first:border-border/50 [&>[data-slot=settings-row]]:rounded-none",
        readOnly && "opacity-50 select-none",
      )}
    >
      {children}
    </div>
  );
}
