import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { useHomeRailDestination } from "~/components/sidebar/homeReturnThread";
import { finishHomeLaunch, isHomeLaunch } from "~/components/sidebar/mainAppLocation";
import { composerDraftHasUserContent, useComposerDraftStore } from "~/composerDraftStore";
import {
  useAllEnvironmentProjectSnapshotsReady,
  useAllEnvironmentShellsBootstrapped,
  useQuietThreadShell,
} from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";
import { restoreWorkspaceView } from "../shell/workspaceView";

export function useHomeLaunch({
  projects,
  loading,
  blocked,
}: {
  projects: readonly EnvironmentProject[];
  loading: boolean;
  blocked: boolean;
}) {
  const router = useRouter();
  const destination = useHomeRailDestination();
  const ready = useAllEnvironmentProjectSnapshotsReady();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const thread = useQuietThreadShell(
    destination.kind === "thread"
      ? scopeThreadRef(destination.environmentId, destination.threadId)
      : null,
  );
  const draft = useComposerDraftStore((store) =>
    destination.kind === "draft" ? store.getDraftSession(destination.draftId) : null,
  );

  // oxlint-disable-next-line ntpo/react-effect-budget -- Subscribe to user input only while the launch surface is mounted, so a slow host cannot interrupt typing.
  useEffect(() => {
    if (!isHomeLaunch(router)) return;
    const cancel = () => finishHomeLaunch(router);
    const stop = router.subscribe("onBeforeNavigate", ({ toLocation }) => {
      if (toLocation.href !== "/") cancel();
    });
    const events = ["pointerdown", "keydown", "input", "wheel"] as const;
    for (const event of events) window.addEventListener(event, cancel, true);
    const timer = window.setTimeout(cancel, 800);
    return () => {
      stop();
      window.clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, cancel, true);
    };
  }, [router]);

  // oxlint-disable-next-line ntpo/react-effect-budget -- Synchronize the initial route once both project discovery and the asynchronous review check have settled.
  useEffect(() => {
    if (!isHomeLaunch(router) || loading || !ready || !bootstrapped) return;
    finishHomeLaunch(router);
    if (router.state.location.href !== "/" || blocked || destination.kind === "landing") return;
    const target = draft ?? thread;
    if (
      !target ||
      !projects.some(
        (p) =>
          p.id === target.projectId &&
          p.environmentId === target.environmentId &&
          p.archivedAt == null,
      )
    )
      return;
    if (destination.kind === "draft") {
      const composer = useComposerDraftStore.getState().getComposerDraft(destination.draftId);
      if (!draft || !composerDraftHasUserContent(composer)) return;
      restoreWorkspaceView(scopedThreadKey(scopeThreadRef(draft.environmentId, draft.threadId)));
      void router.navigate({
        to: "/draft/$draftId",
        params: { draftId: destination.draftId },
        replace: true,
      });
    } else {
      const ref = scopeThreadRef(destination.environmentId, destination.threadId);
      restoreWorkspaceView(scopedThreadKey(ref));
      void router.navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(ref),
        replace: true,
      });
    }
  }, [router, ready, bootstrapped, loading, blocked, destination, thread, draft, projects]);
}
