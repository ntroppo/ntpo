import { useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProviderDriverKind } from "@ntpo/contracts";
import { InfoIcon } from "~/components/solar";

import { serverEnvironment } from "../../state/server";

const ACCOUNT_GUIDANCE = new Map([
  ["codex", { name: "Codex", guide: "providers-codex#use-multiple-accounts" }],
  [
    "claudeAgent",
    { name: "Claude", guide: "providers-claude#separate-accounts-or-configurations" },
  ],
]);

export function MultipleAccountsNote({
  environmentId,
  driver,
  collapsible = false,
}: {
  readonly collapsible?: boolean;
  readonly environmentId: EnvironmentId;
  readonly driver: ProviderDriverKind;
}) {
  const gt = useGT();
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const guidance = ACCOUNT_GUIDANCE.get(driver);
  if (
    !guidance ||
    !providers?.some(
      (provider) => provider.driver === driver && provider.auth.status === "authenticated",
    )
  )
    return null;
  const note = (
    <p role="note" className="flex gap-2 text-xs leading-relaxed text-muted-foreground">
      <InfoIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>
        {gt(
          "ntpo supports separate {provider} accounts. Before adding another, check which account is already signed in and keep each account's sign-in separate. Adding an account does not increase another account's usage limits.",
          { provider: guidance.name },
        )}{" "}
        <a
          className="underline underline-offset-2 hover:text-foreground"
          href={`https://github.com/ntroppo/ntpo/blob/main/docs/user/${guidance.guide.replace("#", ".md#")}`}
          target="_blank"
          rel="noreferrer"
        >
          {gt("Multi-account guidance")}
        </a>
      </span>
    </p>
  );
  if (!collapsible) return note;
  return (
    <details className="mt-2 text-muted-foreground">
      <summary className="cursor-pointer rounded-md text-detail hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        {gt("Multi-account guidance")}
      </summary>
      <div className="pt-2">{note}</div>
    </details>
  );
}
