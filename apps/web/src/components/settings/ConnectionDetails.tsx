import type { ReactNode } from "react";
import { useGT } from "gt-react";
import { useResearchLocale } from "~/research/i18n";
import type { EnvironmentPresentation } from "~/state/environments";
import { ChevronRightIcon } from "../solar";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { EnvironmentRoutesList } from "./EnvironmentRoutesList";
import { SessionPermissions } from "./SessionPermissions";

export function ConnectionDetails({
  environment,
  onAddRoute,
  children,
}: {
  readonly environment: EnvironmentPresentation;
  readonly onAddRoute: () => void;
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const { environmentId, label, connection } = environment;
  return (
    <Collapsible>
      <CollapsibleTrigger
        aria-label={ko ? `${label} 연결 상세` : `Connection details for ${label}`}
        className="group flex min-h-10 w-full items-center gap-1.5 rounded-md text-left text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:min-h-9"
      >
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 shrink-0 transition-transform group-data-panel-open:rotate-90 motion-reduce:transition-none"
        />
        {ko ? "연결 상세" : "Connection details"}
      </CollapsibleTrigger>
      <CollapsiblePanel keepMounted>
        {children}
        <EnvironmentRoutesList environment={environment} onAddRoute={onAddRoute} />
        <h3 className="mt-2 text-sm font-medium">{gt("Permissions")}</h3>
        <div id={`remote-permissions-${environmentId}`} className="mt-2 border-t border-border/50">
          <SessionPermissions
            environmentId={environmentId}
            connected={connection.phase === "connected"}
            routeContext
          />
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
