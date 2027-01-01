import { useGT } from "gt-react";
import type { EnvironmentId, SourceControlProviderAuth } from "@ntpo/contracts";
import { EyeIcon, EyeOffIcon } from "~/components/solar";
import { useState } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { groupHostAccounts, nextHostAccountChoices } from "./SourceControlAccountSettings.logic";
import {
  readHostCredentialSettings,
  type SourceControlDefinition,
  type SourceControlHostCredentials,
} from "@ntpo/client-runtime/source-control-clients";
import { redactedPlaceholder } from "./RedactedSensitiveText";

/** Sentinel select value for "follow the CLI's active login"; logins never contain spaces. */
const ACTIVE_ACCOUNT = "active cli account";

function RedactedLogin(props: {
  readonly account: string;
  readonly revealed: boolean;
  /** Read out while the name is blurred. */
  readonly label: string;
}) {
  return props.revealed ? (
    <span className="min-w-0 truncate font-mono text-2xs">{props.account}</span>
  ) : (
    <span className="min-w-0 truncate font-mono text-2xs">
      <span className="select-none blur-xs" aria-hidden>
        {redactedPlaceholder(props.account)}
      </span>
      <span className="sr-only">{props.label}</span>
    </span>
  );
}

export function SourceControlAccountSettings({
  environmentId,
  definition,
  credentials,
  installed,
  auth,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly definition: SourceControlDefinition;
  readonly credentials: SourceControlHostCredentials;
  /** Whether the server found the command line tool. */
  readonly installed: boolean;
  readonly auth: SourceControlProviderAuth;
  readonly onSaved: () => void;
}) {
  const gt = useGT();
  const { hosts } = useEnvironmentSettings(environmentId, (settings) =>
    readHostCredentialSettings(settings, definition.kind),
  );
  const { label } = definition;
  const { cliName } = credentials;
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: `save ${label} account settings`,
  });
  const [saving, setSaving] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const groups = groupHostAccounts(auth.accounts ?? []);

  const save = async (
    host: string,
    change: { readonly enabled?: boolean; readonly account?: string | null },
  ) => {
    setSaving(true);
    const result = await updateSettings({
      environmentId,
      input: {
        patch: {
          sourceControlHosts: {
            [definition.kind]: { hosts: nextHostAccountChoices(hosts, host, change) },
          },
        },
      },
    });
    setSaving(false);
    if (result._tag === "Success") onSaved();
  };

  if (groups.length === 0) {
    // Accounts the server could not read are not missing, so a sign-in hint would be wrong.
    if (auth.status === "unknown") return null;
    return (
      <p className="text-xs text-foreground">
        {installed
          ? gt("No one is signed in. Run this command, then rescan.")
          : gt("{cli} is not installed. Install it and run this command, then rescan.", {
              cli: credentials.cliLabel,
            })}{" "}
        <code className="rounded bg-muted px-1 py-px text-2xs">{credentials.loginCommand}</code>
      </p>
    );
  }

  // One signed-in host needs no choice, so it adds nothing to the page.
  const listed = groups.filter(
    (group) =>
      groups.length > 1 ||
      group.selectable.length > 1 ||
      group.broken.length > 0 ||
      group.environmentVariable !== null ||
      hosts[group.host] !== undefined,
  );
  if (listed.length === 0) return null;

  return (
    <div className="grid gap-4">
      <div className="flex justify-end">
        <Button size="xs" variant="ghost-muted" onClick={() => setRevealed((current) => !current)}>
          {revealed ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
          {revealed ? gt("Hide accounts") : gt("Show accounts")}
        </Button>
      </div>
      {listed.map((group) => {
        const choice = hosts[group.host];
        const enabled = choice?.enabled ?? true;
        const stalePin =
          choice?.account !== undefined && !group.selectable.includes(choice.account);
        const pinned = choice?.account !== undefined && !stalePin ? choice.account : ACTIVE_ACCOUNT;
        const activeLabel = (
          <span className="flex min-w-0 items-center gap-1">
            {gt("Active in {cli}", { cli: cliName })}
            {group.activeAccount ? (
              <RedactedLogin
                revealed={revealed}
                account={group.activeAccount}
                label={gt("Hidden account")}
              />
            ) : null}
          </span>
        );
        return (
          <div key={group.host} className="grid gap-2">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <span className="text-xs font-medium text-foreground">{group.host}</span>
                {group.selectable.length === 1 && group.selectable[0] !== undefined ? (
                  <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                    <span>{gt("Signed in as")}</span>
                    <RedactedLogin
                      revealed={revealed}
                      account={group.selectable[0]}
                      label={gt("Hidden account")}
                    />
                  </p>
                ) : null}
              </div>
              <Switch
                checked={enabled}
                disabled={saving}
                aria-label={gt("Use {label} on {host}", { label, host: group.host })}
                onCheckedChange={(checked) => void save(group.host, { enabled: checked })}
              />
            </div>
            {group.selectable.length > 1 ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">{gt("Account")}</span>
                <div className="flex min-w-0 justify-end">
                  <Select
                    value={pinned}
                    disabled={saving || !enabled}
                    onValueChange={(value) => {
                      if (typeof value !== "string") return;
                      void save(group.host, {
                        account: value === ACTIVE_ACCOUNT ? null : value,
                      });
                    }}
                  >
                    <SelectTrigger
                      variant="soft"
                      aria-label={gt("{label} account for {host}", { label, host: group.host })}
                    >
                      <SelectValue>
                        {(value: string) =>
                          value === ACTIVE_ACCOUNT ? (
                            activeLabel
                          ) : (
                            <RedactedLogin
                              revealed={revealed}
                              account={value}
                              label={gt("Hidden account")}
                            />
                          )
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup align="end" alignItemWithTrigger={false}>
                      <SelectItem value={ACTIVE_ACCOUNT}>{activeLabel}</SelectItem>
                      {group.selectable.map((account, index) => (
                        <SelectItem key={account} value={account}>
                          <RedactedLogin
                            revealed={revealed}
                            account={account}
                            label={gt("Account {number}", { number: index + 1 })}
                          />
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
              </div>
            ) : null}
            {stalePin ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-warning">
                  {gt("The chosen account is signed out, so the account active in {cli} is used.", {
                    cli: cliName,
                  })}
                </p>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={saving}
                  onClick={() => void save(group.host, { account: null })}
                >
                  {gt("Use active login")}
                </Button>
              </div>
            ) : null}
            {group.broken.map((entry) => (
              <p
                key={entry.account}
                className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-muted-foreground/70"
              >
                <RedactedLogin
                  revealed={revealed}
                  account={entry.account}
                  label={gt("Hidden account")}
                />
                <span>{gt("Cannot be used. Sign in again.")}</span>
                {entry.error ? <span className="wrap-anywhere">{entry.error}</span> : null}
              </p>
            ))}
            {group.environmentVariable ? (
              <p className="text-xs text-warning">
                {gt("{variable} is set on the server, so its token is used first.", {
                  variable: group.environmentVariable,
                })}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
