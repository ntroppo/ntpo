import type { EnvironmentMachineKind } from "@ntpo/contracts";
import { useGT } from "gt-react";
import type { ReactNode } from "react";
import { cn } from "~/lib/utils";
import type { EnvironmentPresentation } from "~/state/environments";
import { usePreparedConnection } from "~/state/session";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { Badge } from "../ui/badge";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { environmentTransportLabel } from "./EnvironmentRow.logic";
export { environmentTransportLabel, formatDesktopSshTarget } from "./EnvironmentRow.logic";

export function useEnvironmentTransportLabel(environment: EnvironmentPresentation): string {
  const gt = useGT();
  const prepared = usePreparedConnection(environment.environmentId);
  const label = environmentTransportLabel(
    environment,
    environment.connection.phase === "connected" && prepared._tag === "Some"
      ? prepared.value.target
      : null,
  );
  switch (label) {
    case "This machine":
      return gt("This machine");
    case "Local device":
      return gt("Local device");
    case "Remote link":
      return gt("Remote link");
    default:
      return label;
  }
}

export function EnvironmentTransportLabel(props: {
  readonly environment: EnvironmentPresentation;
}) {
  return useEnvironmentTransportLabel(props.environment);
}

export function EnvironmentRow({
  kind,
  label,
  sourceLabel,
  subtitle,
  below,
  detail,
  dimmed = false,
  className,
  children,
}: {
  readonly kind: EnvironmentMachineKind;
  readonly label: string;
  readonly sourceLabel?: string;
  readonly subtitle: ReactNode;
  readonly below?: ReactNode;
  readonly detail?: ReactNode;
  readonly dimmed?: boolean;
  readonly className?: string;
  readonly children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5 sm:px-4",
        className,
      )}
    >
      {/* Dim only identity so switched-off controls remain readable and distinct from disabled controls. */}
      <EnvironmentMachineIcon
        aria-hidden
        kind={kind}
        className={cn("size-4 text-muted-foreground", dimmed && "opacity-60")}
      />
      <div className={cn("min-w-0", dimmed && "opacity-60")}>
        <div
          className={
            sourceLabel
              ? "flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1"
              : undefined
          }
        >
          <p className="flex min-w-0 items-center gap-2 truncate text-sm font-medium text-foreground">
            <Tooltip>
              <TooltipTrigger render={<span className="truncate" />}>{label}</TooltipTrigger>
              <TooltipPopup>{label}</TooltipPopup>
            </Tooltip>
            {sourceLabel && <Badge variant="secondary">{sourceLabel}</Badge>}
          </p>
          <div
            className={
              sourceLabel
                ? "min-w-0 text-sm wrap-anywhere text-muted-foreground"
                : "truncate text-xs text-muted-foreground"
            }
          >
            {subtitle}
          </div>
        </div>
        {!sourceLabel && below}
      </div>
      <div className="flex shrink-0 items-center gap-1">{children}</div>
      {sourceLabel && below && (
        <div className="col-span-2 col-start-2 min-w-0 wrap-anywhere">{below}</div>
      )}
      {detail ? <div className="col-span-2 col-start-2 min-w-0">{detail}</div> : null}
    </div>
  );
}
