import { ShieldQuestionIcon } from "~/components/solar";

import { useResearchText } from "../i18n";

export function UncheckedGateBadge() {
  const text = useResearchText();
  return (
    <p
      role="note"
      data-verdict="unchecked"
      className="mt-1.5 flex items-start gap-1.5 text-2xs text-muted-foreground"
    >
      <ShieldQuestionIcon className="mt-px size-3 shrink-0" aria-hidden />
      <span>
        <span className="me-1 rounded-sm border border-border px-1 font-semibold text-foreground">
          {text.verdictUnchecked}
        </span>
        {text.handoffUnchecked}
      </span>
    </p>
  );
}
