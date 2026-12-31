import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, type ScopedThreadRef, ThreadId } from "@ntpo/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useParams,
} from "@tanstack/react-router";
import { type Atom, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { useComposerDraftStore } from "~/composerDraftStore";
import { render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { DesignCanvas, DesignColumn } from "./DesignWorkspace";
import { useDualPaneSplitStore } from "./dualPaneSplitStore";
import { OpenWorkspaces } from "./OpenWorkspaces";

const fixture = vi.hoisted(() => ({
  shells: [] as ReadonlyArray<Record<string, unknown>>,
  items: new Map<string, ReadonlyArray<unknown>>(),
  live: null as unknown,
  followed: new Set<string>(),
}));

vi.mock("~/state/threads", async (original) => {
  const { Atom } = await import("effect/reactivity");
  const actual = await original<typeof import("~/state/threads")>();
  const keyOf = (ref: ScopedThreadRef) => `${ref.environmentId}:${ref.threadId}`;
  const byKey = <A,>(read: (key: string) => A) => {
    const family = Atom.family((key: string) => Atom.make(() => read(key)));
    return (ref: ScopedThreadRef) => family(keyOf(ref));
  };
  const live = Atom.make("");
  fixture.live = live;
  return {
    ...actual,
    environmentThreadShells: {
      ...actual.environmentThreadShells,
      navigationThreadShellsAtom: Atom.make(() => fixture.shells),
      quietThreadShellAtom: byKey(
        (key) =>
          fixture.shells.find((shell) => `${shell.environmentId}:${shell.id}` === key) ?? null,
      ),
    },
    environmentThreadDetails: {
      ...actual.environmentThreadDetails,
      timelineVisibleTurnItemsAtom: byKey((key) => {
        fixture.followed.add(key);
        return fixture.items.get(key) ?? [];
      }),
      assistantMessageTextAtom: () => live,
      statusAtom: byKey(() => "live"),
      errorAtom: byKey(() => null),
    },
  };
});
vi.mock("~/state/fleet", async (original) => {
  const { Atom } = await import("effect/reactivity");
  return {
    ...(await original<typeof import("~/state/fleet")>()),
    fleetPageEnvironmentsAtom: Atom.make([
      { environmentId: "desk", label: "Desk", sshAliases: [] },
      { environmentId: "gpu", label: "GPU server", sshAliases: ["gpu"] },
    ]),
  };
});
vi.mock("~/state/fleetHostMetrics", async () => {
  const { Atom } = await import("effect/reactivity");
  return { fleetHostReportsAtom: Atom.make({ reports: new Map(), sources: [] }) };
});
vi.mock("~/components/fleet/fleetConsoleTelemetry", async () => {
  const { Atom } = await import("effect/reactivity");
  const gpu = {
    name: "GPU 0",
    utilizationPct: 92,
    memoryUsedMiB: 1024,
    memoryTotalMiB: 2048,
    temperatureC: 71,
  };
  const entry = {
    host: null,
    reachability: "ok",
    metrics: {
      sampledAt: 1,
      cpuUtilization: 0.1,
      cpuCount: 8,
      availableMemoryBytes: 1,
      totalMemoryBytes: 2,
      loadAvg: null,
      disk: null,
      threads: { running: 0, waiting: 0, queued: 0 },
      quotas: [],
      gpus: [gpu],
    },
  };
  return { fleetConsoleTelemetryAtom: Atom.make({ reports: new Map([["gpu", [entry]]]) }) };
});

const ref = (environment: string, thread: string) =>
  scopeThreadRef(EnvironmentId.make(environment), ThreadId.make(thread));
const MAIN = ref("desk", "main");
const TRAIN = ref("gpu", "train");
const EVAL = ref("gpu", "eval");

const shell = (thread: ScopedThreadRef, title: string, extra: Record<string, unknown> = {}) => ({
  environmentId: thread.environmentId,
  id: thread.threadId,
  projectId: "project",
  title,
  modelSelection: { instanceId: "claude", model: "claude-opus-5-5" },
  worktreePath: null,
  runtime: null,
  latestRun: null,
  goal: null,
  hasPendingApprovals: false,
  hasPendingUserInput: false,
  archivedAt: null,
  deletedAt: null,
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...extra,
});

const row = (thread: ScopedThreadRef, id: string, item: Record<string, unknown>) => ({
  position: 0,
  visibility: "local",
  sourceThreadId: thread.threadId,
  sourceItemId: id,
  item: { id, messageId: id, threadId: thread.threadId, attachments: [], ...item },
});

const chart = [
  "```ntpo-chart",
  JSON.stringify({
    type: "bar",
    title: "속도 비교",
    items: [
      { label: "기준", value: 10 },
      { label: "개선", value: 14 },
    ],
    actions: [{ label: "원인 찾기", prompt: "왜 빨라졌는지 알려 줘" }],
  }),
  "```",
].join("\n");

function setup() {
  useDualPaneSplitStore.setState(useDualPaneSplitStore.getInitialState(), true);
  useComposerDraftStore.getState().setPrompt(TRAIN, "");
  fixture.followed.clear();
  fixture.shells = [
    shell(MAIN, "메인 대화"),
    shell(TRAIN, "학습 대화", {
      runtime: { status: "running" },
      updatedAt: "2026-12-03T00:00:00.000Z",
    }),
    shell(EVAL, "평가 대화", { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }),
  ];
  fixture.items = new Map([
    [
      scopedThreadKey(TRAIN),
      [
        row(TRAIN, "ask", { type: "user_message", text: "학습 상태 알려 줘" }),
        row(TRAIN, "tool", { type: "reasoning", text: "숨은 생각", streaming: false }),
        row(TRAIN, "chart", { type: "assistant_message", text: chart, streaming: false }),
        row(TRAIN, "reply", { type: "assistant_message", text: "", streaming: true }),
      ],
    ],
    [
      scopedThreadKey(EVAL),
      [row(EVAL, "done", { type: "assistant_message", text: "평가가 끝났어요", streaming: false })],
    ],
  ]);
  return researchLocaleScope("ko");
}

async function launch(width = 1200) {
  await page.viewport(width, 800);
  let mounts = 0;
  const countMount = (node: HTMLElement | null) => {
    if (node) mounts += 1;
  };
  const Thread = () => {
    const params = useParams({ strict: false }) as { environmentId: string; threadId: string };
    return (
      <DesignColumn
        thread={ref(params.environmentId, params.threadId)}
        onRefine={() => {}}
        className="flex h-dvh min-w-0 flex-col"
      >
        <div className="flex h-10 shrink-0">
          <OpenWorkspaces />
        </div>
        <DesignCanvas>
          <main ref={countMount} className="min-w-0 flex-1">
            메인
          </main>
        </DesignCanvas>
      </DesignColumn>
    );
  };
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/$environmentId/$threadId",
        component: Thread,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/desk/main"] }),
    disableGlobalCatchBoundary: true,
  });
  const registry = AtomRegistry.make();
  const screen = await render(
    <RegistryContext value={registry}>
      <RouterProvider router={router} />
    </RegistryContext>,
    { router: false },
  );
  return {
    ...screen,
    router,
    mounts: () => mounts,
    stream: (text: string) => registry.set(fixture.live as Atom.Writable<string>, text),
    menu: screen.getByRole("button", { name: "열린 작업 목록" }),
    choose: async (name: string) => {
      await screen.getByRole("button", { name: "열린 작업 목록" }).click();
      await page.getByRole("menuitem", { name }).click();
    },
    pane: screen.getByRole("region", { name: "나란히 보는 대화" }),
    main: screen.getByRole("main"),
  };
}

