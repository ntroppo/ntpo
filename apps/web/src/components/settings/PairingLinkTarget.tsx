import { useGT, useLocale } from "gt-react";
import type { EnvironmentId } from "@ntpo/contracts";
import { useEnvironments } from "~/state/environments";

/**
 * Which environment a pairing link pairs with, and the others this app shows. A link is minted by
 * the environment it pairs with; the others need a link made on their own machine.
 */
export function PairingLinkTarget({
  environmentId,
}: {
  readonly environmentId: EnvironmentId | null;
}) {
  const gt = useGT();
  const locale = useLocale();
  const { environments } = useEnvironments();
  const label =
    environments.find((environment) => environment.environmentId === environmentId)?.label ??
    gt("this backend");
  const others = environments
    .filter(
      (environment) => environment.entry.enabled && environment.environmentId !== environmentId,
    )
    .map((environment) => environment.label);
  // Names are unbounded: at most three, and the text scrolls inside a bounded height, so the
  // dialog's header never pushes its buttons off a phone screen.
  const list = new Intl.ListFormat(locale).format(
    others.length > 3
      ? [...others.slice(0, 3), gt("{count} more", { count: others.length - 3 })]
      : others,
  );
  return (
    <span className="block max-h-[25dvh] overflow-y-auto wrap-anywhere">
      {gt(
        "Generate a one-time link that another device can use to pair with {environment} as an authorized client.",
        { environment: label },
      )}
      {others.length > 0
        ? ` ${gt(
            "This app also shows {environments}, which this link does not pair with. {count, plural, one {A link for it} other {A link for one of those}} is created on the machine that runs it; see Manage or revoke access in the Remote access guide.",
            { environments: list, count: others.length },
          )}`
        : null}
    </span>
  );
}
