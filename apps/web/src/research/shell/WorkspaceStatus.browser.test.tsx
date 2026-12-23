import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { EnvironmentId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { captureBoard } from "./researchBoard.testkit";
import { WorkspaceStatus } from "./WorkspaceStatus";

const actions = vi.hoisted(() => ({
  devices: [
    { environmentId: "desk", label: "0-p18" },
    { environmentId: "other", label: "desktop-server-ext" },
  ],
  refresh: vi.fn(async (_input: unknown) => ({ _tag: "Success" })),
  open: vi.fn(async (_url: string) => {}),
}));
vi.mock("~/localApi", async (original) => ({
  ...(await original<typeof import("~/localApi")>()),
  ensureLocalApi: () => ({ shell: { openExternal: actions.open } }),
}));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: () => actions.refresh }));
vi.mock("~/state/server", async (original) => {
  const actual = await original<typeof import("~/state/server")>();
  const { Atom } = await import("effect/reactivity");
  const permission = Atom.make(true);
  const readOnly = Atom.make(false);
  const providers = Atom.make(
    ["codex", "claudeAgent", "extra", "opencode", "cursor", "cloud"].map((instanceId) => ({
      instanceId,
      driver: instanceId === "extra" ? "codex" : instanceId,
      installed: true,
      enabled: instanceId !== "cursor",
      auth: { status: instanceId === "cloud" ? "unauthenticated" : "authenticated" },
    })),
  );
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: () => providers,
      refreshProviders: { permissionAtom: (id: string) => (id === "desk" ? permission : readOnly) },
    },
  };
});
vi.mock("~/state/fleet", async (original) => ({
  ...(await original<typeof import("~/state/fleet")>()),
  useFleetSummary: () => ({
    machines: actions.devices,
  }),
}));
vi.mock("~/state/hostStatus", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const host = (pct: number) =>
    Atom.make(
      AsyncResult.success({
        hosts: [
          {
            host: null,
            reachability: "ok",
            metrics: {
              cpu: { percent: 0 },
              memory: {},
              quotas: [
                {
                  instanceId: "codex",
                  driver: "codex",
                  displayName: "Codex",
                  limits: {
                    checkedAt: new Date().toISOString(),
                    windows: [
                      { id: "week", kind: "weekly", label: "Weekly", usedPercent: 9 },
                      { id: "burst", kind: "session", label: "Session", usedPercent: 28 },
                      { id: "month", kind: "monthly", label: "Monthly", usedPercent: 33 },
                    ],
                  },
                },
                {
                  instanceId: "claudeAgent",
                  driver: "claudeAgent",
                  displayName: "Claude",
                  limits: pct
                    ? {
                        checkedAt: new Date().toISOString(),
                        windows: [
                          {
                            id: "week",
                            kind: "weekly",
                            label: "Weekly",
                            usedPercent: pct,
                            resetsAt: new Date(Date.now() + 86400000).toISOString(),
                          },
                        ],
                      }
                    : { windows: [], unavailable: { reason: "probeFailed" } },
                },
                {
                  instanceId: "extra",
                  driver: "codex",
                  displayName: "Codex · Pro",
                  limits: {
                    checkedAt: new Date().toISOString(),
                    windows: [],
                    unavailable: { reason: "unsupported" },
                    externalUsage: {
                      label: "ChatGPT usage",
                      url: "https://chatgpt.com/#settings/Usage",
                    },
                  },
                },
                {
                  instanceId: "opencode",
                  driver: "opencode",
                  displayName: "OpenCode",
                  limits: {
                    checkedAt: new Date().toISOString(),
                    windows: [],
                    unavailable: { reason: "unsupported" },
                    externalUsage: {
                      label: "Console",
                      url: "https://opencode.ai.untrusted.example/",
                    },
                  },
                },
                {
                  instanceId: "cursor",
                  driver: "cursor",
                  displayName: "Cursor",
                  limits: {
                    checkedAt: new Date().toISOString(),
                    windows: [{ id: "week", kind: "weekly", label: "Weekly", usedPercent: 93 }],
                  },
                },
              ],
              providers: [
                {
                  instanceId: "cloud",
                  driver: "claudeCloud",
                  displayName: "Claude Cloud",
                  enabled: true,
                },
                { instanceId: "cursor", driver: "cursor", displayName: "Cursor", enabled: false },
              ],
            },
          },
        ],
      }),
    );
  const desk = host(89),
    other = host(0);
  return {
    HOST_STATUS_REFRESH_MS: 15000,
    refreshHostStatus: vi.fn(),
    hostStatusAtom: (id: string) => (id === "desk" ? desk : other),
  };
});
async function openUsage() {
  await page.viewport(990, 670);
  const root = createRootRoute({
    component: () => (
      <div className="flex h-dvh flex-col justify-end bg-background">
        <WorkspaceStatus environmentId={EnvironmentId.make("desk")} />
      </div>
    ),
  });
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const screen = await render(<RouterProvider router={router} />);
  await screen.getByRole("button", { name: /사용량/ }).click();
  return { screen, router };
}
it("shows the only device as a label without a menu", async () => {
  using _locale = researchLocaleScope("ko");
  const other = actions.devices.pop()!;
  try {
    const view = await openUsage();
    await using _screen = view.screen;
    await expect.element(page.getByText("89%", { exact: true })).toBeVisible();
    await expect.element(page.getByRole("combobox")).not.toBeInTheDocument();
    await expect.element(page.getByRole("dialog").getByText("0-p18")).toBeVisible();
    await captureBoard("usage-single");
  } finally {
    actions.devices.push(other);
  }
});
it("opens usage locally, switches device and expands limits without navigating", async () => {
  using _locale = researchLocaleScope("ko");
  const { screen: rendered, router } = await openUsage();
  await using _screen = rendered;
  await expect.element(page.getByText("89%", { exact: true })).toBeVisible();
  await expect.element(page.getByText("9%", { exact: true })).toBeVisible();
  await expect.element(page.getByText("28%", { exact: true })).toBeVisible();
  await expect.element(page.getByText("33%", { exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByText(/93%/)).not.toBeInTheDocument();
  await expect.element(page.getByText("Cursor")).not.toBeInTheDocument();
  await expect.element(page.getByText("Claude Cloud")).not.toBeInTheDocument();
  await expect.element(page.getByText("한도 정보 없음")).toBeVisible();
  await page.getByRole("button", { name: /ChatGPT에서 확인/ }).click();
  expect(actions.open).toHaveBeenCalledWith("https://chatgpt.com/#settings/Usage");
  await captureBoard("usage-popup");
  document.documentElement.classList.add("dark");
  try {
    await captureBoard("usage-dark");
    await page.getByRole("combobox", { name: "기기 선택" }).click();
    await expect.element(page.getByRole("option", { name: "desktop-server-ext" })).toBeVisible();
    await captureBoard("usage-dark-devices");
    await userEvent.keyboard("{Escape}");
    await page.viewport(785, 520);
    await captureBoard("usage-narrow");
    await page.viewport(990, 670);
  } finally {
    document.documentElement.classList.remove("dark");
  }
  await page.getByRole("button", { name: /^Codex/, expanded: false }).click();
  await expect.element(page.getByText("33%", { exact: true })).toBeVisible();
  actions.refresh.mockResolvedValueOnce({ _tag: "Failure" });
  await page.getByRole("button", { name: "사용량 새로고침" }).click();
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("일부 계정의 사용량을 새로고침하지 못했어요.");
  await expect.element(page.getByText("28%", { exact: true })).toBeVisible();
  expect(actions.refresh).toHaveBeenCalledWith({
    environmentId: "desk",
    input: { instanceId: "codex" },
  });
  expect(actions.refresh).not.toHaveBeenCalledWith({
    environmentId: "desk",
    input: { instanceId: "cursor" },
  });
  await page.getByRole("button", { name: /^Claude/, expanded: false }).click();
  await expect.element(page.getByRole("button", { name: /^Claude/, expanded: true })).toBeVisible();
  const device = page.getByRole("combobox", { name: "기기 선택" });
  await device.click();
  await expect
    .element(page.getByRole("option", { name: "0-p18" }))
    .toHaveAttribute("aria-selected", "true");
  await captureBoard("usage-devices");
  await userEvent.keyboard("{Escape}");
  await expect.element(device).toBeVisible();
  await device.click();
  await page.getByRole("option", { name: "desktop-server-ext" }).click();
  await expect.element(device).toHaveTextContent("desktop-server-ext");
  await expect.element(page.getByText("확인 실패")).toBeVisible();
  await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
  actions.refresh.mockClear();
  await page.getByRole("button", { name: "사용량 새로고침" }).click();
  expect(actions.refresh).not.toHaveBeenCalled();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByText("계정 관리")).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/");
});
