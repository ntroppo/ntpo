import type { EnvironmentId, SourceControlProviderDiscoveryItem } from "@ntpo/contracts";
import {
  readHostCredentialSettings,
  type SourceControlDefinition,
  sourceControlClients,
} from "@ntpo/client-runtime/source-control-clients";
import { useGT } from "gt-react";
import { useId, useState } from "react";

import { sourceControlIcon } from "~/sourceControlPresentation";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { CollapsibleRegion, DisclosureChevron } from "../ui/collapsible";
import { Switch } from "../ui/switch";
import { RedactedSensitiveText } from "./RedactedSensitiveText";
import { SettingsSearchTarget, useSettingsSearchTargetId } from "./settingsLayout";
import { sourceControlHostSettingsSearchId } from "./settingsSearch";
import { type SignInMethod, sourceControlConnection } from "./sourceControlDiscovery.logic";
import { SourceControlHostSettings } from "./SourceControlHostSettings";
import { SourceControlSignIn } from "./SourceControlSignIn";

const STATE_CLASS = {
  connected: "text-success-foreground",
  off: "text-muted-foreground",
  "signed-out": "text-warning-foreground",
  failed: "text-warning-foreground",
  outdated: "text-warning-foreground",
} as const;

function providerIcon(definition: SourceControlDefinition) {
  const Icon = sourceControlIcon(definition);
  return <Icon className="size-4.5 shrink-0 text-foreground/80" aria-hidden />;
}

/** One hosting service on one line. Opening it shows how the service signs in. */
export function SourceControlProviderRow({
  environmentId,
  item,
  offered,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly item: SourceControlProviderDiscoveryItem;
  /** Whether the add and publish project pickers list this service. */
  readonly offered: {
    readonly checked: boolean;
    readonly disabled: boolean;
    readonly onChange: (checked: boolean) => void;
  };
  readonly onSaved: () => void;
}) {
  const gt = useGT();
  const offeredId = useId();
  const definition = sourceControlClients.find(item.kind);
  const credentials = definition?.credentials;
  const savedTokens = useEnvironmentSettings(environmentId, (settings) =>
    credentials ? readHostCredentialSettings(settings, item.kind).tokens : null,
  );
  const tokenSaved = Object.values(savedTokens ?? {}).some(
    (token) => typeof token !== "string" || token.length > 0,
  );
  const searchId = sourceControlHostSettingsSearchId(item.kind);
  const searched = useSettingsSearchTargetId() === searchId;
  const [open, setOpen] = useState(searched);
  if (searched && !open) setOpen(true);

  const connection = sourceControlConnection(item, tokenSaved);
  const stateLabel = {
    connected: gt("Connected"),
    off: gt("Turned off"),
    "signed-out": gt("Sign-in needed"),
    failed: gt("Not connected"),
    outdated: gt("Update needed"),
  }[connection.state];
  const methodLabel = (method: SignInMethod) => {
    if (!credentials) return null;
    if (method.via === "token") return gt("Saved token");
    if (method.via === "environment") return method.variable;
    return gt("{cli} login", { cli: credentials.cliLabel });
  };

  return (
    <SettingsSearchTarget id={searchId}>
      <div className="relative flex items-center gap-3 px-3 py-3 transition-colors hover:bg-muted/20 sm:px-4">
        {definition ? providerIcon(definition) : null}
        <div className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="cursor-pointer text-sm font-medium text-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
          >
            {item.label}
          </button>
          <p className="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
            {connection.state === "connected" ? (
              <>
                {connection.account ? (
                  <span className="relative z-1 inline-flex min-w-0">
                    <RedactedSensitiveText
                      value={connection.account}
                      ariaLabel={gt("Toggle source control account visibility")}
                      revealTooltip={gt("Click to reveal account")}
                      hideTooltip={gt("Click to hide account")}
                    />
                  </span>
                ) : null}
                {connection.account && credentials ? <span aria-hidden>·</span> : null}
                <span>{methodLabel(connection.method)}</span>
              </>
            ) : connection.state === "failed" ? (
              connection.refused === null ? (
                gt("Could not check the sign-in.")
              ) : connection.refused.via === "environment" ? (
                gt("The token in {variable} was refused.", {
                  variable: connection.refused.variable,
                })
              ) : (
                gt("The saved token was refused. Enter a new one.")
              )
            ) : connection.state === "outdated" ? (
              gt("{cli} is out of date. Update it, then rescan.", {
                cli: credentials?.cliLabel ?? item.label,
              })
            ) : connection.state === "off" ? (
              gt("Every host is turned off.")
            ) : credentials ? (
              gt("Sign in with {cli} or add a token.", { cli: credentials.cliLabel })
            ) : (
              item.installHint
            )}
          </p>
        </div>
        <span className={cn("shrink-0 text-xs", STATE_CLASS[connection.state])}>{stateLabel}</span>
        <DisclosureChevron open={open} placement="trailing" tone="muted" />
      </div>
      <CollapsibleRegion open={open}>
        <div className="grid gap-3 px-3 pt-1 pb-4 sm:pr-4 sm:pl-11.5">
          {connection.state === "failed" && connection.reason ? (
            <p className="text-xs wrap-anywhere text-muted-foreground">{connection.reason}</p>
          ) : null}
          {definition && credentials ? (
            <SourceControlSignIn
              key={environmentId}
              environmentId={environmentId}
              definition={definition}
              credentials={credentials}
              item={item}
              onSaved={onSaved}
            />
          ) : definition?.settings ? (
            <SourceControlHostSettings
              key={environmentId}
              environmentId={environmentId}
              definition={{ ...definition, settings: definition.settings }}
              onSaved={onSaved}
            />
          ) : null}
          <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
            <label htmlFor={offeredId} className="text-sm text-foreground">
              {gt("Show {label} repositories when adding a project", { label: item.label })}
            </label>
            <Switch
              id={offeredId}
              checked={offered.checked}
              disabled={offered.disabled}
              onCheckedChange={offered.onChange}
            />
          </div>
        </div>
      </CollapsibleRegion>
    </SettingsSearchTarget>
  );
}
