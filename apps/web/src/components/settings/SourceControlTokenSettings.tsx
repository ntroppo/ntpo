import { useGT } from "gt-react";
import { sourceControlTokenPatch } from "@ntpo/shared/serverSettings";
import { isSecretReference, type EnvironmentId, type SecretReference } from "@ntpo/contracts";
import { ExternalLinkIcon } from "~/components/solar";
import { useState } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import {
  readHostCredentialSettings,
  type SourceControlDefinition,
  type SourceControlHostCredentials,
} from "@ntpo/client-runtime/source-control-clients";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button, InlineButton } from "../ui/button";
import { Input } from "../ui/input";
import { SecretInput } from "./SecretInput";
import { SecretReferencePicker } from "./SecretReferencePicker";
import { Label } from "../ui/label";
import { useResearchLocale } from "~/research/i18n";

const TOKEN_ACCESS_KO: Readonly<Record<string, string>> = {
  "read and write access to pull requests and contents": "풀 리퀘스트와 콘텐츠 읽기·쓰기",
};

export function SourceControlTokenSettings({
  environmentId,
  definition,
  credentials,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly definition: SourceControlDefinition;
  readonly credentials: SourceControlHostCredentials;
  readonly onSaved: () => void;
}) {
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const envVar = (
    <code className="rounded bg-muted px-1 py-px text-2xs">{credentials.tokenEnvVar}</code>
  );
  const cli = <code className="rounded bg-muted px-1 py-px text-2xs">{credentials.cliName}</code>;
  const { tokens } = useEnvironmentSettings(environmentId, (settings) =>
    readHostCredentialSettings(settings, definition.kind),
  );
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: `save ${definition.label} token`,
  });
  const defaultHost = definition.publicHost ?? "";
  const [host, setHost] = useState(defaultHost);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const normalizedHost = host.trim().toLowerCase();
  const token = tokens[normalizedHost];
  const isSaved = typeof token === "string" ? token.length > 0 : token !== undefined;
  const savedHosts = Object.entries(tokens)
    .filter(([, value]) => typeof value !== "string" || value.length > 0)
    .map(([saved]) => saved);

  const save = async (target: string, token: string | SecretReference) => {
    setSaving(true);
    const result = await updateSettings({
      environmentId,
      input: {
        patch: sourceControlTokenPatch(definition.kind, target, token),
      },
    });
    setSaving(false);
    if (result._tag === "Success") {
      setDraft("");
      onSaved();
    }
  };

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (normalizedHost && draft.trim()) void save(normalizedHost, draft.trim());
      }}
    >
      {/* Locked while saving: a successful save clears the draft, which would drop edits made mid-request. */}
      <fieldset disabled={saving} className="contents">
        <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
          {ko ? (
            <>
              여기에 저장한 토큰을 {envVar}, {cli} 로그인보다 먼저 써요. 그래서{" "}
              {credentials.cliLabel} 없이도 {definition.label}에 연결돼요. 필요한 권한:{" "}
              {TOKEN_ACCESS_KO[credentials.tokenAccess] ?? credentials.tokenAccess}.{" "}
            </>
          ) : (
            <>
              A token saved here is used before {envVar} and the {cli} login, so {definition.label}{" "}
              works without the {credentials.cliLabel}. Give it {credentials.tokenAccess}.{" "}
            </>
          )}
          {normalizedHost || defaultHost ? (
            <InlineButton
              render={
                <a
                  href={credentials.newTokenUrl(normalizedHost || defaultHost)}
                  target="_blank"
                  rel="noreferrer noopener"
                />
              }
            >
              {gt("Create a token")}
              <ExternalLinkIcon aria-hidden className="size-3" />
            </InlineButton>
          ) : null}
        </p>
        <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
          <div className="grid gap-1.5">
            <Label htmlFor={`${definition.kind}-token-host-${environmentId}`}>{gt("Host")}</Label>
            <Input
              id={`${definition.kind}-token-host-${environmentId}`}
              autoComplete="off"
              size="sm"
              placeholder={defaultHost}
              value={host}
              onChange={(event) => setHost(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${definition.kind}-token-${environmentId}`}>{gt("Token")}</Label>
            {!isSecretReference(token) ? (
              <SecretInput
                id={`${definition.kind}-token-${environmentId}`}
                size="sm"
                configured={isSaved}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
            ) : null}
            <SecretReferencePicker
              environmentId={environmentId}
              value={isSecretReference(token) ? token : undefined}
              onChange={(reference) => {
                if (normalizedHost) void save(normalizedHost, reference ?? "");
              }}
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {savedHosts.length === 0
              ? ko
                ? `저장한 토큰이 없어서 ${credentials.tokenEnvVar} 또는 ${credentials.cliName} 로그인을 써요.`
                : `No token saved; the server uses ${credentials.tokenEnvVar} or the ${credentials.cliName} login.`
              : ko
                ? `${savedHosts.join(", ")}에 저장했어요.`
                : `Saved for ${savedHosts.join(", ")}.`}
          </p>
          <div className="flex shrink-0 gap-2">
            {isSaved ? (
              <Button
                size="xs"
                variant="outline"
                disabled={saving}
                onClick={() => void save(normalizedHost, "")}
              >
                {gt("Remove")}
              </Button>
            ) : null}
            <Button type="submit" size="xs" disabled={!normalizedHost || !draft.trim() || saving}>
              {gt("Save")}
            </Button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
