import type { EnvironmentId, SourceControlProviderDiscoveryItem } from "@ntpo/contracts";
import {
  readHostCredentialSettings,
  type SourceControlDefinition,
  type SourceControlHostCredentials,
} from "@ntpo/client-runtime/source-control-clients";
import { sourceControlTokenPatch } from "@ntpo/shared/serverSettings";
import * as Option from "effect/Option";
import { useGT } from "gt-react";
import { useState } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Radio, RadioGroup } from "../ui/radio-group";
import { SourceControlAccountSettings } from "./SourceControlAccountSettings";
import { SourceControlTokenSettings } from "./SourceControlTokenSettings";

/** Chooses between the command line login and a saved token, which the server tries first. */
export function SourceControlSignIn({
  environmentId,
  definition,
  credentials,
  item,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly definition: SourceControlDefinition;
  readonly credentials: SourceControlHostCredentials;
  readonly item: SourceControlProviderDiscoveryItem;
  readonly onSaved: () => void;
}) {
  const gt = useGT();
  const onThisDevice = usePrimaryEnvironmentId() === environmentId;
  const { tokens } = useEnvironmentSettings(environmentId, (settings) =>
    readHostCredentialSettings(settings, definition.kind),
  );
  const savedHosts = Object.entries(tokens)
    .filter(([, token]) => typeof token !== "string" || token.length > 0)
    .map(([host]) => host);
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: `remove ${definition.label} token`,
  });
  const [removing, setRemoving] = useState(false);
  const [picked, setPicked] = useState<"cli" | "token" | null>(null);
  const method = picked ?? (savedHosts.length > 0 ? "token" : "cli");
  const cli = credentials.cliName;

  const removeTokens = async () => {
    setRemoving(true);
    for (const host of savedHosts) {
      const result = await updateSettings({
        environmentId,
        input: { patch: sourceControlTokenPatch(definition.kind, host, "") },
      });
      if (result._tag !== "Success") break;
    }
    setRemoving(false);
    onSaved();
  };

  return (
    <RadioGroup
      aria-label={gt("How to sign in to {label}", { label: definition.label })}
      value={method}
      onValueChange={(value) => setPicked(value === "token" ? "token" : "cli")}
    >
      <div>
        <label className="flex cursor-pointer items-start gap-2.5">
          <Radio value="cli" />
          <span className="min-w-0">
            <span className="block text-sm text-foreground">
              {gt("{cli} login", { cli: credentials.cliLabel })}
            </span>
            <span className="block text-xs text-muted-foreground">
              {onThisDevice
                ? gt("Uses the account signed in with {cli} on this device.", { cli })
                : gt("Uses the account signed in with {cli} on the server.", { cli })}
            </span>
          </span>
        </label>
        {method === "cli" ? (
          <div className="grid gap-3 pt-2 pl-7 empty:hidden">
            {savedHosts.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-foreground">
                  {gt("The saved token is used first. Remove it to use this login.")}
                </p>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={removing}
                  onClick={() => void removeTokens()}
                >
                  {gt("Remove token")}
                </Button>
              </div>
            ) : null}
            <SourceControlAccountSettings
              environmentId={environmentId}
              definition={definition}
              credentials={credentials}
              installed={Option.isSome(item.version)}
              auth={item.auth}
              onSaved={onSaved}
            />
          </div>
        ) : null}
      </div>
      <div>
        <label className="flex cursor-pointer items-start gap-2.5">
          <Radio value="token" />
          <span className="min-w-0">
            <span className="block text-sm text-foreground">{gt("Enter a token")}</span>
            <span className="block text-xs text-muted-foreground">
              {gt("Works without {cli}.", { cli: credentials.cliLabel })}
            </span>
          </span>
        </label>
        {method === "token" ? (
          <div className="pt-3 pl-7">
            <SourceControlTokenSettings
              environmentId={environmentId}
              definition={definition}
              credentials={credentials}
              onSaved={onSaved}
            />
          </div>
        ) : null}
      </div>
    </RadioGroup>
  );
}
