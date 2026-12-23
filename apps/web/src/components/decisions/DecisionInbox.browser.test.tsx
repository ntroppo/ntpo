import { GTProvider } from "gt-react";
import chinese from "../../i18n/translations/zh.json";
import { RegistryContext } from "@effect/atom-react";
import { botAttentionDecisionSearch } from "@ntpo/client-runtime/ntpoBot";
import type { DecisionItem } from "@ntpo/client-runtime/state/decision-inbox";
import { readDecisionRequestTarget } from "@ntpo/client-runtime/state/decision-inbox";
import type { AtomCommandResult } from "@ntpo/client-runtime/state/runtime";
import {
  BotId,
  ChannelTaskId,
  EnvironmentId,
  ProviderInstanceId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
  type ChannelTask,
  type Handoff,
  type OrchestrationV2GetTurnItemInput,
  type OrchestrationV2GetTurnItemResult,
  type ResearchGateCheck,
  type ResearchThreadContext,
  type ScopedThreadRef,
} from "@ntpo/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import {
  compassFixture,
  createFakeResearch,
  deferred,
  fails,
  gateCheckFixture,
  ok,
  PROJECT_ID,
  threadContextFixture,
} from "../../research/fixtures.testkit";
import { researchLocaleScope } from "../../research/harness.testkit";
import type { ResearchClient, ResearchResult } from "../../research/client";

type Snapshot = {
  items: readonly DecisionItem[];
  authoritativeRefs: readonly ScopedThreadRef[];
  loadingRefs: readonly ScopedThreadRef[];
  errors: readonly { ref: ScopedThreadRef; message: string }[];
  isLoading: boolean;
  feedEnvironments?: readonly EnvironmentId[];
};
type Receipt = AtomCommandResult<void, Error>;
type Run = (...args: unknown[]) => Promise<Receipt>;
const targetedHandoff = vi.hoisted(() => vi.fn());
const state = vi.hoisted<{
  registry: AtomRegistry.AtomRegistry | null;
  snapshot: Atom.Writable<Snapshot> | null;
  grants: Atom.Writable<ReadonlySet<EnvironmentId>> | null;
  approval: ReturnType<typeof vi.fn<Run>>;
  userInput: ReturnType<typeof vi.fn<Run>>;
  decision: ReturnType<typeof vi.fn<Run>>;
  research: Map<EnvironmentId, ResearchClient>;
}>(() => ({
  registry: null,
  snapshot: null,
  grants: null,
  approval: vi.fn<Run>(),
  userInput: vi.fn<Run>(),
  decision: vi.fn<Run>(),
  research: new Map(),
}));
vi.mock("../../state/decisionInbox", async () => {
  const { Atom } = await import("effect/reactivity");
  state.snapshot = Atom.make<Snapshot>({
    items: [],
    authoritativeRefs: [],
    loadingRefs: [],
    errors: [],
    isLoading: false,
  }).pipe(Atom.keepAlive);
  return {
    decisionInbox: { itemsAtom: state.snapshot, summaryAtom: Atom.make({ count: 2, refs: [] }) },
  };
});
vi.mock("../../state/threads", () => ({
  threadEnvironment: { respondToApproval: "approval", respondToUserInput: "userInput" },
}));
// Browser mocks snapshot their exports, so forward to the registry each test creates.
vi.mock("../../rpc/atomRegistry", () => ({
  appAtomRegistry: new Proxy(
    {},
    {
      get: (_target, key) => {
        const value = Reflect.get(state.registry!, key);
        return typeof value === "function" ? value.bind(state.registry) : value;
      },
    },
  ),
}));
vi.mock("../../state/session", async () => {
  const { Atom } = await import("effect/reactivity");
  const { useAtomValue } = await import("@effect/atom-react");
  state.grants = Atom.make<ReadonlySet<EnvironmentId>>(new Set<EnvironmentId>()).pipe(
    Atom.keepAlive,
  );
  return {
    useEnvironmentScope: (id: EnvironmentId) => useAtomValue(state.grants!).has(id),
    readEnvironmentScope: (id: EnvironmentId) => state.registry!.get(state.grants!).has(id),
  };
});
vi.mock("../../research/environmentClient", async () => {
  const { Atom } = await import("effect/reactivity");
  const { ALL_ALLOWED, compassFixture, createFakeResearch, ok, threadContextFixture } =
    await import("../../research/fixtures.testkit");
  const unchecked = createFakeResearch({
    threadContext: (input) => ok(threadContextFixture({ threadId: input.threadId })),
    approvalGateGet: () => ok(null),
    compassGet: () => ok(compassFixture()),
  }).calls;
  const permissions = Atom.make(ALL_ALLOWED);
  return {
    environmentResearchClient: (_registry: unknown, environmentId: EnvironmentId) =>
      state.research.get(environmentId) ?? unchecked,
    researchPermissionsAtom: () => permissions,
  };
});
vi.mock("../ChatMarkdown", () => ({
  default: (props: { readonly text: string }) => <p>{props.text}</p>,
}));
vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: (command: string) =>
    command === "approval"
      ? state.approval
      : command === "decisionAnswer"
        ? state.decision
        : state.userInput,
}));
vi.mock("../../research/shell/OpenWorkspaces", () => ({ OpenWorkspaces: () => null }));
vi.mock("../../state/entities", () => ({
  useThreadShell: (ref: ScopedThreadRef | null) =>
    ref === null ? null : { title: `Thread ${ref.threadId}` },
  useProject: () => null,
  useProjects: () => [],
}));
vi.mock("../../state/environments", () => ({
  useEnvironment: (id: EnvironmentId) => ({ label: `Environment ${id}` }),
}));
vi.mock("../../state/server", () => ({
  serverEnvironment: { answerDecision: "decisionAnswer", targetedHandoff },
}));
vi.mock("../../hooks/useSettings", async () => {
  const { DEFAULT_CLIENT_SETTINGS } = await import("@ntpo/contracts/settings");
  return {
    useClientSettings: <T,>(select: (settings: typeof DEFAULT_CLIENT_SETTINGS) => T) =>
      select(DEFAULT_CLIENT_SETTINGS),
  };
});
// The handoff card answers through its own RPCs and has its own tests.
vi.mock("../chat/HandoffCard", () => ({
  HandoffCard: (props: { readonly handoff: { readonly title: string } }) => (
    <section aria-label={props.handoff.title}>{props.handoff.title}</section>
  ),
}));

