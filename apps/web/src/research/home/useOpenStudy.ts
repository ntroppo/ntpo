import { openBoard } from "../board/openBoard";
import type { ScopedThreadRef } from "@ntpo/contracts";
import { studyDraft } from "../study/setupDraft";
import { useContext } from "react";
import { RegistryContext } from "@effect/atom-react";
import {
  studySelection,
  studyKey,
  storeSelection,
  studyPane,
  storePane,
} from "../study/studyNavigation";
import { scopeProjectRef, scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import type { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { buildThreadRouteParams } from "~/threadRoutes";

import type { HomeStudy } from "./useHomeStudies";

// Open the study where its project lives, even when another machine runs the experiment.
export function useOpenStudy(createThread: ReturnType<typeof useNewThreadHandler>) {
  const navigate = useNavigate();
  const registry = useContext(RegistryContext);
  return async ({ project, state }: HomeStudy, run?: string, panel?: "evidence" | "decisions") => {
    const show = (ref: ScopedThreadRef) => {
      const key = scopedThreadKey(ref);
      const draft = studyDraft(JSON.stringify([key, project.id]));
      const previous = registry.get(draft);
      if (previous.showForm) registry.set(draft, { ...previous, showForm: false });
      if (state.study?.studyId) {
        const scope = studyKey(key, project.id);
        const previousSelection = registry.get(studySelection(scope));
        const remembered =
          previousSelection?.id === state.study.studyId ? previousSelection.run : undefined;
        const target = run ?? state.runs.find((item) => item.runId === remembered)?.runId;
        const selected = { id: state.study.studyId, ...(target ? { run: target } : {}) };
        registry.set(studySelection(scope), storeSelection(scope, selected));
      }
      if (panel) {
        const context = JSON.stringify([studyKey(key, project.id), state.study?.studyId]);
        registry.set(studyPane(context), storePane(context, panel));
      }
      // Explicit Home navigation selects the board even when a file is open.
      const waiting = state.questions.some((q) => q.status === "open" || q.status === "hold");
      const running = state.runs.some((run) =>
        ["running", "queued", "cancel_requested", "unknown"].includes(run.status),
      );
      openBoard(ref, !!panel || waiting || (!!state.latestReportId && !running));
    };
    const id = state.study?.threadId;
    if (id) {
      const ref = scopeThreadRef(project.environmentId, id);
      show(ref);
      await navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
      return true;
    }
    const draft = await createThread(scopeProjectRef(project.environmentId, project.id));
    if (!draft) return false;
    show(scopeThreadRef(project.environmentId, draft.threadId));
    return true;
  };
}
