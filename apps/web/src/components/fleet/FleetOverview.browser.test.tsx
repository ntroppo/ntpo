import { registeredAliasesKey } from "~/state/registeredSshHosts";
import { RegistryProvider } from "@effect/atom-react";
import { EnvironmentId } from "@ntpo/contracts";
import { buildFleet } from "@ntpo/client-runtime/state/fleet";
import { GTProvider } from "gt-react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import korean from "~/i18n/translations/ko.json";
import { researchLocaleScope } from "~/research/harness.testkit";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { render } from "../../../test/render";
import { DeviceTerminalContext } from "./deviceTerminalTabs";
import { FleetPage } from "./FleetPage";
import { presentFleetConnection } from "./fleetConnection";

const noProjects: never[] = [];
const desk = EnvironmentId.make("desk");
const environments = [{ environmentId: desk, label: "studio-01", sshAliases: [] }];
const alias = "lab-worker-01";
const snapshot = buildFleet({ primaryEnvironmentId: desk, environments, shells: [], remote: [] });
const connections = new Map(
  snapshot.machines.map((m) => [m.id, presentFleetConnection({ phase: "connected", error: null })]),
);
vi.mock("~/state/fleet", async () => {
  const { Atom } = await import("effect/reactivity");
  const env = Atom.make(() => environments);
  return {
    fleetPageEnvironmentsAtom: env,
    fleetEnvironmentsAtom: env,
    useFleetSnapshot: () => ({
      snapshot,
      connections,
      currentMachineId: snapshot.machines[0]?.id,
      loading: false,
    }),
    useFleetCloudAgents: () => [],
  };
});
vi.mock("~/state/fleetHostMetrics", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    useFleetHostMetrics: () => new Map(),
    fleetHostReportsAtom: Atom.make(() => ({ reports: new Map(), sources: [] })),
  };
});
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironmentId: () => desk,
}));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useProjects: () => noProjects,
}));
vi.mock("../settings/ConnectionEnvironmentsSection", () => ({
  ConnectionEnvironmentsSection: () => null,
}));
vi.mock("./fleetConsoleTelemetry", async () => {
  const { Atom } = await import("effect/reactivity");
  const sampledAt = Date.parse("2026-12-19T14:03:43Z");
  const entry = {
    host: null,
    reachability: "ok",
    metrics: {
      sampledAt,
      cpuUtilization: 0.11,
      cpuCount: 20,
      platform: "linux",
      availableMemoryBytes: 88,
      totalMemoryBytes: 100,
      loadAvg: { oneMinute: 2.6, fiveMinutes: 2, fifteenMinutes: 1 },
      disk: null,
      threads: { running: 0, waiting: 0, queued: 0 },
      quotas: ["Claude", "Codex"].map((displayName, i) => ({
        displayName,
        instanceId: displayName,
        driver: i ? "codex" : "claudeAgent",
        limits: {
          checkedAt: sampledAt,
          windows: (i ? [20] : [74, 68]).map((usedPercent, j) => ({
            id: String(j),
            label: j ? "Session" : "Weekly",
            usedPercent,
          })),
        },
      })),
    },
  };
  return {
    fleetConsoleTelemetryAtom: Atom.make(() => ({
      reports: new Map([[desk, [entry]]]),
      history: new Map(),
      lastSeen: new Map(),
      loading: false,
      failed: [],
      pendingSince: new Map(),
      sampledAt,
      observedAt: sampledAt,
    })),
  };
});

