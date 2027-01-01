import {
  AuthProvidersManageScope,
  type SecretProviderConfig,
  type SecretProviderId,
} from "@ntpo/contracts";
import { PlusIcon } from "~/components/solar";
import { useGT } from "gt-react";
import { useState } from "react";

import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import type { EnvironmentPresentation } from "../../state/environments";
import { useEnvironmentSessionState, useEnvironmentScope } from "../../state/session";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { SecretProviderDialog } from "./SecretProviderDialog";
import { classifySecretProvider } from "./SecretProviderDialog.logic";
import {
  classifyProviderEnvironmentAccess,
  resolveRemoteOperateAccess,
} from "./ProviderSettingsPanel.logic";
import { useSettingsScope } from "./SettingsScopeContext";
import { RedactedSensitiveText } from "./RedactedSensitiveText";
import { SettingsRow, SettingsSection } from "./settingsLayout";

export function SecretsSettingsPanel() {
  const gt = useGT();
  const { scope, environment } = useSettingsScope();
  const connected = environment?.connection.phase === "connected";
  return (
    <>
      {connected &&
      environment.serverConfig !== null &&
      environment.serverConfig.secretProviderSettings !== true ? (
        <SettingsSection title={gt("Secret providers")}>
          <p className="px-4 py-3 text-sm text-muted-foreground">
            {gt("Update ntpo on {environment} to manage its secret providers.", {
              environment: environment.label,
            })}
          </p>
        </SettingsSection>
      ) : connected ? (
        <EnvironmentSecretProviders
          key={environment.environmentId}
          environment={environment}
          projectScoped={scope.kind === "project" || scope.kind === "checkout"}
        />
      ) : (
        <SettingsSection title={gt("Secret providers")}>
          <p className="px-4 py-3 text-sm text-muted-foreground">
            {gt(
              "Connect an environment to manage the secret providers its provider variables read from.",
            )}
          </p>
        </SettingsSection>
      )}
    </>
  );
}

function EnvironmentSecretProviders({
  environment,
  projectScoped,
}: {
  readonly environment: EnvironmentPresentation;
  readonly projectScoped: boolean;
}) {
  const gt = useGT();
  const environmentId = environment.environmentId;
  const sessionState = useEnvironmentSessionState(environmentId);

  const access = classifyProviderEnvironmentAccess({
    connectionPhase: environment.connection.phase,
    hasServerConfig: environment.serverConfig !== null,
    operateAccess: resolveRemoteOperateAccess({
      session: sessionState.data,
      isPending: sessionState.isPending,
      hasError: sessionState.hasError,
    }),
  });
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const readOnly = access.kind !== "editable" || !canManage || projectScoped;
  const providers = useEnvironmentSettings(environmentId, (settings) => settings.secretProviders);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const [dialog, setDialog] = useState<
    null | { readonly mode: "add" } | { readonly mode: "edit"; readonly id: SecretProviderId }
  >(null);
  const entries = Object.entries(providers) as Array<[SecretProviderId, SecretProviderConfig]>;
  const editingConfig = dialog?.mode === "edit" ? providers[dialog.id] : undefined;
  const editing =
    dialog?.mode === "edit" && editingConfig !== undefined
      ? { id: dialog.id, config: editingConfig }
      : undefined;
  return (
    <>
      <SettingsSection
        title={gt("Secret providers")}
        headerAction={
          !readOnly ? (
            <Button size="xs" variant="outline" onClick={() => setDialog({ mode: "add" })}>
              <PlusIcon className="size-3" aria-hidden />
              {gt("Add provider")}
            </Button>
          ) : null
        }
      >
        {projectScoped ? (
          <p className="px-4 pt-3 text-xs text-muted-foreground">
            {gt("Environment-wide setting. Select an environment to change it.")}
          </p>
        ) : null}
        {entries.length === 0 ? (
          <SettingsRow
            title={gt("No secret providers configured.")}
            description={gt(
              "Add a 1Password account, then pick it as the source of a provider variable.",
            )}
          />
        ) : (
          entries.map(([id, config]) => {
            const classified = classifySecretProvider(config);
            const known = classified.kind === "one_password";
            return (
              <SettingsRow
                key={id}
                title={
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 wrap-anywhere">{config.label}</span>
                  </span>
                }
                description={
                  classified.kind === "one_password" ? (
                    <span className="flex min-w-0 items-center gap-1">
                      <span className="shrink-0">1Password ·</span>
                      <RedactedSensitiveText
                        value={classified.account}
                        ariaLabel={gt("Toggle account visibility")}
                        revealTooltip={gt("Click to reveal account")}
                        hideTooltip={gt("Click to hide account")}
                        className="max-w-full truncate"
                      />
                    </span>
                  ) : (
                    gt("Unsupported provider ({kind})", { kind: config.kind })
                  )
                }
                control={
                  !readOnly ? (
                    <div className="flex items-center gap-1">
                      {known ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => setDialog({ mode: "edit", id })}
                        >
                          {gt("Edit")}
                        </Button>
                      ) : null}
                      <RemoveSecretProviderButton
                        label={config.label}
                        id={id}
                        onConfirm={() => updateSettings({ secretProviders: { [id]: null } })}
                      />
                    </div>
                  ) : null
                }
              />
            );
          })
        )}
      </SettingsSection>
      {dialog !== null && !readOnly && (dialog.mode === "add" || editing !== undefined) ? (
        <SecretProviderDialog
          onClose={() => setDialog(null)}
          environmentId={environmentId}
          environmentLabel={environment.label}
          existingIds={new Set(Object.keys(providers))}
          {...(editing === undefined ? {} : { existing: editing })}
        />
      ) : null}
    </>
  );
}

function RemoveSecretProviderButton({
  label,
  id,
  onConfirm,
}: {
  readonly label: string;
  readonly id: SecretProviderId;
  readonly onConfirm: () => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        {gt("Remove")}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{gt("Remove {name}?", { name: label })}</AlertDialogTitle>
            <AlertDialogDescription>
              {gt(
                "Settings that read from {name} keep their references but stop resolving until a provider with ID {id} is added again or another source is selected. The secrets themselves are untouched.",
                { name: label, id },
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              {gt("Cancel")}
            </AlertDialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              {gt("Remove provider")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
