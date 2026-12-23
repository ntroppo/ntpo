import "~/index.css";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { getResearchLocale, setResearchLocale } from "../i18n";
import { setFixedTabHidden } from "./fixedTabs";
import { OpenWorkspaces } from "./OpenWorkspaces";

async function launch(path: string, closeReport = () => {}) {
  setFixedTabHidden("home", false);
  setFixedTabHidden("review", false);
  vi.stubGlobal("reviewBridge", { offline: true });
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/",
        component: () => <OpenWorkspaces home />,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/review",
        component: () => <OpenWorkspaces review />,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/review/$projectId",
        component: () => (
          <OpenWorkspaces
            review
            report={{ id: "p1", title: "속도 비교 검토", close: closeReport }}
          />
        ),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
    disableGlobalCatchBoundary: true,
  });
  const locale = getResearchLocale();
  setResearchLocale("ko");
  const screen = await render(<RouterProvider router={router} />, { router: false });
  return {
    ...screen,
    router,
    async [Symbol.asyncDispose]() {
      await screen[Symbol.asyncDispose]();
      setResearchLocale(locale);
      setFixedTabHidden("home", false);
      setFixedTabHidden("review", false);
      vi.unstubAllGlobals();
    },
  };
}

it("closes the New chat and Reports tabs, reopens them from the list, and falls back to New chat when nothing is left", async () => {
  await using screen = await launch("/review");
  const home = screen.getByRole("link", { name: "새 대화", exact: true });
  const review = screen.getByRole("link", { name: "보고서 목록", exact: true });
  await expect.element(review).toBeVisible();
  await screen.getByRole("button", { name: "탭 닫기 새 대화" }).click();
  await expect.element(home).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "탭 닫기 보고서" }).click();
  await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe("/"));
  await expect.element(home).toBeVisible();
  await expect.element(review).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "탭 닫기 새 대화" }).query()).toBeNull();
  await screen.getByRole("button", { name: "열린 작업 목록" }).click();
  await page.getByRole("menuitem", { name: "보고서" }).click();
  await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe("/review"));
  await expect.element(review).toBeVisible();
});

it("keeps the archive and open report in separate tabs when switching back and forth", async () => {
  const close = vi.fn();
  await using screen = await launch("/review/p1", close);
  const tab = screen.getByRole("link", { name: "속도 비교 검토" });
  await expect.element(tab).toBeVisible();
  await screen.getByRole("link", { name: "보고서 목록", exact: true }).click();
  await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe("/review"));
  await expect.element(tab).toHaveAttribute("data-workspace-link", "other");
  await tab.click();
  await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe("/review/p1"));
  await screen.getByRole("button", { name: "보고서 닫기" }).click();
  expect(close).toHaveBeenCalledOnce();
  await expect.element(tab).toBeVisible();
});