it.each([1100, 390, 320])(
  "shows host readings alongside SSH tasks without opening a remote connection at %i px",
  async (width) => {
    using _locale = researchLocaleScope("ko");
    const open = vi.fn();
    const readTmux = vi.fn().mockResolvedValue({
      kind: "list",
      panes: ["train_02", "gpu", "bench_trial_123456", "dev", "dev"].map((name, i) => ({
        session: "$" + Math.min(i, 3),
        key: "$" + Math.min(i, 3) + "|1|23458|%" + (60 + i),
        name,
        window: i === 4 ? 1 : 0,
        index: 0,
        command: ["run_batch", "qsub", "ssh", "claude", "codex"][i],
        attached: i > 2 ? 2 : 0,
        dead: false,
        ...(i === 3
          ? { agentState: "working" as const, preview: "Running benchmark..." }
          : i === 4
            ? { agentState: "waiting_input" as const, preview: "Ready for next prompt." }
            : {}),
      })),
    });
    localStorage.setItem(registeredAliasesKey, JSON.stringify([alias]));
    const dark = document.documentElement.classList.contains("dark");
    vi.stubGlobal("desktopBridge", {
      discoverSshHosts: async () => [{ alias, source: "ssh-config" }],
      readTmux,
      openDeviceTerminal: vi.fn(),
      deviceTerminalAction: vi.fn(),
      onDeviceTerminal: vi.fn(),
    });
    try {
      await page.viewport(width, 900);
      document.documentElement.classList.toggle("dark", width === 1100);
      await using screen = await render(
        <RegistryProvider>
          <GTProvider locale="ko" translations={{ ko: korean }}>
            <DeviceTerminalContext
              value={{
                tabs: [],
                strip: [],
                activeId: undefined,
                open,
                closeTab: vi.fn(),
                disconnect: vi.fn(),
              }}
            >
              <FleetPage />
            </DeviceTerminalContext>
          </GTProvider>
        </RegistryProvider>,
      );
      const button = (name: string | RegExp) => screen.getByRole("button", { name });
      await expect
        .element(screen.getByRole("heading", { name: "서버 현황", level: 1 }))
        .toBeVisible();
      await expect.element(screen.getByRole("tablist", { name: "서버 현황" })).toBeVisible();
      const connect = button("기기 연결");
      await expect.element(connect).toBeVisible();
      await expect
        .element(screen.getByRole("region", { name: "사용량", exact: true }))
        .toBeVisible();
      await expect.element(screen.getByText("11%")).not.toBeInTheDocument();
      expect(readTmux).not.toHaveBeenCalled();
      await captureBoard("fleet-unconnected-" + width);
      await connect.click();
      await expect.element(button("dev SSH 요청 작성").first()).toBeVisible();
      await expect.element(screen.getByText("Ready for next prompt.").first()).toBeVisible();
      await captureBoard("fleet-after-" + width);
      if (width < 900) {
        await screen.getByRole("combobox", { name: "작업 필터" }).click();
        await page.getByRole("option", { name: "확인 필요 1" }).click();
      } else {
        await button("확인 필요 1").click();
      }
      await expect
        .element(screen.getByRole("region", { name: "studio-01" }))
        .not.toBeInTheDocument();
      await button("dev 터미널 열기").click();
      expect(open).toHaveBeenCalledWith(
        expect.objectContaining({
          target: expect.objectContaining({ alias, mode: "attach", pane: "$3|1|23458|%64" }),
        }),
      );
      expect(readTmux).toHaveBeenCalledExactlyOnceWith({ alias });
      await expect.element(screen.getByRole("tab", { name: "대화" })).not.toBeInTheDocument();
      await expect.element(screen.getByRole("tab", { name: "연결" })).not.toBeInTheDocument();
      await screen.getByRole("tab", { name: "장비 구성도" }).click();
      await expect
        .element(screen.getByRole("region", { name: "사용량", exact: true }))
        .toBeVisible();
      const graph = screen.getByRole("region", { name: "장비 구성도" });
      await expect
        .element(graph.getByRole("button", { name: alias + " 실험 중 1 작업 중 1 답변 대기 1" }))
        .toBeVisible();
      await expect.element(screen.getByText(/머신|작업이 없어요/)).not.toBeInTheDocument();
      await captureBoard("fleet-topology-" + width);
    } finally {
      document.documentElement.classList.toggle("dark", dark);
      localStorage.removeItem(registeredAliasesKey);
      vi.unstubAllGlobals();
    }
  },
);
