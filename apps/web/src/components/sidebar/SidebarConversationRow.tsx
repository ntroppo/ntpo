import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { AuthOrchestrationOperateScope } from "@ntpo/contracts";

import { useThreadShell } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { rowThreadWithLaunch } from "./launchingThreads";
import { SidebarThreadRow, type SidebarThreadRowProps } from "./SidebarThreadRow";
import { useThreadContextDragHandle } from "./useThreadContextDrag";

export type SidebarConversationRowProps = Omit<SidebarThreadRowProps, "dragListeners"> & {
  readonly threadKey: string;
};

/** A conversation row, under its project or under the conversation that launched it. */
export function SidebarConversationRow({ threadKey, ...rowProps }: SidebarConversationRowProps) {
  const { environmentId, id } = rowProps.thread;
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const dragListeners = useThreadContextDragHandle({
    threadKey,
    title: rowProps.thread.title,
    disabled: !canOperate || rowProps.isRenaming,
  });
  // The sidebar arranges rows from quiet shells, which hold still while a
  // thread streams; reading the live shell here re-renders only this row.
  const live = useThreadShell(scopeThreadRef(environmentId, id));
  return (
    <SidebarThreadRow
      {...rowProps}
      thread={rowThreadWithLaunch(rowProps.thread, live)}
      dragListeners={dragListeners}
    />
  );
}