import { DecisionInbox } from "./DecisionInbox";
import { TooltipProvider } from "../ui/tooltip";

const secondary = EnvironmentId.make("secondary");
const primary = EnvironmentId.make("primary");
function approval(
  id: string,
  environmentId = secondary,
  thread = "a",
  createdAt = "2026-10-01T00:00:00.000Z",
): Extract<DecisionItem, { kind: "approval" }> {
  const ref = { environmentId, threadId: ThreadId.make(thread) };
  return {
    id: JSON.stringify([environmentId, thread, id]),
    ref,
    routing: { routedTo: "person" },
    kind: "approval",
    createdAt,
    request: {
      requestId: RuntimeRequestId.make(id),
      requestKind: "command",
      createdAt,
      responseCapability: "live",
      detail: `Run command ${id}`,
      options: [
        { decision: "accept", label: "Approve" },
        { decision: "decline", label: "Decline" },
      ],
    },
  };
}
const a = approval("a");
const b = approval("b", primary, "b", "2026-10-02T00:00:00.000Z");
function question(
  responseCapability: "live" | "message" | "not_resumable",
): Extract<DecisionItem, { kind: "user_input" }> {
  return {
    ...a,
    kind: "user_input",
    request: {
      requestId: a.request.requestId,
      createdAt: a.createdAt,
      responseCapability,
      dismissible: false,
      questions: [
        {
          id: "approach",
          header: "Approach",
          question: "Which approach?",
          multiSelect: false,
          allowCustomAnswer: false,
          options: [
            { label: "Incremental", value: "stable-id", description: "One module at a time" },
          ],
        },
      ],
    },
  };
}
function makeRouter() {
  const rootRoute = createRootRoute({ component: Outlet });
  const decisions = createRoute({
    getParentRoute: () => rootRoute,
    path: "/decisions",
    validateSearch: (search): Partial<NonNullable<ReturnType<typeof readDecisionRequestTarget>>> =>
      readDecisionRequestTarget(search) ?? {},
    component: () => <DecisionInbox target={readDecisionRequestTarget(decisions.useSearch())} />,
  });
  const thread = createRoute({
    getParentRoute: () => rootRoute,
    path: "/$environmentId/$threadId",
    component: () => <p>Opened thread</p>,
  });
  const bot = createRoute({
    getParentRoute: () => rootRoute,
    path: "/bot",
    validateSearch: (search) => search,
    component: () => <p>Opened Bot task</p>,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([decisions, thread, bot]),
    history: createMemoryHistory({ initialEntries: ["/decisions"] }),
    defaultPendingMinMs: 0,
  });
}
let root: Root;
let router: ReturnType<typeof makeRouter>;
let container: HTMLDivElement;
function write(items: readonly DecisionItem[], diagnostics: Partial<Omit<Snapshot, "items">> = {}) {
  // Every fixture thread is live unless the test marks it loading or failed, so a
  // request missing from items counts as answered.
  const unresolved = [
    ...(diagnostics.loadingRefs ?? []),
    ...(diagnostics.errors ?? []).map(({ ref }) => ref),
  ];
  state.registry!.set(state.snapshot!, {
    items,
    authoritativeRefs: [a.ref, b.ref, ...items.map((item) => item.ref)].filter(
      (ref) =>
        !unresolved.some(
          (other) => other.environmentId === ref.environmentId && other.threadId === ref.threadId,
        ),
    ),
    loadingRefs: [],
    errors: [],
    isLoading: false,
    ...diagnostics,
  });
}
async function mount(
  items: readonly DecisionItem[] = [a, b],
  diagnostics: Partial<Omit<Snapshot, "items">> = {},
  locale: "en" | "zh" = "en",
) {
  write(items, diagnostics);
  await act(async () => {
    await router.load();
    root.render(
      <RegistryContext.Provider value={state.registry!}>
        <TooltipProvider>
          <GTProvider locale={locale} translations={{ en: {}, zh: chinese }}>
            <RouterProvider router={router} />
          </GTProvider>
        </TooltipProvider>
      </RegistryContext.Provider>,
    );
  });
}
function button(label: string) {
  const result = [...container.querySelectorAll("button")].find(
    (entry) => (entry.textContent?.trim() || entry.getAttribute("aria-label")) === label,
  );
  if (!result) throw new Error(`Missing button: ${label}`);
  return result;
}
async function click(label: string) {
  await act(async () => button(label).click());
}
function link(label: string) {
  const result = [...container.querySelectorAll("a")].find(
    (entry) => entry.textContent?.trim() === label,
  );
  if (!result) throw new Error(`Missing link: ${label}`);
  return result;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  state.registry = AtomRegistry.make();
  state.registry.set(state.grants!, new Set([primary, secondary]));
  state.approval.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.userInput.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.decision.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.research.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  router = makeRouter();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  state.registry?.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("localizes file approvals while preserving provider prompts, custom choices and the submitted decision", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-14T12:00:00.000Z"));
  const file = approval("edit", primary, "review", "2026-10-14T11:55:00.000Z");
  const item = {
    ...file,
    request: {
      ...file.request,
      requestKind: "file-change" as const,
      fullAccessOverride: "ask_rule" as const,
      detail: "Changed files",
    },
  };
  await mount([item], {}, "zh");
  expect(container.querySelector("h1")?.textContent).toBe("决策");
  expect(container.querySelector("time")?.textContent).toBe(
    new Intl.RelativeTimeFormat("zh").format(-5, "minute"),
  );
  expect(container.querySelector("[aria-live=polite]")?.textContent).toBe("1 项决策待处理");
  expect(container.querySelector("[data-approval-detail]")?.textContent).toBe("已更改的文件");
  expect(container.textContent).toContain("文件更改审批");
  expect(button("为什么还需要我审批？").disabled).toBe(false);
  expect(button("批准").disabled).toBe(false);
  const detail = "Update src/Approve.ts";
  await act(async () =>
    write([
      {
        ...item,
        request: {
          ...item.request,
          detail,
          options: [{ decision: "accept", label: "Allow only src/Approve.ts" }],
        },
      },
    ]),
  );
  expect(container.querySelector("[data-approval-detail]")?.textContent).toBe(detail);
  await click("Allow only src/Approve.ts");
  expect(state.approval).toHaveBeenCalledWith(
    expect.objectContaining({
      input: expect.objectContaining({ requestId: item.request.requestId, decision: "accept" }),
    }),
  );
});

