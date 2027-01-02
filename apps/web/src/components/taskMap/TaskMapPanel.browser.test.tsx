import { RegistryContext } from "@effect/atom-react";
import type { DecisionItem } from "@ntpo/client-runtime/state/decision-inbox";
import {
  EnvironmentId,
  NodeId,
  RuntimeRequestId,
  ThreadId,
  type OrchestrationV2Subagent,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { makeThreadProjectionFixture } from "../../test-fixtures";
import "~/index.css";

const state = vi.hoisted(() => ({
  subagents: [] as unknown[],
  earlier: { data: null, isPending: false, error: null } as {
    data: { subagents: unknown[] } | null;
    isPending: boolean;
    error: string | null;
  },
  shells: [] as unknown[],
  snapshot: {
    items: [] as unknown[],
    authoritativeRefs: [],
    loadingRefs: [],
    errors: [],
    isLoading: false,
    feedEnvironments: ["local"],
  },
  answer: vi.fn(),
}));
vi.mock("../../state/decisionInbox", async () => {
  const { Atom } = await import("effect/reactivity");
  return { decisionInbox: { itemsAtom: Atom.make(() => state.snapshot) } };
});
vi.mock("../../rpc/atomRegistry", () => ({ appAtomRegistry: { get: () => state.snapshot } }));
vi.mock("../../state/threads", () => ({
  threadEnvironment: { respondToApproval: "approval", respondToUserInput: "userInput" },
}));
vi.mock("../../state/server", () => ({ serverEnvironment: { answerDecision: "decision" } }));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => state.answer }));
vi.mock("../../state/use-orchestration-command", () => ({
  useOrchestrationCommand: () => state.answer,
}));
vi.mock("../../state/session", () => ({
  useEnvironmentScope: () => true,
  readEnvironmentScope: () => true,
}));
vi.mock("../../state/orchestration", () => ({
  orchestrationEnvironment: { threadTasks: () => null },
}));
vi.mock("../../state/query", () => ({ useEnvironmentQuery: () => state.earlier }));
vi.mock("../../state/entities", () => ({
  useQuietThreadProjection: () => ({
    projection: { ...makeThreadProjectionFixture(), subagents: state.subagents },
  }),
  useThreadShells: () => state.shells,
  useThreadShell: () => null,
  useProject: () => null,
}));
vi.mock("../../lib/useThreadContextHosts", async () => {
  const { ComposerThreadHosts } = await import("@ntpo/client-runtime/composerThreadItems");
  return { useThreadContextHosts: () => new ComposerThreadHosts() };
});
vi.mock("../ChatMarkdown", () => ({
  default: (props: { readonly text: string }) => <p>{props.text}</p>,
}));
vi.mock("../chat/HandoffCard", () => ({ HandoffCard: () => null }));
vi.mock("../chat/ComposerPendingApprovalPanel", () => ({
  ComposerPendingApprovalPanel: () => null,
}));

import { TooltipProvider } from "../ui/tooltip";
import { TaskMapPanel } from "./TaskMapPanel";

const local = EnvironmentId.make("local");
const parent = ThreadId.make("parent");
const at = (minutesAgo: number) =>
  DateTime.makeUnsafe(Date.UTC(2026, 11, 31, 9) - minutesAgo * 60_000);

function task(
  id: string,
  title: string,
  minutesAgo: number,
  status: OrchestrationV2Subagent["status"],
  buildsOn: ReadonlyArray<string> = [],
  driver = "codex",
) {
  const done = status !== "running";
  return {
    id: NodeId.make(id),
    threadId: parent,
    childThreadId: ThreadId.make(id),
    origin: "app_owned",
    createdBy: "agent",
    driver,
    providerInstanceId: driver,
    title,
    prompt: title,
    status,
    result: status === "failed" ? "Out of memory on GPU 1." : done ? `${title}: done.` : null,
    ...(buildsOn.length > 0 ? { buildsOn: buildsOn.map((entry) => NodeId.make(entry)) } : {}),
    startedAt: at(minutesAgo),
    completedAt: done ? at(minutesAgo - 4) : null,
    updatedAt: at(minutesAgo - 4),
  };
}

const question = (threadId: string, text: string): DecisionItem => ({
  id: `question-${threadId}`,
  ref: { environmentId: local, threadId: ThreadId.make(threadId) },
  createdAt: "2026-12-31T00:00:00.000Z",
  routing: { routedTo: "person" },
  kind: "user_input",
  request: {
    requestId: RuntimeRequestId.make("request"),
    createdAt: "2026-12-31T00:00:00.000Z",
    responseCapability: "live",
    dismissible: true,
    questions: [
      {
        id: "choice",
        header: "Table",
        question: text,
        options: [
          { label: "Yes", description: "Use 4 and 8" },
          { label: "No", description: "Wait for 16" },
        ],
        multiSelect: false,
      },
    ],
  },
});

