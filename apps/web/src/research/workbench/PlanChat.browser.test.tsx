import { EnvironmentId, ProjectId, ThreadId } from "@ntpo/contracts";
import { scopeProjectRef } from "@ntpo/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import type { Panel } from "./Inspector";
import PlanChat from "./PlanChat";
import { PlanDialog } from "./InspectorMore";

const create = vi.hoisted(() => vi.fn());
vi.mock("~/hooks/useHandleNewThread", () => ({ useNewThreadHandler: () => create }));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  readProject: () => ({ archivedAt: null }),
}));

vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironmentId: () => "local",
}));
vi.mock("~/hooks/useScratchProject", () => ({
  useScratchProject: () => ({
    scratchWorkspaceRootFor: (id: string) => (id === "local" ? "/scratch" : null),
    openScratchProject: async (id: string) => ({ environmentId: id, id: "scratch" }),
  }),
}));

it("takes an unlinked report into a local draft and preserves other drafts", async () => {
  using _locale = researchLocaleScope("ko");
  const ref = scopeProjectRef(EnvironmentId.make("local"), ProjectId.make("scratch"));
  const draftId = DraftId.make("passage-local");
  const threadId = ThreadId.make("passage-local");
  const store = useComposerDraftStore.getState();
  store.setProjectDraftThreadId(ref, draftId, { threadId });
  create.mockResolvedValue({ draftId, threadId });
  try {
    await using screen = await render(
      <PlanChat
        project={null}
        environment={null}
        annotation="반복 횟수 확인"
        quote={"report.md\n측정값"}
        transferred={() => {}}
      />,
    );
    const chat = screen.getByRole("button", { name: "AI 대화로" });
    await chat.click();
    expect(store.getComposerDraft(draftId)?.prompt).toBe("반복 횟수 확인\n\nreport.md\n측정값");
    store.setPrompt(draftId, "별도 초안");
    await chat.click();
    await expect.element(screen.getByRole("status")).toBeVisible();
    expect(store.getComposerDraft(draftId)?.prompt).toBe("별도 초안");
  } finally {
    store.clearDraftThread(draftId);
  }
});

it("confirms a prefilled plan and opens an unsent draft without overwriting user text", async () => {
  using _locale = researchLocaleScope("en");
  const ref = scopeProjectRef(EnvironmentId.make("local"), ProjectId.make("linked"));
  const draftId = DraftId.make("plan-draft");
  const threadId = ThreadId.make("plan-draft");
  const store = useComposerDraftStore.getState();
  store.setProjectDraftThreadId(ref, draftId, { threadId });
  create.mockResolvedValue({ draftId, threadId });
  const run = vi.fn().mockResolvedValue({ question: "What changes?", executionAuthorized: false });
  const write = vi.fn((_method: string, _input: unknown, success: (id: string) => void) =>
    success("p"),
  );
  const panel = {
    state: {
      project: { linkedProjectId: ref.projectId, linkedEnvironmentId: ref.environmentId },
      comparisons: [],
      plans: [],
      replies: [],
      evidence: [],
    },
    claim: { id: "c", text: "Claim" },
    version: { files: [] },
    run,
    write,
  } as unknown as Panel;
  try {
    await using screen = await render(
      <PlanDialog {...panel} selected="" questions={[]} close={() => {}} />,
    );
    const action = page.getByRole("button", { name: "Open as chat draft" });
    await expect.element(action).toBeEnabled();
    const goal = page.getByRole("textbox");
    await goal.fill("");
    await expect.element(action).toBeDisabled();
    await goal.fill("What changes?");
    await action.click();
    expect(write).toHaveBeenCalledWith(
      "plans.save",
      expect.objectContaining({ status: "ready", newQuestion: "What changes?" }),
      expect.any(Function),
    );
    expect(run).toHaveBeenCalledWith("plans.draft", { plan: "p", confirmed: false });
    expect(create).toHaveBeenCalledWith(ref);
    expect(store.getComposerDraft(draftId)?.prompt).toContain('"executionAuthorized": false');
    store.setPrompt(draftId, "Existing note");
    await action.click();
    await expect.element(screen.getByRole("status")).toBeVisible();
    expect(store.getComposerDraft(draftId)?.prompt).toBe("Existing note");
  } finally {
    store.clearDraftThread(draftId);
  }
});

it("requires acknowledgement only when a later version changed evidence", async () => {
  using _locale = researchLocaleScope("en");
  const { prefillPlanDesign } =
    await import("../../../../../packages/research-workbench-core/src/handoff");
  const version = { id: "v1", seq: 1, files: [] };
  const design = prefillPlanDesign({ comparisons: [] }, "c", version);
  const write = vi.fn();
  const panel = {
    state: {
      project: { id: "p" },
      comparisons: [],
      replies: [],
      evidence: [],
      versions: [version, { id: "v2", seq: 2, changed: ["c"] }],
      plans: [{ id: "plan", version: "v1", question: "q", design, status: "ready" }],
    },
    version,
    claim: { id: "c", text: "Claim" },
    write,
  } as unknown as Panel;
  await using _screen = await render(
    <PlanDialog
      {...panel}
      selected="q"
      questions={[
        { id: "q", body: "Goal", resolution: "", claim: "c", version: "v1", checkpoint: "" },
      ]}
      close={() => {}}
    />,
  );
  const save = page.getByRole("button", { name: /Markdown/ });
  await expect.element(save).toBeDisabled();
  await page
    .getByRole("checkbox", { name: "I reviewed evidence changes and disagreements" })
    .click();
  await save.click();
  expect(write).toHaveBeenCalledWith(
    "plans.export",
    { plan: "plan", markdown: true, confirmed: true },
    expect.any(Function),
  );
});