it("never calls partial loading or detail failures all caught up", async () => {
  await mount([], { isLoading: true, loadingRefs: [a.ref] });
  expect(container.textContent).toContain("Loading decisions…");
  expect(container.textContent).not.toContain("All caught up");
  await act(async () => write([a], { isLoading: true, loadingRefs: [b.ref] }));
  expect(container.textContent).toContain("1 loaded so far");
  expect(button("Approve").disabled).toBe(false);
  await act(async () => write([], { errors: [{ ref: b.ref, message: "Offline" }] }));
  expect(container.textContent).toContain("Some decisions could not be loaded.");
  expect(container.textContent).not.toContain("All caught up");
  expect(link("Open affected thread").getAttribute("href")).toBe("/primary/b");
  await act(async () => write([]));
  expect(container.textContent).toContain(
    "All caught up. No pending thread requests on connected environments.",
  );
});

it("counts actual requests rather than provisional flagged threads", async () => {
  await mount([a, approval("second", secondary, "a", "2026-10-01T01:00:00.000Z"), b]);
  expect(container.textContent).toContain("3 decisions waiting");
  await click("Skip");
  expect(container.textContent).toContain("Run command second");
  expect(container.textContent).not.toContain("Run command a");
  expect(state.approval).not.toHaveBeenCalled();
});

