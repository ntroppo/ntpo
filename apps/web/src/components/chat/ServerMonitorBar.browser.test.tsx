import "~/index.css";

import { RegistryProvider } from "@effect/atom-react";
import { EnvironmentId, type HostGpuMetric, type HostStatusEntry } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";

import { researchLocaleScope } from "~/research/harness.testkit";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { render, stubGlobal } from "../../../test/render";
import { DeviceTerminalContext } from "../fleet/deviceTerminalTabs";
import { ServerMonitorBar } from "./ServerMonitorBar";

const fixture = vi.hoisted(() => ({
  environments: [] as ReadonlyArray<{
    readonly environmentId: string;
    readonly label: string;
    readonly sshAliases: ReadonlyArray<string>;
  }>,
  reports: new Map<string, unknown>(),
}));

vi.mock("~/state/fleet", async () => {
  const { Atom } = await import("effect/reactivity");
  return { fleetPageEnvironmentsAtom: Atom.make(() => fixture.environments) };
});
vi.mock("~/state/fleetHostMetrics", async () => {
  const { Atom } = await import("effect/reactivity");
  return { fleetHostReportsAtom: Atom.make(() => ({ reports: fixture.reports, sources: [] })) };
});
vi.mock("~/state/environments", () => ({
  usePrimaryEnvironmentId: () => "desk",
  useEnvironmentProviders: () => new Map(),
}));
vi.mock("../fleet/fleetConsoleTelemetry", async () => {
  const { Atom } = await import("effect/reactivity");
  return { fleetConsoleTelemetryAtom: Atom.make(() => ({ reports: fixture.reports })) };
});

const desk = EnvironmentId.make("desk");
const server = EnvironmentId.make("server");
const GIB = 1024 ** 3;

const a100 = {
  name: "NVIDIA A100",
  utilizationPct: 92,
  memoryUsedMiB: 65_741,
  memoryTotalMiB: 81_920,
  temperatureC: 71,
};

function hostEntry(
  gpus: ReadonlyArray<HostGpuMetric> | undefined,
  overrides: Partial<HostStatusEntry> = {},
): HostStatusEntry {
  return {
    host: null,
    reachability: "ok",
    metrics: {
      sampledAt: 1,
      cpuUtilization: 0.12,
      cpuCount: 8,
      availableMemoryBytes: 12 * GIB,
      totalMemoryBytes: 16 * GIB,
      loadAvg: null,
      disk: null,
      threads: { running: 0, waiting: 0, queued: 0 },
      quotas: [],
      ...(gpus ? { gpus } : {}),
    },
    ...overrides,
  };
}

function setup(reports: ReadonlyArray<readonly [EnvironmentId, ReadonlyArray<HostStatusEntry>]>) {
  fixture.environments = [
    { environmentId: desk, label: "desk", sshAliases: [] },
    { environmentId: server, label: "gpu-01", sshAliases: ["gpu-01"] },
  ];
  fixture.reports = new Map(reports);
  return researchLocaleScope("ko");
}

/** Its own registry, so one test's telemetry never answers the next. */
const monitorBar = (environmentId: EnvironmentId) => (
  <RegistryProvider>
    <ServerMonitorBar environmentId={environmentId} />
  </RegistryProvider>
);

it("shows one GPU on one line and opens its details", async () => {
  using _locale = setup([[server, [hostEntry([a100])]]]);
  await using screen = await render(monitorBar(server));

  const bar = screen.getByRole("button", { name: /gpu-01/ });
  await expect.element(bar).toHaveTextContent("gpu-01GPU 92% · VRAM 64.2/80.0 GiB · 71°C");
  await expect.element(bar).toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByRole("meter")).not.toBeInTheDocument();

  await bar.click();
  await expect.element(bar).toHaveAttribute("aria-expanded", "true");
  await expect
    .element(screen.getByRole("meter", { name: "NVIDIA A100 사용률" }))
    .toHaveAttribute("aria-valuenow", "92");
  await expect
    .element(screen.getByRole("meter", { name: "NVIDIA A100 VRAM" }))
    .toHaveAttribute("aria-valuetext", "64.2/80.0 GiB");
  await expect
    .element(screen.getByRole("meter", { name: "gpu-01 RAM" }))
    .toHaveAttribute("aria-valuetext", "4.0/16.0 GiB");

  await bar.click();
  await expect.element(screen.getByRole("meter")).not.toBeInTheDocument();
});

it("shows a unified-memory GPU by load and temperature, without VRAM", async () => {
  using _locale = setup([
    [
      server,
      [hostEntry([{ index: 0, name: "NVIDIA GB10", utilizationPct: 37, temperatureC: 43 }])],
    ],
  ]);
  await using screen = await render(monitorBar(server));
  const bar = screen.getByRole("button");
  await expect.element(bar).toHaveTextContent("gpu-01GPU 37% · 43°C");
  await bar.click();
  await expect
    .element(screen.getByRole("meter", { name: "NVIDIA GB10 사용률" }))
    .toHaveAttribute("aria-valuenow", "37");
  await expect.element(screen.getByRole("meter", { name: /VRAM/ })).not.toBeInTheDocument();
});

it("sums several GPUs of the same name and lists each one", async () => {
  using _locale = setup([
    [server, [hostEntry([a100, { ...a100, utilizationPct: 48, temperatureC: 86 }])]],
  ]);
  await using screen = await render(monitorBar(server));
  const bar = screen.getByRole("button");
  await expect
    .element(bar)
    .toHaveTextContent("gpu-01GPU 2개 평균 70% · VRAM 128.4/160.0 GiB · 최고 86°C");
  await bar.click();
  await expect.element(screen.getByRole("listitem").nth(1)).toMatchTextContent(/48%/);
  expect(screen.getByRole("listitem").all()).toHaveLength(2);
});

