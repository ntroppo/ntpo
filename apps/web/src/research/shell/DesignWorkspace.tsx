import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import type { ProjectId, ScopedThreadRef } from "@ntpo/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { createContext, useContext, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";
import { useRightPanelStore } from "~/rightPanelStore";
import { ResearchEnvironmentProvider } from "../context";
import { useResearchLocale } from "../i18n";
import { studyDraft, initialSetup } from "../study/setupDraft";
import { studyKey } from "../study/studyNavigation";
import { StudyFlowPanel } from "../study/StudyFlowPanel";
import { DesignContext, useDesignNavigation } from "./designView";
import { DualPaneSplitHost } from "./DualPaneSplitHost";
import { setWorkspaceView } from "./workspaceView";

type DocumentTarget = {
  thread: ScopedThreadRef;
  projectId: ProjectId;
  scope: string;
  saved: boolean;
  split: boolean;
};

const inactiveDraft = Atom.make(initialSetup);
const DocumentContext = createContext<DocumentTarget | null>(null);

export function DesignColumn({
  thread,
  onRefine,
  children,
  ...column
}: ComponentProps<"div"> & { thread: ScopedThreadRef | null; onRefine: () => void }) {
  const [target, setTarget] = useState<DocumentTarget | null>(null);
  const [canSplit, setCanSplit] = useState(false);
  const key = thread && scopedThreadKey(thread);
  const otherPanel = useRightPanelStore((state) => !!key && state.byThreadKey[key]?.isOpen);
  const drafting = useAtomValue(
    target ? studyDraft(target.scope) : inactiveDraft,
    (draft) => draft.showForm,
  );
  // A new conversation always starts in chat. Other surfaces retain their own tab stacks.
  if (target && (!drafting || otherPanel || key !== scopedThreadKey(target.thread)))
    setTarget(null);
  const measure = (node: HTMLDivElement | null) => {
    if (!thread || !node) return;
    return observeResize(node, ([entry]) => {
      if (entry) setCanSplit(entry.contentRect.width >= 840);
    });
  };
  const chat = () => {
    setTarget(null);
    if (key) setWorkspaceView(key, "chat");
  };
  const open = (projectId: ProjectId, saved: boolean, split = false) => {
    if (!thread || !key) return;
    if (otherPanel) useRightPanelStore.getState().close(thread);
    setWorkspaceView(key, "chat");
    setTarget({ thread, projectId, saved, scope: studyKey(key, projectId), split });
  };
  return (
    <DesignContext
      value={
        thread
          ? {
              view: !target ? "chat" : target.split && canSplit ? "split" : "document",
              canSplit,
              chat,
              refine: () => {
                chat();
                onRefine();
              },
              open,
            }
          : null
      }
    >
      <DocumentContext value={target}>
        <div {...column} data-chat-column ref={measure}>
          {children}
        </div>
      </DocumentContext>
    </DesignContext>
  );
}

/** Keep the timeline and composer mounted, including unsent messages and the scroll position. */
export function DesignCanvas({
  children,
  aside,
  replacement,
}: {
  children: ReactNode;
  aside?: ReactNode;
  /** Shown in place of the timeline and composer, which are then not mounted. */
  replacement?: ReactNode;
}) {
  const target = useContext(DocumentContext);
  const navigation = useDesignNavigation();
  const ko = useResearchLocale() === "ko";
  const hidden = navigation?.view === "document";
  return (
    <div className="@container/design-canvas relative flex min-h-0 min-w-0 flex-1">
      <div
        inert={hidden}
        className={cn(
          "flex min-h-0 min-w-0",
          hidden ? "invisible absolute inset-0 pointer-events-none" : "relative flex-1",
        )}
      >
        <DualPaneSplitHost>{replacement ?? children}</DualPaneSplitHost>
      </div>
      {target && navigation && (
        <section
          key={target.scope}
          aria-label={ko ? "실험 설계" : "Experiment design"}
          className={cn(
            "@container/design min-w-0 overflow-y-auto scrollbar-gutter-both overscroll-contain",
            navigation.view === "split" ? "w-[47%] border-l border-border" : "flex-1",
          )}
        >
          <ResearchEnvironmentProvider environmentId={target.thread.environmentId}>
            <div className="mx-auto w-full max-w-[44rem] px-4 py-8 @2xl/design:px-7 @2xl/design:pt-13">
              <StudyFlowPanel
                board
                document
                draftKey={scopedThreadKey(target.thread)}
                threadRef={target.thread}
                {...(target.saved ? { threadId: target.thread.threadId } : {})}
                projectId={target.projectId}
              />
            </div>
          </ResearchEnvironmentProvider>
        </section>
      )}
      {aside}
    </div>
  );
}