it("blocks cached requests during loading/error but allows an unrelated authoritative destination", async () => {
  await mount([a, b], { isLoading: true, loadingRefs: [a.ref] });
  expect(container.textContent).toContain("Wait for this thread to reconnect before answering.");
  await click("Approve");
  expect(state.approval).not.toHaveBeenCalled();
  await act(async () => write([a, b], { errors: [{ ref: a.ref, message: "Offline" }] }));
  expect(button("Approve").disabled).toBe(true);
  await click("Skip");
  expect(button("Approve").disabled).toBe(false);
  await click("Approve");
  expect(state.approval).toHaveBeenCalledExactlyOnceWith({
    environmentId: primary,
    input: { threadId: b.ref.threadId, requestId: b.request.requestId, decision: "accept" },
  });
  await act(async () => write([a]));
  expect(button("Approve").disabled).toBe(false);
  expect(container.textContent).not.toContain("Wait for this thread to reconnect");
});

it("rechecks diagnostics at click time before a stale enabled control can dispatch", async () => {
  await mount();
  const enabled = button("Approve");
  await act(async () => {
    write([a, b], { errors: [{ ref: a.ref, message: "Offline" }] });
    enabled.click();
  });
  expect(state.approval).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Wait for this thread to reconnect before answering.");
});

it("uses the destination grant and keeps navigation usable", async () => {
  state.registry!.set(state.grants!, new Set([primary]));
  await mount();
  expect(container.textContent).toContain("This connection cannot answer decisions.");
  expect(button("Approve").disabled).toBe(true);
  await click("Approve");
  expect(state.approval).not.toHaveBeenCalled();
  expect(link("Go to thread").getAttribute("href")).toBe("/secondary/a");
  await act(async () => state.registry!.set(state.grants!, new Set([primary, secondary])));
  expect(button("Approve").disabled).toBe(false);
  const enabled = button("Approve");
  await act(async () => {
    state.registry!.set(state.grants!, new Set([primary]));
    enabled.click();
  });
  expect(state.approval).not.toHaveBeenCalled();
  await act(async () => state.registry!.set(state.grants!, new Set([primary, secondary])));
  await click("Approve");
  expect(state.approval).toHaveBeenCalledExactlyOnceWith({
    environmentId: secondary,
    input: { threadId: a.ref.threadId, requestId: a.request.requestId, decision: "accept" },
  });
});

it("keeps success locked until projection removal and renders failures without losing the card", async () => {
  let finish: (receipt: Receipt) => void = () => {
    throw new Error("Receipt not started");
  };
  state.approval.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await mount();
  await click("Approve");
  expect(container.textContent).toContain("Sending answer…");
  expect(button("Approve").disabled).toBe(true);
  expect(button("Skip").disabled).toBe(true);
  await act(async () => finish(AsyncResult.failure(Cause.fail(new Error("Try again")))));
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("Try again");
  expect(button("Approve").disabled).toBe(false);
  await click("Approve");
  expect(container.textContent).toContain("Answer sent. Waiting for the thread to update…");
  expect(container.textContent).toContain("Run command a");
  expect(button("Skip").disabled).toBe(true);
  await act(async () => write([b]));
  expect(container.textContent).toContain("Run command b");
  expect(container.textContent).not.toContain("Try again");
});

it("does not answer dead provider requests but accepts message-mode questions", async () => {
  await mount([{ ...a, request: { ...a.request, responseCapability: "not_resumable" } }]);
  await click("Approve");
  expect(state.approval).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Provider process is gone");
  expect(link("Go to thread").getAttribute("href")).toBe("/secondary/a");
  await act(async () => write([question("not_resumable")]));
  expect(button("Submit answer").disabled).toBe(true);
  expect(
    [...container.querySelectorAll("button")].find((entry) =>
      entry.textContent?.includes("Incremental"),
    )?.disabled,
  ).toBe(true);
  expect(state.userInput).not.toHaveBeenCalled();
  await act(async () => write([question("message")]));
  const option = [...container.querySelectorAll("button")].find((entry) =>
    entry.textContent?.includes("Incremental"),
  );
  if (!option) throw new Error("Missing question option");
  await act(async () => option.click());
  await click("Submit answer");
  expect(state.userInput).toHaveBeenCalledExactlyOnceWith({
    environmentId: secondary,
    input: {
      threadId: a.ref.threadId,
      requestId: a.request.requestId,
      answers: { approach: "stable-id" },
    },
  });
});

