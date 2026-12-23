import { useAtomSet } from "@effect/atom-react";
import { initialSetup, studyDraft } from "../study/setupDraft";
import { studyKey } from "../study/studyNavigation";
import { ResearchLiveBoard } from "../board/ResearchLiveBoard";
import { useRightPanelStore } from "~/rightPanelStore";
import { EnvironmentId, ProjectId, ThreadId } from "@ntpo/contracts";
import { scopedThreadKey, scopeThreadRef, scopeProjectRef } from "@ntpo/client-runtime/environment";
import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { commands } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { resolveThreadDetailRef } from "~/state/entities";
import { ResearchProvider } from "../context";
import { ALL_ALLOWED } from "../fixtures.testkit";
import type {
  ResearchClient,
  ResearchInput,
  ResearchMethod,
  ResearchOutput,
  ResearchResult,
} from "../client";
import { RESEARCH_METHODS } from "../rpc";
import { researchLocaleScope } from "../harness.testkit";
import { ResearchThreadChrome } from "./ResearchWorkspace";
import { setWorkspaceView } from "./workspaceView";
import "~/index.css";

declare module "vite-plus/test/browser" {
  interface BrowserCommands {
    researchDraftFlow: () => Promise<{
      proposed: boolean;
      confirmed: boolean;
      failure: unknown;
      storedThread: string | null;
      version: number;
      pending: number;
      counts: {
        threads: number;
        messages: number;
        turns: number;
        providerTurns: number;
        runs: number;
        studies: number;
        grants: number;
      };
    }>;
  }
}

declare global {
  interface Window {
    ntpoResearchR2: <M extends ResearchMethod>(
      method: M,
      input: ResearchInput<M>,
    ) => Promise<ResearchResult<ResearchOutput<M>>>;
  }
}

function Draft(props: { readonly draftId: DraftId; readonly calls: ResearchClient }) {
  const [mounted, setMounted] = useState(false);
  const draft = useComposerDraftStore((store) => store.getDraftSession(props.draftId));
  const panel = useRightPanelStore((store) =>
    draft
      ? store.byThreadKey[scopedThreadKey(scopeThreadRef(draft.environmentId, draft.threadId))]
      : undefined,
  );

  if (!draft) throw new Error("Missing ordinary draft state");
  const ref = scopeThreadRef(draft.environmentId, draft.threadId);
  const setDraft = useAtomSet(studyDraft(studyKey(scopedThreadKey(ref), draft.projectId)));
  if (!mounted)
    return (
      <button
        onClick={() => {
          setDraft({
            ...initialSetup,
            hypothesis: "A finite local comparison from an unsent chat",
            metric: "median_ms",
            metricUnit: "ms",
            baselineCommand: "echo median_ms=12",
            experimentCommand: "echo median_ms=9",
            workspaceMode: "sandbox",
          });
          setMounted(true);
        }}
      >
        Mount unsent draft fixture
      </button>
    );
  const detailRef = resolveThreadDetailRef(ref, { shellExists: false, waitForShell: true });
  return (
    <ResearchProvider calls={props.calls} permissions={ALL_ALLOWED}>
      <ResearchThreadChrome threadRef={ref} detailRef={detailRef} projectId={draft.projectId} />
      {panel?.isOpen && panel.activeSurfaceId === "research" && (
        <ResearchLiveBoard threadRef={ref} projectId={draft.projectId} />
      )}
    </ResearchProvider>
  );
}

it("confirms from the ordinary unsent draft path through authenticated RPC to a real local report without an agent turn", async () => {
  using _locale = researchLocaleScope("en");
  const environmentId = EnvironmentId.make("ntpo-r2-fixture");
  const draftId = DraftId.make("ntpo-r2-unsent-draft");
  const projectId = ProjectId.make("p-local");
  const threadId = ThreadId.make("ntpo-r2-unsent-draft");
  const store = useComposerDraftStore.getState();
  store.setProjectDraftThreadId(scopeProjectRef(environmentId, projectId), draftId, { threadId });
  setWorkspaceView(scopedThreadKey(scopeThreadRef(environmentId, threadId)), "chat");
  const calls = Object.fromEntries(
    RESEARCH_METHODS.map((method) => [
      method,
      (input: ResearchInput<typeof method>) => window.ntpoResearchR2(method, input),
    ]),
  ) as ResearchClient;
  await using screen = await render(<Draft draftId={draftId} calls={calls} />);
  const result = await commands.researchDraftFlow();
  expect(result.failure).toBeNull();
  expect(result.proposed).toBe(true);
  expect(result.confirmed).toBe(true);
  expect(result.storedThread).toBeNull();
  expect(result.version).toBe(2);
  expect(result.pending).toBe(1);
  expect(result.counts).toMatchObject({
    threads: 0,
    messages: 0,
    turns: 0,
    providerTurns: 0,
    runs: 1,
    studies: 1,
    grants: 1,
  });
  await expect
    .element(screen.getByRole("article", { name: "Study report", exact: true }))
    .toBeVisible();
});
