import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import { useGT } from "gt-react";

import { cn } from "~/lib/utils";
import { ChevronDownIcon, ChevronRightIcon, FolderIcon, ServerIcon } from "../solar";
import { ProjectFavicon } from "../ProjectFavicon";
import { SidebarUnreadDot, SidebarWorkingSpinner } from "./SidebarThreadMark";

/** A project row's content. Folded, it also says what its conversations ask for. */
export function SidebarProjectSummary(props: {
  readonly project: EnvironmentProject;
  readonly name: string;
  readonly folder: string | undefined;
  readonly host: string;
  readonly showHost: boolean;
  readonly filtered: boolean;
  readonly ko: boolean;
  /** Undefined where the row does not fold. */
  readonly open: boolean | undefined;
  readonly yours: number;
  readonly working: boolean;
  readonly unread: boolean;
}) {
  const gt = useGT();
  const { project, open } = props;
  const iconClass = cn(
    "size-4 shrink-0",
    props.filtered ? "text-experiment-foreground" : "text-sidebar-muted-foreground",
  );
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  return (
    <>
      {project.isScratch ? (
        <FolderIcon aria-hidden className={iconClass} />
      ) : (
        <ProjectFavicon project={project} className={iconClass} />
      )}
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
        <span className="min-w-0 flex-1 truncate text-sm font-medium leading-5 text-sidebar-foreground">
          {props.name}
          {props.folder && (
            <span className="ml-1.5 text-xs font-normal text-sidebar-muted-foreground">
              {props.folder}
            </span>
          )}
        </span>
        {props.filtered && <span className="sr-only">{props.ko ? "선택됨" : "Selected"}</span>}
        {open === false && (
          <>
            {props.unread && (
              <>
                <SidebarUnreadDot />
                <span className="sr-only">{gt("New reply")}</span>
              </>
            )}
            {props.working && (
              <>
                <SidebarWorkingSpinner />
                <span className="sr-only">{gt("Working")}</span>
              </>
            )}
            {props.yours > 0 && (
              <span className="shrink-0 text-xs font-medium text-warning-foreground tabular-nums">
                {gt("Your turn {count}", { count: props.yours })}
              </span>
            )}
          </>
        )}
        <span
          className={
            props.showHost
              ? "flex max-w-[40%] min-w-0 items-center gap-1 text-xs font-normal text-sidebar-muted-foreground"
              : "sr-only"
          }
        >
          <ServerIcon aria-hidden className="size-3.5" />
          <span className="truncate">{props.host}</span>
        </span>
        {open !== undefined && (
          <Chevron aria-hidden className="size-3.5 text-sidebar-muted-foreground" />
        )}
      </span>
    </>
  );
}