it.each([
  ["2026-10-14T12:00:00.000Z", "Just now"],
  ["2026-10-14T11:55:00.000Z", "5 minutes ago"],
  ["2026-10-14T10:00:00.000Z", "2 hours ago"],
  ["2026-10-12T12:00:00.000Z", "2 days ago"],
  ["2026-10-15T12:00:00.000Z", "Just now"],
  ["invalid", "Unknown age"],
])("renders coarse age for %s without an interval", async (timestamp, expected) => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-14T12:00:00.000Z"));
  const interval = vi.spyOn(globalThis, "setInterval");
  await mount([approval("age", secondary, "a", timestamp)]);
  expect(container.querySelector("time")?.textContent).toBe(expected);
  expect(container.querySelector("time")?.getAttribute("datetime")).toBe(timestamp);
  expect(interval).not.toHaveBeenCalled();
});

it("opens the exact environment/thread route from a disabled card", async () => {
  state.registry!.set(state.grants!, new Set());
  await mount([a]);
  await act(async () => {
    link("Go to thread").click();
    await router.load();
  });
  expect(router.state.location.pathname).toBe("/secondary/a");
  expect(container.textContent).toContain("Opened thread");
  expect(state.approval).not.toHaveBeenCalled();
});

it("a remote approval target never chooses a request with the same id on another thread or host", async () => {
  const requested = approval("same", secondary, "second");
  const otherHost = approval("same", primary, "second");
  const otherThread = approval("same", secondary, "first");
  write([otherHost, otherThread, requested]);
  const targetedRouter = makeRouter();
  await targetedRouter.navigate({
    to: "/decisions",
    search: { ...requested.ref, requestId: requested.request.requestId },
  });
  // Use the router that recognizes the Decisions search parameters.
  await using screen = await render(
    <RegistryContext.Provider value={state.registry!}>
      <TooltipProvider>
        <RouterProvider router={targetedRouter} />
      </TooltipProvider>
    </RegistryContext.Provider>,
    { router: false },
  );
  await act(async () => screen.getByRole("button", { name: "Approve", exact: true }).click());
  expect(state.approval).toHaveBeenCalledExactlyOnceWith({
    environmentId: secondary,
    input: { threadId: "second", requestId: "same", decision: "accept" },
  });
  await act(async () => write([otherHost, otherThread]));
  await expect.element(screen.getByText(/This request is no longer pending/)).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Approve", exact: true }))
    .not.toBeInTheDocument();
});