const OPEN = "두 대화 나란히 보기";
const box = (element: Element) => element.getBoundingClientRect();

it("splits the canvas in half with the second server's load and live messages", async () => {
  using _locale = setup();
  await using screen = await launch();
  const { pane, main } = screen;
  await expect.element(pane).not.toBeInTheDocument();
  expect(fixture.followed.size).toBe(0);

  await screen.choose(OPEN);
  await expect.element(pane).toBeVisible();
  expect(Math.abs(box(pane.element()).width - box(main.element()).width)).toBeLessThanOrEqual(1);
  expect(box(main.element()).right).toBeLessThanOrEqual(box(pane.element()).left);
  expect(box(pane.element()).right).toBeLessThanOrEqual(window.innerWidth);
  expect(screen.mounts()).toBe(1);

  await expect.element(pane.getByRole("img", { name: "서버 연결됨" })).toBeVisible();
  await expect.element(pane.getByText("작업 중")).toBeVisible();
  await expect.element(pane.getByText("학습 상태 알려 줘")).toBeVisible();
  await expect.element(pane.getByText("숨은 생각")).not.toBeInTheDocument();
  await expect.element(pane.getByText("속도 비교")).toBeVisible();
  await expect
    .element(pane.getByRole("region", { name: "서버 상태" }))
    .toMatchTextContent(/GPU 92%/);
  await expect.element(pane.getByRole("textbox")).not.toBeInTheDocument();

  screen.stream("3번째 에폭이에요");
  await expect.element(pane.getByText("3번째 에폭이에요")).toBeVisible();
});

