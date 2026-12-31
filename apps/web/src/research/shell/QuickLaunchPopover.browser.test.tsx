import "~/index.css";
import { EnvironmentId } from "@ntpo/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { QuickLaunchPopover } from "./QuickLaunchPopover";

const state = vi.hoisted(() => ({
  newChat: vi.fn(),
  openServerChat: vi.fn(async () => true),
  environments: [
    { environmentId: "desk" as EnvironmentId, label: "이 기기", sshAliases: [] as string[] },
    { environmentId: "gpu-01" as EnvironmentId, label: "gpu-01", sshAliases: ["gpu-01"] },
    { environmentId: "bare" as EnvironmentId, label: "bare", sshAliases: ["bare"] },
  ],
}));

vi.mock("~/hooks/useOpenServerChat", () => ({
  useOpenServerChat: () => ({ openServerChat: state.openServerChat, opening: false }),
}));
vi.mock("~/state/server", async (original) =>
  (await import("~/components/connectedAgents.testkit")).serverStateWithAgents(
    await original<typeof import("~/state/server")>(),
    (id) =>
      id === "bare" ? [] : id === "desk" ? ["cursor"] : ["antigravity", "claudeAgent", "codex"],
  ),
);
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironmentId: () => EnvironmentId.make("desk"),
}));
vi.mock("~/state/fleet", async () => {
  const { Atom } = await import("effect/reactivity");
  return { fleetEnvironmentsAtom: Atom.make(state.environments) };
});

async function mountPopover() {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/",
        component: () => <QuickLaunchPopover onNewChat={state.newChat} />,
      }),
      createRoute({ getParentRoute: () => root, path: "/fleet", component: () => null }),
      createRoute({ getParentRoute: () => root, path: "/review", component: () => null }),
      createRoute({
        getParentRoute: () => root,
        path: "/settings/connections",
        component: () => null,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/settings/providers",
        component: () => <p>agent settings</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />, { router: false });
}

it("switches target server pills and launches Claude chat on the selected SSH server", async () => {
  using _locale = researchLocaleScope("ko");
  state.openServerChat.mockClear();
  await using screen = await mountPopover();

  await screen.getByRole("button", { name: "새로 열기" }).click();
  await expect.element(page.getByRole("button", { name: /Cursor/ })).toBeVisible();
  expect(page.getByRole("button", { name: /Claude/ }).query()).toBeNull();

  await page.getByRole("button", { name: "gpu-01", exact: true }).click();
  await expect.element(page.getByRole("button", { name: /Antigravity/ })).toBeVisible();
  await expect.element(page.getByRole("button", { name: /Codex/ })).toBeVisible();
  expect(page.getByRole("button", { name: /Cursor/ }).query()).toBeNull();
  await page.getByRole("button", { name: "gpu-01 Claude 대화 시작" }).click();

  expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
    environmentId: "gpu-01",
    driver: "claudeAgent",
  });
});

it("filters agent launch rows live with the search box", async () => {
  using _locale = researchLocaleScope("ko");
  await using screen = await mountPopover();

  await screen.getByRole("button", { name: "새로 열기" }).click();
  await page.getByRole("button", { name: "gpu-01", exact: true }).click();
  await page.getByRole("searchbox", { name: "서버와 에이전트 검색" }).fill("codex");

  await expect.element(page.getByRole("button", { name: /Codex/ })).toBeVisible();
  expect(page.getByRole("button", { name: /Claude/ }).query()).toBeNull();
  expect(page.getByRole("button", { name: /Antigravity/ }).query()).toBeNull();
});

it("finds Antigravity by its CLI name and starts it on the selected server", async () => {
  using _locale = researchLocaleScope("en");
  state.openServerChat.mockClear();
  await using screen = await mountPopover();

  await screen.getByRole("button", { name: "Open new" }).click();
  await page.getByRole("button", { name: "gpu-01", exact: true }).click();
  await page.getByRole("searchbox").fill("agy");
  await page.getByRole("button", { name: "Start Antigravity chat on gpu-01" }).click();
  expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
    environmentId: "gpu-01",
    driver: "antigravity",
  });
});

it("offers to connect an agent on a server that has none", async () => {
  using _locale = researchLocaleScope("ko");
  await using screen = await mountPopover();

  await screen.getByRole("button", { name: "새로 열기" }).click();
  await page.getByRole("button", { name: "bare", exact: true }).click();
  expect(page.getByRole("button", { name: /대화 시작/ }).query()).toBeNull();
  await page.getByRole("button", { name: "에이전트 연결", exact: true }).click();
  await expect.element(screen.getByText("agent settings")).toBeVisible();
});

it("starts a new chat with Enter and finds a server by name", async () => {
  using _locale = researchLocaleScope("ko");
  state.newChat.mockClear();
  state.openServerChat.mockClear();
  await using screen = await mountPopover();
  const trigger = screen.getByRole("button", { name: "새로 열기" });
  const search = page.getByRole("searchbox");

  await trigger.click();
  await expect.element(search).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(state.newChat).toHaveBeenCalledOnce();
  await expect.element(search).not.toBeInTheDocument();

  await trigger.click();
  await search.fill("gpu");
  await expect
    .element(page.getByRole("button", { name: "gpu-01", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "gpu-01 Codex 대화 시작" }).click();
  expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
    environmentId: "gpu-01",
    driver: "codex",
  });
});