it.each(["open", "missing", "declined"] as const)(
  "reads the oldest handoff by id and follows the alert's task if it cleared (%s)",
  async (stateOfHandoff) => {
    using _locale = researchLocaleScope("en");
    const createdAt = DateTime.makeUnsafe("2026-10-01T00:00:00.000Z");
    const ref =
      stateOfHandoff === "declined"
        ? { ...a.ref, threadId: ThreadId.make("ntpo-bot-session:shared") }
        : a.ref;
    const handoff: Handoff = {
      handoffId: TurnItemId.make("oldest"),
      kind: "approval",
      title: "Approve the oldest handoff",
      reason: "The worker needs permission to continue.",
      requestedBy: {
        threadId: ref.threadId,
        providerInstanceId: ProviderInstanceId.make("codex"),
        path: "agent",
      },
      target: { environmentId: a.ref.environmentId, path: "ssh.runtime_update" },
      dedupeKey: "oldest",
      state: "pending",
      expiresAt: null,
      createdAt,
      actor: { type: "server" },
    };
    write(
      Array.from({ length: 200 }, (_, i): DecisionItem => {
        const id = "newer-" + i;
        return {
          id: JSON.stringify(["handoff", a.ref.environmentId, id]),
          ref: a.ref,
          createdAt: DateTime.formatIso(DateTime.add(createdAt, { seconds: i + 1 })),
          routing: { routedTo: "person" },
          kind: "handoff",
          handoff: { ...handoff, handoffId: TurnItemId.make(id), title: "Newer handoff" },
        };
      }),
      { feedEnvironments: [a.ref.environmentId] },
    );
    targetedHandoff.mockImplementation(
      ({
        environmentId,
        input,
      }: {
        environmentId: EnvironmentId;
        input: OrchestrationV2GetTurnItemInput;
      }) => {
        const found =
          stateOfHandoff !== "missing" &&
          environmentId === ref.environmentId &&
          input.threadId === ref.threadId &&
          input.itemId === handoff.handoffId;
        const item: OrchestrationV2GetTurnItemResult["item"] = found
          ? {
              type: "human_handoff",
              threadId: input.threadId,
              id: input.itemId,
              handoff: stateOfHandoff === "declined" ? { ...handoff, state: "declined" } : handoff,
              runId: null,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: 1,
              status: stateOfHandoff === "declined" ? "completed" : "waiting",
              title: null,
              startedAt: createdAt,
              updatedAt: createdAt,
              completedAt: null,
            }
          : null;
        return Atom.make(AsyncResult.success({ item }));
      },
    );
    const targetedRouter = makeRouter();
    const taskId = ChannelTaskId.make("task:a");
    const search = botAttentionDecisionSearch(
      { ...ref, requestId: RuntimeRequestId.make(handoff.handoffId), requestKind: "handoff" },
      { environmentId: primary, botId: BotId.make("main"), taskId },
      { originAddress: { kind: "ntpo" } } as ChannelTask,
    );
    await targetedRouter.navigate({ to: "/decisions", search });
    // Use the router that handles the Decisions target and originating task.
    await using screen = await render(
      <RegistryContext.Provider value={state.registry!}>
        <TooltipProvider>
          <RouterProvider router={targetedRouter} />
        </TooltipProvider>
      </RegistryContext.Provider>,
      { router: false },
    );
    if (stateOfHandoff === "open") {
      await expect.element(screen.getByRole("region", { name: handoff.title })).toBeVisible();
      await expect
        .element(screen.getByRole("note").getByText("Unverified", { exact: true }))
        .toBeVisible();
    } else {
      await expect.element(screen.getByText("Opened Bot task")).toBeVisible();
      expect(targetedRouter.state.location.search).toMatchObject({
        task: taskId,
        attentionEnvironment: primary,
      });
    }
  },
);

function durable(recommended: string | null): Extract<DecisionItem, { kind: "decision" }> {
  return {
    id: JSON.stringify(["decision", primary, "decision:1"]),
    ref: b.ref,
    routing: { routedTo: "person" },
    kind: "decision",
    createdAt: b.createdAt,
    decision: {
      id: "decision:1",
      source: "decision",
      from: { threadId: b.ref.threadId },
      title: "Which database?",
      context: "",
      options: [
        { id: "sqlite", label: "SQLite", consequence: "No new server" },
        { id: "pg", label: "Postgres", consequence: "Needs a server" },
      ],
      recommended,
      requiredProfile: "default",
      expiresAt: null,
      status: "open",
      answer: null,
      answeredBy: null,
      createdAt: b.createdAt,
      updatedAt: b.createdAt,
      humanRequired: false,
    },
  };
}

it("sends a durable decision's recommended option without a typed reason", async () => {
  await mount([durable("sqlite")], { feedEnvironments: [primary] });
  expect(button("SQLite (recommended)").getAttribute("aria-checked")).toBe("true");
  expect(button("Submit decision").disabled).toBe(false);
  await click("Submit decision");
  expect(state.decision).toHaveBeenCalledExactlyOnceWith({
    environmentId: primary,
    input: { id: "decision:1", optionId: "sqlite", reason: "Chose SQLite." },
  });
});

it("needs a choice when nothing is recommended, then sends the chosen option", async () => {
  await mount([durable(null)], { feedEnvironments: [primary] });
  expect(button("Submit decision").disabled).toBe(true);
  expect(container.querySelector("textarea")).toBeNull();
  await click("Postgres");
  await click("Submit decision");
  expect(state.decision).toHaveBeenCalledExactlyOnceWith({
    environmentId: primary,
    input: { id: "decision:1", optionId: "pg", reason: "Chose Postgres." },
  });
});

function researchGate(verdict: "conflict" | "unverified", item: { readonly ref: ScopedThreadRef }) {
  const threadId = item.ref.threadId;
  let check = gateCheckFixture(
    verdict === "conflict" ? { threadId } : { threadId, verdict, findings: [] },
  );
  const fake = createFakeResearch({
    threadContext: (input) =>
      input.threadId === threadId
        ? ok(threadContextFixture({ threadId }))
        : { ok: false, failure: { kind: "unavailable", message: "other thread" } },
    approvalGateGet: () => ok(check),
    compassGet: () => ok(compassFixture()),
    gateOverrideRequest: () => {
      check = gateCheckFixture({
        threadId,
        state: "awaiting_second_confirmation",
        confirmationId: "rconfirm_inbox",
        overrideRequestedAt: "2026-12-05T03:00:00.000Z",
      });
      return ok(check);
    },
    gateOverrideConfirm: (input) => {
      check = gateCheckFixture({
        threadId,
        state: "overridden",
        confirmationId: "rconfirm_inbox",
        override: { confirmedAt: "2026-12-05T03:01:00.000Z", reason: input.reason },
      });
      return ok(check);
    },
  });
  state.research.set(item.ref.environmentId, fake.calls);
  return fake;
}