const withDisk = (gpus: ReadonlyArray<HostGpuMetric> | undefined, freeGiB: number) => {
  const entry = hostEntry(gpus);
  if (!entry.metrics) throw new Error("The fixture has metrics");
  return {
    ...entry,
    metrics: {
      ...entry.metrics,
      disk: { path: "/home/user", availableBytes: freeGiB * GIB, totalBytes: 2000 * GIB },
    },
  };
};

function terminalBar(environmentId: EnvironmentId) {
  const open = vi.fn();
  return {
    open,
    ui: (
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
        {monitorBar(environmentId)}
      </DeviceTerminalContext>
    ),
  };
}

it("keeps a healthy disk out of the line and shows it in the details", async () => {
  using _locale = setup([[server, [withDisk([a100], 200)]]]);
  using _bridge = stubGlobal("desktopBridge", { openDeviceTerminal: vi.fn() });
  await using screen = await render(terminalBar(server).ui);
  const bar = screen.getByRole("button", { name: /gpu-01/ });
  await expect.element(bar).toHaveTextContent("gpu-01GPU 92% · VRAM 64.2/80.0 GiB · 71°C");

  await bar.click();
  const disk = screen.getByRole("meter", { name: "gpu-01 디스크" });
  await expect.element(disk).toHaveAttribute("aria-valuetext", "남은 200 GB / 1.95 TB");
  await expect.element(disk).toHaveAttribute("aria-valuenow", "90");
  await expect.element(disk.element().querySelector("div")).not.toHaveClass("bg-warning");
  await expect.element(screen.getByRole("button", { name: "터미널 열기" })).not.toBeInTheDocument();
});

it.each([
  ["low", 40, "디스크 부족 · 남은 40.0 GB"],
  ["almost full", 2, "디스크 거의 가득 참 · 남은 2.00 GB"],
] as const)("warns about a disk that is %s and opens a shell there", async (_, free, pill) => {
  using _locale = setup([[server, [withDisk([a100], free)]]]);
  using _bridge = stubGlobal("desktopBridge", { openDeviceTerminal: vi.fn() });
  const { open, ui } = terminalBar(server);
  await using screen = await render(ui);
  await expect.element(screen.getByText(pill, { exact: true })).toBeVisible();

  await screen.getByRole("button", { name: /gpu-01/ }).click();
  await expect
    .element(screen.getByRole("meter", { name: "gpu-01 디스크" }).element().querySelector("div"))
    .toHaveClass("bg-warning");
  await captureBoard(`server-monitor-disk-${free}`);
  await screen.getByRole("button", { name: "터미널 열기" }).click();
  expect(open).toHaveBeenCalledExactlyOnceWith({
    target: { alias: "gpu-01", mode: "shell" },
    title: "gpu-01 · 터미널",
  });
});

it("warns about the disk of a machine that has nothing else to show", async () => {
  using _locale = setup([[desk, [withDisk(undefined, 2)]]]);
  await using screen = await render(monitorBar(desk));
  await expect
    .element(screen.getByRole("button", { name: /desk/ }))
    .toHaveTextContent("desk디스크 거의 가득 참 · 남은 2.00 GB");
  await screen.getByRole("button", { name: /desk/ }).click();
  await expect.element(screen.getByRole("meter", { name: "desk 디스크" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "터미널 열기" })).not.toBeInTheDocument();
});

it("shows CPU and memory for an SSH server the primary answers for", async () => {
  using _locale = setup([[desk, [hostEntry([a100]), hostEntry(undefined, { host: "gpu-01" })]]]);
  await using screen = await render(monitorBar(server));
  await expect
    .element(screen.getByRole("button"))
    .toHaveTextContent("gpu-01CPU 12% · RAM 4.0/16.0 GiB");
});

it("marks readings from a server that stopped answering", async () => {
  using _locale = setup([
    [server, [hostEntry([a100], { reachability: "unreachable", lastKnown: true })]],
  ]);
  await using screen = await render(monitorBar(server));
  await expect.element(screen.getByRole("button")).toMatchTextContent(/마지막 확인 값 · GPU 92%/);
});

it("shows a low disk only in the details once the server stopped answering", async () => {
  const offline = { reachability: "unreachable", lastKnown: true } as const;
  using _locale = setup([
    [server, [{ ...withDisk([a100], 2), ...offline }]],
    [desk, [{ ...withDisk(undefined, 2), ...offline }]],
  ]);
  {
    await using screen = await render(monitorBar(server));
    const bar = screen.getByRole("button", { name: /gpu-01/ });
    await expect.element(bar).toMatchTextContent(/마지막 확인 값 · GPU 92%/);
    await expect.element(screen.getByText(/디스크 거의 가득 참/)).not.toBeInTheDocument();
    await bar.click();
    await expect
      .element(screen.getByRole("meter", { name: "gpu-01 디스크" }))
      .toHaveAttribute("aria-valuetext", "남은 2.00 GB / 1.95 TB");
  }
  await using screen = await render(monitorBar(desk), {
    router: false, // Nothing here links, and an empty container is the assertion.
  });
  expect(screen.container.childElementCount).toBe(0);
});

it.each([
  ["no machine has answered", server, []],
  ["only another machine has answered", server, [[desk, [hostEntry([a100])]]]],
  ["the local machine has no GPU", desk, [[desk, [hostEntry(undefined)]]]],
] as const)("renders nothing when %s", async (_, environmentId, reports) => {
  using _locale = setup(reports);
  await using screen = await render(monitorBar(environmentId), {
    router: false, // Nothing here links, and an empty container is the assertion.
  });
  expect(screen.container.childElementCount).toBe(0);
});
