import { useGT, useLocale } from "gt-react";
import * as DateTime from "effect/DateTime";

import { useRelativeTimeState } from "../../hooks/useRelativeTimeState";
import { formatLocalizedRelativeTimeLabel } from "../../timestampFormat";

export function RelativeTimeNoWrap(props: { value: DateTime.Utc }) {
  const locale = useLocale();
  const iso = DateTime.formatIso(props.value);
  const relative = useRelativeTimeState(iso);
  if (relative.status !== "relative") return null;
  return formatLocalizedRelativeTimeLabel(iso, locale).replaceAll(" ", "\u00a0");
}

export function DiagnosticsLastChecked({ checkedAt }: { checkedAt: DateTime.Utc | null }) {
  const gt = useGT();
  const locale = useLocale();
  const iso = checkedAt ? DateTime.formatIso(checkedAt) : null;
  const relative = useRelativeTimeState(iso);

  if (iso === null) {
    return (
      <span className="text-2xs text-muted-foreground/50 dark:text-muted-foreground/60">
        {gt("Checking")}
      </span>
    );
  }

  if (relative.status !== "relative") {
    return (
      <span className="text-2xs text-muted-foreground/50 dark:text-muted-foreground/60">
        {gt("Checked unavailable")}
      </span>
    );
  }

  return (
    <span className="text-2xs text-muted-foreground/60">
      {gt("Checked")}{" "}
      <span className="font-mono tabular-nums">
        {formatLocalizedRelativeTimeLabel(iso, locale)}
      </span>
    </span>
  );
}

export function LastSampleLabel({ sampledAt }: { sampledAt: DateTime.Utc | null }) {
  const gt = useGT();
  const locale = useLocale();
  const iso = sampledAt ? DateTime.formatIso(sampledAt) : null;
  const relative = useRelativeTimeState(iso);
  if (iso === null || relative.status !== "relative") {
    return (
      <span className="text-2xs text-muted-foreground/55 dark:text-muted-foreground/60">
        {gt("Waiting for sample")}
      </span>
    );
  }
  return (
    <span className="text-2xs text-muted-foreground/60">
      {gt("Updated")}{" "}
      <span className="font-mono tabular-nums">
        {formatLocalizedRelativeTimeLabel(iso, locale)}
      </span>
    </span>
  );
}
