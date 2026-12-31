import type { EnvironmentThreadShell } from "@ntpo/client-runtime/state/models";
import type { EnvironmentId, ProjectId } from "@ntpo/contracts";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../../state/olderSettledShelf";
import {
  SETTLED_PAGE_COUNT,
  type ConversationRow,
  type ProjectConversations,
} from "./projectConversations";

const NO_THREADS: readonly EnvironmentThreadShell[] = [];

/** One open project's conversations. Older finished ones load only while it is open. */
export function SidebarProjectConversations(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly name: string;
  readonly rowKey: string;
  readonly conversations: ProjectConversations<EnvironmentThreadShell> | undefined;
  /** Every thread the client holds, folded ones included. */
  readonly threads: readonly EnvironmentThreadShell[];
  readonly settledLimit: number;
  readonly onShowMore: () => void;
  readonly renderRow: (row: ConversationRow<EnvironmentThreadShell>) => ReactNode;
}) {
  const gt = useGT();
  const { conversations } = props;
  const settled = conversations?.settled ?? NO_THREADS;
  const shelf = useOlderSettledShelf({
    scopes: [{ environmentId: props.environmentId, projectIds: [props.projectId] }],
    expanded: true,
    visibleCount: props.settledLimit,
  });
  useOlderSettledShelfGrowth(shelf, settled.filter(shelf.isListed));
  const hidden =
    settled.length + shelf.unloadedCount(props.threads) - (conversations?.shownSettled ?? 0);
  const rows = conversations?.rows ?? [];
  return (
    <ul aria-label={props.name} className="flex min-w-0 flex-col gap-px pl-4">
      {rows.map(props.renderRow)}
      {hidden > 0 ? (
        <li className="list-none">
          <button
            type="button"
            data-sidebar-row={`${props.rowKey}:more`}
            data-sidebar-parent={props.rowKey}
            aria-disabled={shelf.loading}
            onClick={() => {
              if (shelf.loading) return;
              shelf.retry();
              props.onShowMore();
            }}
            className="flex h-8 w-full cursor-pointer items-center rounded-md pr-2 pl-7 text-left text-xs text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-disabled:cursor-default"
          >
            {shelf.loading
              ? gt("Loading")
              : shelf.failed
                ? gt("Could not load finished conversations. Try again")
                : gt("Show {count} more finished", {
                    count: Math.min(hidden, SETTLED_PAGE_COUNT),
                  })}
          </button>
        </li>
      ) : rows.length === 0 ? (
        <li className="flex h-8 list-none items-center pl-7 text-xs text-sidebar-muted-foreground">
          {gt("No conversations")}
        </li>
      ) : null}
    </ul>
  );
}