function setup() {
  localStorage.clear();
  state.answer.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.shells = [];
  state.earlier = { data: null, isPending: false, error: null };
  state.subagents = [
    task("four", "Run max=4", 30, "completed"),
    task("sixteen", "Run max=16", 28, "failed"),
    task("tokens", "Time the tokenizer", 27, "completed"),
    task("table", "Make the table", 20, "running", ["four", "sixteen"], "claudeAgent"),
    task("again", "Run max=16 with less memory", 19, "running", ["sixteen"]),
  ];
  state.snapshot = {
    ...state.snapshot,
    items: [question("table", "Start the table with 4 and 8?")],
  };
}

// A registry of its own keeps one test's waiting items out of the next.
const panel = () => (
  <RegistryContext value={AtomRegistry.make()}>
    <TooltipProvider>
      <div style={{ width: 720, height: 640 }}>
        <TaskMapPanel threadRef={{ environmentId: local, threadId: parent }} />
      </div>
    </TooltipProvider>
  </RegistryContext>
);
const activeLines = (container: HTMLElement) =>
  [...container.querySelectorAll<SVGElement>("[data-task-line][data-active]")]
    .map((line) => line.dataset.taskLine)
    .toSorted();

it("opens on the task that waits for you, shows what led to it, and sends the answer", async () => {
  setup();
  await using screen = await render(panel());
  const detail = screen.getByRole("region", { name: "Make the table" });
  await expect.element(detail.getByText(/Start the table with 4 and 8\?/)).toBeVisible();
  await vi.waitFor(() =>
    expect(activeLines(screen.container)).toEqual(["four>table", "sixteen>table"]),
  );
  await userEvent.click(detail.getByRole("button", { name: "Answer" }));
  await userEvent.click(detail.getByRole("button", { name: /Yes/ }));
  await userEvent.click(detail.getByRole("button", { name: /Submit/ }));
  await vi.waitFor(() =>
    expect(state.answer).toHaveBeenCalledWith({
      environmentId: local,
      input: { threadId: "table", requestId: "request", answers: { choice: "Yes" } },
    }),
  );
});

it("follows an earlier task from its chip and opens its thread", async () => {
  setup();
  await using screen = await render(panel());
  await userEvent.click(
    screen
      .getByRole("region", { name: "Make the table" })
      .getByRole("button", { name: "Run max=16" }),
  );
  const detail = screen.getByRole("region", { name: "Run max=16" });
  await expect.element(detail.getByText(/Out of memory on GPU 1/)).toBeVisible();
  await userEvent.click(detail.getByRole("button", { name: "Open thread" }));
  await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/local/sixteen"));
});

it("narrows the list to your turn and keeps the list view for the next visit", async () => {
  setup();
  {
    await using screen = await render(panel());
    await userEvent.click(screen.getByRole("button", { name: "List" }));
    await expect
      .element(screen.getByRole("region", { name: "Finished" }).getByText("Time the tokenizer"))
      .toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Your turn 1" }));
    await expect.element(screen.getByRole("region", { name: "Finished" })).not.toBeInTheDocument();
    await expect.element(screen.getByRole("region", { name: "Your turn" })).toBeVisible();
  }
  await using again = await render(panel());
  await expect.element(again.getByRole("region", { name: "Finished" })).toBeVisible();
});

it("does not call it your turn while the parent agent is asked first", async () => {
  setup();
  state.snapshot = {
    ...state.snapshot,
    items: [{ ...question("table", "Which columns?"), routing: { routedTo: "parent" } }],
  };
  await using screen = await render(panel());
  await expect.element(screen.getByText(/2 running/)).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /Your turn/ })).not.toBeInTheDocument();
});

it("adds the tasks of turns this client no longer holds, and says when it cannot", async () => {
  setup();
  state.earlier = {
    ...state.earlier,
    data: {
      subagents: [
        task("bench", "Write the benchmark", 90, "completed"),
        { ...task("table", "Make the table", 20, "completed"), updatedAt: at(19) },
      ],
    },
  };
  {
    await using screen = await render(panel());
    await expect.element(screen.getByRole("button", { name: /Write the benchmark/ })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Your turn 1" })).toBeVisible();
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  }
  state.earlier = { data: null, isPending: false, error: "Failed" };
  await using failed = await render(panel());
  await expect.element(failed.getByRole("alert")).toBeVisible();
  await expect.element(failed.getByText(/running/)).toBeVisible();
});

it("expands column width to the columns actually used instead of leaving empty tracks", async () => {
  setup();
  state.subagents = [
    task("first", "Analyze prompt cache", 30, "completed"),
    task("second", "Wait for decision", 20, "running", [], "claudeAgent"),
  ];
  state.snapshot = {
    ...state.snapshot,
    items: [question("second", "Proceed with the wider column layout?")],
  };
  await using screen = await render(panel());
  await expect.element(screen.getByText("Waiting for your answer")).toBeVisible();
  const secondItem = screen
    .getByRole("button", { name: /Wait for decision/ })
    .element()
    .closest("li");
  expect(secondItem).not.toBeNull();
  expect(Number.parseFloat(secondItem?.style.left ?? "0")).toBeGreaterThanOrEqual(270);
});