async function renderInbox(items: readonly DecisionItem[]) {
  write(items);
  return render(
    <RegistryContext.Provider value={state.registry!}>
      <TooltipProvider>
        <DecisionInbox />
      </TooltipProvider>
    </RegistryContext.Provider>,
  );
}

it("labels an unverified inbox approval 미확인 from its own environment and thread, leaving Approve usable", async () => {
  using _locale = researchLocaleScope("ko");
  const item = approval("gate-unverified", secondary, "a");
  const fake = researchGate("unverified", item);
  await using screen = await renderInbox([item]);
  await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("미확인");
  await expect.element(screen.getByText("1 허용 · 2 거절")).toBeVisible();
  expect(fake.inputsOf("approvalGateGet")).toEqual([
    { projectId: PROJECT_ID, threadId: item.ref.threadId, requestId: item.request.requestId },
  ]);
  const approve = screen.getByRole("button", { name: "Approve", exact: true });
  await expect.element(approve).toBeEnabled();
  await userEvent.click(approve);
  expect(state.approval).toHaveBeenCalledExactlyOnceWith({
    environmentId: secondary,
    input: { threadId: item.ref.threadId, requestId: item.request.requestId, decision: "accept" },
  });
});

it("keeps inbox Approve disabled on a gate conflict while Decline still answers", async () => {
  using _locale = researchLocaleScope("ko");
  const item = approval("gate-conflict", primary, "b");
  researchGate("conflict", item);
  await using screen = await renderInbox([item]);
  await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("충돌");
  await expect
    .element(screen.getByText("충돌이 있어 허용이 잠겨 있어요. 거절은 언제든 할 수 있어요."))
    .toBeVisible();
  await expect.element(screen.getByTestId("gate-allow")).not.toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Decline", exact: true }));
  expect(state.approval).toHaveBeenCalledExactlyOnceWith({
    environmentId: primary,
    input: { threadId: item.ref.threadId, requestId: item.request.requestId, decision: "decline" },
  });
});

it("unlocks inbox Approve only after the two-step override with a trimmed reason of at most 2000 characters", async () => {
  using _locale = researchLocaleScope("ko");
  const item = approval("gate-override", secondary, "a");
  const fake = researchGate("conflict", item);
  await using screen = await renderInbox([item]);
  const approve = screen.getByRole("button", { name: "Approve", exact: true });
  await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("충돌");
  await expect.element(approve).toBeDisabled();

  await userEvent.click(screen.getByRole("button", { name: "충돌을 알고도 허용하기" }));
  await expect.element(approve).toBeDisabled();
  const confirm = screen.getByRole("button", { name: "이유를 남기고 허용 잠금 풀기" });
  const reason = screen.getByRole("textbox", { name: "허용 이유" });
  await userEvent.fill(reason, "   ");
  await userEvent.click(confirm);
  await expect.element(screen.getByRole("alert")).toHaveTextContent("이유를 적어 주세요.");
  await userEvent.fill(reason, "x".repeat(2001));
  await userEvent.click(confirm);
  await expect.element(screen.getByRole("alert")).toHaveTextContent("이유는 2000자까지예요.");
  expect(fake.inputsOf("gateOverrideConfirm")).toEqual([]);
  await expect.element(approve).toBeDisabled();

  await userEvent.fill(reason, "  별도 비교 실험  ");
  await userEvent.click(confirm);
  await expect.element(approve).toBeEnabled();
  expect(fake.inputsOf("gateOverrideConfirm")).toEqual([
    {
      checkId: "rgate_one",
      approval: {
        projectId: PROJECT_ID,
        threadId: item.ref.threadId,
        requestId: item.request.requestId,
      },
      confirmationId: "rconfirm_inbox",
      reason: "별도 비교 실험",
    },
  ]);
  await userEvent.click(approve);
  expect(state.approval).toHaveBeenCalledExactlyOnceWith({
    environmentId: secondary,
    input: { threadId: item.ref.threadId, requestId: item.request.requestId, decision: "accept" },
  });
});

