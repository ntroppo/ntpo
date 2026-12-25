import "~/index.css";
import { buildFleet } from "@ntpo/client-runtime/state/fleet";
import { EnvironmentId } from "@ntpo/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { researchLocaleScope } from "~/research/harness.testkit";
import { presentFleetConnection } from "./fleetConnection";
import { FleetExperiments } from "./FleetExperiments";

const state = vi.hoisted(() => ({
  openServerChat: vi.fn(async () => true),
  hosts: [
    { environmentId: "gpu-01", label: "gpu-01", sshAliases: ["gpu-01"] },
  ],
}));

vi.mock("~/hooks/useOpenServerChat", () => ({
  useOpenServerChat: () => ({ openServerChat: state.openServerChat, opening: false }),
}));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useProjects: () => [],
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironmentId: () => EnvironmentId.make("gpu-01"),
}));
vi.mock("~/state/fleet", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    fleetPageEnvironmentsAtom: Atom.make(state.hosts),
    fleetEnvironmentsAtom: Atom.make(state.hosts),
    useFleetSummary: () => ({ machines: [] }),
  };
});
vi.mock("~/research/environmentClient", () => ({
  researchPermissionsAtom: vi.fn(),
  environmentResearchClient: () => ({ studyStateGet: vi.fn() }),
}));

it("surfaces Claude and Codex chat launchers as primary actions on connected servers", async () => {
  using _locale = researchLocaleScope("ko");
  state.openServerChat.mockClear();
  const snapshot = buildFleet({
    primaryEnvironmentId: EnvironmentId.make("gpu-01"),
    environments: state.hosts.map((h) => ({ ...h, environmentId: EnvironmentId.make(h.environmentId) })),
    shells: [],
    remote: [],
  });
  const connections = new Map(
    snapshot.machines.map((m) => [m.id, presentFleetConnection({ phase: "connected", error: null })]),
  );
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/fleet",
        component: () => (
          <FleetExperiments
            snapshot={snapshot}
            connections={connections}
            onManage={() => {}}
            onAddSsh={() => {}}
          />
        ),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/fleet"] }),
  });

  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const claudeBtn = screen.getByRole("button", { name: "gpu-01 Claude 대화 시작" });
  const codexBtn = screen.getByRole("button", { name: "gpu-01 Codex 대화 시작" });
  await expect.element(claudeBtn).toBeVisible();
  await expect.element(codexBtn).toBeVisible();

  await claudeBtn.click();
  expect(state.openServerChat).toHaveBeenCalledWith({
    environmentId: "gpu-01",
    driver: "claudeAgent",
  });

  await codexBtn.click();
  expect(state.openServerChat).toHaveBeenCalledWith({
    environmentId: "gpu-01",
    driver: "codex",
  });
});