it("switches the second conversation from the server list", async () => {
  using _locale = setup();
  await using screen = await launch();
  await screen.choose(OPEN);
  await screen.pane.getByRole("combobox", { name: "나란히 볼 대화 고르기" }).click();
  await expect.element(page.getByText("GPU server").last()).toBeVisible();
  await expect.element(page.getByRole("option", { name: "메인 대화" })).not.toBeInTheDocument();
  await page.getByRole("option", { name: "평가 대화" }).click();
  await expect.element(screen.pane.getByText("평가가 끝났어요")).toBeVisible();
  await expect.element(screen.pane.getByText("학습 상태 알려 줘")).not.toBeInTheDocument();
  expect(screen.router.state.location.pathname).toBe("/desk/main");
});

it("moves the second conversation into the main pane and keeps the first beside it", async () => {
  using _locale = setup();
  await using screen = await launch();
  await screen.choose(OPEN);
  await screen.pane.getByRole("button", { name: "이 대화로 이동" }).click();
  await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe("/gpu/train"));
  expect(useDualPaneSplitStore.getState().secondaryThread).toEqual(MAIN);
  await expect.element(screen.pane.getByRole("combobox")).toMatchTextContent(/메인 대화/);
});

it("asks a chart's follow-up in the conversation the chart belongs to", async () => {
  using _locale = setup();
  await using screen = await launch();
  await screen.choose(OPEN);
  await screen.pane.getByRole("button", { name: "원인 찾기" }).click();
  await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe("/gpu/train"));
  expect(useComposerDraftStore.getState().getComposerDraft(TRAIN)?.prompt).toBe(
    "왜 빨라졌는지 알려 줘",
  );
});

it("points to the switcher when the main pane opens the same conversation", async () => {
  using _locale = setup();
  await using screen = await launch();
  await screen.choose(OPEN);
  await expect.element(screen.pane).toBeVisible();
  await screen.router.navigate({ to: "/$environmentId/$threadId", params: TRAIN });
  await expect.element(screen.pane.getByText(/왼쪽에 열려 있는 대화예요/)).toBeVisible();
  await expect
    .element(screen.pane.getByRole("button", { name: "이 대화로 이동" }))
    .not.toBeInTheDocument();
});

it("gives the whole canvas back to the chat on close", async () => {
  using _locale = setup();
  await using screen = await launch();
  await screen.choose(OPEN);
  await screen.pane.getByRole("button", { name: "분할 닫기" }).click();
  await expect.element(screen.pane).not.toBeInTheDocument();
  expect(box(screen.main.element()).width).toBe(window.innerWidth);
  expect(screen.mounts()).toBe(1);

  await screen.choose(OPEN);
  await expect.element(screen.pane).toBeVisible();
  await screen.choose("나란히 보기 끄기");
  await expect.element(screen.pane).not.toBeInTheDocument();
});

it("collapses to a notice without following the thread while the canvas is narrow", async () => {
  using _locale = setup();
  useDualPaneSplitStore.getState().openSplit(TRAIN);
  await using screen = await launch(390);
  const notice = screen.getByRole("region", { name: "분할 보기" });
  await expect.element(notice.getByText("창을 넓히면 나란히 볼 수 있어요.")).toBeVisible();
  await expect.element(screen.pane).not.toBeInTheDocument();
  expect(fixture.followed.size).toBe(0);
  const close = notice.getByRole("button", { name: "분할 닫기" });
  expect(box(close.element()).right).toBeLessThanOrEqual(390);
  expect(box(screen.main.element()).width).toBe(390);
  expect(box(screen.main.element()).top).toBeGreaterThanOrEqual(box(notice.element()).bottom);

  await page.viewport(1200, 800);
  await expect.element(screen.pane).toBeVisible();
  await expect.element(notice).not.toBeInTheDocument();
  await page.viewport(390, 800);
  await close.click();
  await expect.element(notice).not.toBeInTheDocument();
  expect(screen.mounts()).toBe(1);
});

it("offers no split without a second conversation", async () => {
  using _locale = setup();
  fixture.shells = fixture.shells.slice(0, 1);
  await using screen = await launch();
  await expect.element(screen.getByRole("button", { name: "새 대화", exact: true })).toBeVisible();
  await expect.element(screen.menu).not.toBeInTheDocument();
});