it("keeps inbox Approve and key 1 disabled until the gate verdict arrives, including after a failed check", async () => {
  using _locale = researchLocaleScope("ko");
  const item = approval("gate-pending", secondary, "a");
  const context = deferred<ResearchResult<ResearchThreadContext>>();
  let gateResult: ResearchResult<ResearchGateCheck | null> = fails({
    kind: "unavailable",
    message: "gate offline",
  });
  state.research.set(
    secondary,
    createFakeResearch({
      threadContext: () => context.promise,
      approvalGateGet: () => gateResult,
      compassGet: () => ok(compassFixture()),
    }).calls,
  );
  await using screen = await renderInbox([item]);
  const approve = screen.getByRole("button", { name: "Approve", exact: true });
  const decline = screen.getByRole("button", { name: "Decline", exact: true });
  await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("불러오는 중…");
  await expect.element(approve).toBeDisabled();
  await expect.element(decline).toBeEnabled();
  decline.element().focus();
  await userEvent.keyboard("1");
  expect(state.approval).not.toHaveBeenCalled();

  context.resolve(ok(threadContextFixture({ threadId: item.ref.threadId })));
  await expect.element(screen.getByText("서버 메시지: gate offline")).toBeVisible();
  await expect.element(approve).toBeDisabled();
  await expect.element(decline).toBeEnabled();

  gateResult = ok(null);
  await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("미확인");
  await expect.element(approve).toBeEnabled();
  await userEvent.click(approve);
  expect(state.approval).toHaveBeenCalledExactlyOnceWith({
    environmentId: secondary,
    input: { threadId: item.ref.threadId, requestId: item.request.requestId, decision: "accept" },
  });
});

it("keeps another environment's Approve and key 1 locked through its own pending and failed lookup when the same request id was allowed elsewhere", async () => {
  using _locale = researchLocaleScope("ko");
  const first = approval("req-1", primary, "t1");
  const second = approval("req-1", secondary, "t2");
  researchGate("unverified", first);
  const pending = deferred<ResearchResult<ResearchThreadContext>>();
  let contextLookups = 0;
  state.research.set(
    secondary,
    createFakeResearch({
      threadContext: () => {
        contextLookups += 1;
        return contextLookups === 1
          ? pending.promise
          : ok(threadContextFixture({ threadId: second.ref.threadId }));
      },
      approvalGateGet: () =>
        ok(
          gateCheckFixture({ threadId: second.ref.threadId, verdict: "unverified", findings: [] }),
        ),
      compassGet: () => ok(compassFixture()),
    }).calls,
  );
  const undelivered: Receipt = AsyncResult.failure(Cause.fail(new Error("Decline not delivered")));
  state.approval.mockResolvedValueOnce(undelivered).mockResolvedValueOnce(undelivered);
  const response = (decision: "accept" | "decline") => ({
    environmentId: secondary,
    input: { threadId: second.ref.threadId, requestId: second.request.requestId, decision },
  });
  await using screen = await renderInbox([first]);
  const approve = screen.getByRole("button", { name: "Approve", exact: true });
  const decline = screen.getByRole("button", { name: "Decline", exact: true });
  await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("미확인");
  await expect.element(approve).toBeEnabled();

  await act(async () => write([second]));
  await expect.element(screen.getByText("Run command req-1")).toBeVisible();
  await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("불러오는 중…");
  await expect.element(approve).toBeDisabled();
  await expect.element(decline).toBeEnabled();
  decline.element().focus();
  await userEvent.keyboard("1");
  expect(state.approval).not.toHaveBeenCalled();
  await userEvent.keyboard("2");
  expect(state.approval).toHaveBeenCalledExactlyOnceWith(response("decline"));
  await expect.element(screen.getByText("Decline not delivered")).toBeVisible();

  pending.resolve(fails({ kind: "unavailable", message: "remote context unavailable" }));
  await expect.element(screen.getByText(/remote context unavailable/)).toBeVisible();
  await expect.element(approve).toBeDisabled();
  await expect.element(decline).toBeEnabled();
  decline.element().focus();
  await userEvent.keyboard("1");
  expect(state.approval).toHaveBeenCalledTimes(1);
  await userEvent.keyboard("2");
  expect(state.approval).toHaveBeenCalledTimes(2);
  expect(state.approval).toHaveBeenLastCalledWith(response("decline"));

  await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("미확인");
  await expect.element(approve).toBeEnabled();
  await userEvent.click(approve);
  expect(state.approval).toHaveBeenCalledTimes(3);
  expect(state.approval).toHaveBeenLastCalledWith(response("accept"));
});
