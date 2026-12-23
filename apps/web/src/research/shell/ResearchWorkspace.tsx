import { OpenWorkspaces } from "./OpenWorkspaces";
import { useDesignNavigation } from "./designView";
import { openBoard } from "../board/openBoard";
import { useEffect } from "react";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import { AuthTerminalOperateScope, type ProjectId, type ScopedThreadRef } from "@ntpo/contracts";
import { useRightPanelStore } from "~/rightPanelStore";
import { rightPanelSheetQuery } from "~/rightPanelLayout";
import { useEnvironmentScope } from "~/state/session";
import { useTerminalUiStateStore } from "~/terminalUiStateStore";
import { ResearchEnvironmentProvider } from "../context";
import { DirectionConsentHost } from "../direction/consentHost";
import { studyKey, studySelection, storeSelection } from "../study/studyNavigation";
import { studyDraft } from "../study/setupDraft";
import { useThreadResearch } from "./threadResearch";
import { WorkspaceTools, type WorkspaceToolsLayout } from "./WorkspaceTabs";
import { setWorkspaceView, useChosenWorkspaceView } from "./workspaceView";

type PanelActions = {
  readonly onNew?: (() => void) | undefined;
  readonly children?: WorkspaceToolsLayout | undefined;
  readonly onFiles?: (() => void) | undefined;
  readonly onDiff?: (() => void) | undefined;
};

export function ResearchThreadChrome(
  props: PanelActions & {
    readonly threadRef: ScopedThreadRef;
    readonly detailRef: ScopedThreadRef | null;
    readonly projectId?: ProjectId | null;
  },
) {
  const { threadRef } = props;
  const key = scopedThreadKey(threadRef);
  const linked = useThreadResearch(props.detailRef?.threadId ?? null).projectId;
  const projectId = linked ?? props.projectId ?? null;
  const navigation = useDesignNavigation();
  const scope = studyKey(key, projectId ?? "");
  const chosen = useChosenWorkspaceView(key);
  const [selected, select] = useAtom(studySelection(scope));
  const drafting = useAtomValue(studyDraft(scope), (d) => d.showForm);
  const allowed = useEnvironmentScope(threadRef.environmentId, AuthTerminalOperateScope);
  const terminalOpen = useTerminalUiStateStore(
    (s) => s.terminalUiStateByThreadKey[key]?.terminalOpen ?? false,
  );
  const current = useRightPanelStore((s) =>
    s.byThreadKey[key]?.isOpen ? (s.byThreadKey[key]?.activeSurfaceId ?? null) : null,
  );
  const { environmentId, threadId } = threadRef;
  const wantsBoard = chosen === "report" || (chosen === null && !!selected && !drafting);
  const design =
    drafting && navigation && projectId
      ? {
          ...navigation,
          show: (split = false) => navigation.open(projectId, !!linked, split),
        }
      : null;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Restore study links in the existing resizable panel without replacing an open file or covering mobile chat.
  useEffect(() => {
    if (!projectId || !wantsBoard) return;
    const panels = useRightPanelStore.getState();
    const existing = panels.byThreadKey[key];
    if (
      existing?.isOpen ||
      (chosen !== "report" && (existing || window.matchMedia(rightPanelSheetQuery(true)).matches))
    )
      return;
    panels.open(scopeThreadRef(environmentId, threadId), "research");
  }, [key, projectId, wantsBoard, chosen, environmentId, threadId]);
  const toggle = (id: string, open: () => void) => () => {
    if (current === id) {
      useRightPanelStore.getState().close(threadRef);
      setWorkspaceView(key, "chat");
    } else open();
  };
  return (
    <>
      {props.onNew && <OpenWorkspaces onNew={props.onNew} design={design} />}
      {projectId ? (
        <WorkspaceTools
          projectId={projectId}
          studyId={selected?.id}
          drafting={drafting}
          select={(id) => select(storeSelection(scope, { id }))}
          current={current}
          terminalOpen={terminalOpen}
          onTerminal={
            allowed
              ? () => useTerminalUiStateStore.getState().setTerminalOpen(threadRef, !terminalOpen)
              : undefined
          }
          onFiles={props.onFiles && toggle("files", props.onFiles)}
          onDiff={props.onDiff && toggle("diff", props.onDiff)}
          onBoard={(maximize) => toggle("research", () => openBoard(threadRef, maximize))()}
        >
          {props.children}
        </WorkspaceTools>
      ) : (
        props.children?.(null)
      )}
      <DirectionConsentHost />
    </>
  );
}

export function ResearchWorkspace(
  props: PanelActions & {
    readonly threadRef: ScopedThreadRef | null;
    readonly detailRef: ScopedThreadRef | null;
    readonly projectId: ProjectId | null;
  },
) {
  if (props.threadRef === null) return props.onNew ? <OpenWorkspaces onNew={props.onNew} /> : null;
  return (
    <ResearchEnvironmentProvider environmentId={props.threadRef.environmentId}>
      <ResearchThreadChrome
        onNew={props.onNew}
        threadRef={props.threadRef}
        detailRef={props.detailRef}
        onFiles={props.onFiles}
        onDiff={props.onDiff}
        projectId={props.projectId}
      >
        {props.children}
      </ResearchThreadChrome>
    </ResearchEnvironmentProvider>
  );
}
