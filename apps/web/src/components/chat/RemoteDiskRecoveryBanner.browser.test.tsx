import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentConnectionPresentation } from "@ntpo/client-runtime/connection";
import {
  EnvironmentId,
  type HostDiskPressure,
  type HostPressureLevel,
  type HostStatusEntry,
} from "@ntpo/contracts";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import type { ResearchLocale } from "~/research/i18n";
import { researchLocaleScope } from "~/research/harness.testkit";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { act, render, stubGlobal } from "../../../test/render";
import { DeviceTerminalContext } from "../fleet/deviceTerminalTabs";
import { ComposerBannerStack } from "./ComposerBannerStack";
import { diskNoticeShownKey, DiskSpaceNotices } from "../DiskSpaceNotice";
import { useSystemComposerBanners } from "./useSystemComposerBanners";

const fixture = await vi.hoisted(async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  return {
    environments: Atom.make<
      ReadonlyArray<{
        readonly environmentId: string;
        readonly label: string;
        readonly sshAliases: ReadonlyArray<string>;
      }>
    >([{ environmentId: "server", label: "gpu-01", sshAliases: ["gpu-01"] }]),
    telemetry: Atom.make<{ readonly reports: ReadonlyMap<string, unknown> }>({
      reports: new Map(),
    }),
    pressure: Atom.make<unknown>(AsyncResult.initial()),
    storageUsage: Atom.make(false),
    identities: [{ environmentId: "server", label: "gpu-01" }],
    diskPressure: vi.fn(),
  };
});

vi.mock("~/state/fleet", () => ({ fleetPageEnvironmentsAtom: fixture.environments }));
vi.mock("../fleet/fleetConsoleTelemetry", () => ({ fleetConsoleTelemetryAtom: fixture.telemetry }));
vi.mock("~/state/environments", async (original) => {
  const { useAtomValue } = await import("@effect/atom-react");
  return {
    ...(await original<typeof import("~/state/environments")>()),
    useEnvironmentIdentities: () => fixture.identities,
    useEnvironment: () => ({
      serverConfig: {
        environment: { capabilities: { storageUsage: useAtomValue(fixture.storageUsage) } },
      },
    }),
  };
});
vi.mock("~/state/server", async (original) => {
  const actual = await original<typeof import("~/state/server")>();
  return {
    ...actual,
    serverEnvironment: { ...actual.serverEnvironment, diskPressure: fixture.diskPressure },
  };
});

const server = EnvironmentId.make("server");
const GIB = 1024 ** 3;

type BannersInput = Parameters<typeof useSystemComposerBanners>[0];

const darkTheme = (): Disposable => {
  document.documentElement.classList.add("dark");
  return { [Symbol.dispose]: () => document.documentElement.classList.remove("dark") };
};

function Banners(props: {
  readonly connection?: EnvironmentConnectionPresentation;
  readonly storageUsage?: boolean;
}) {
  const items = useSystemComposerBanners({
    activeEnvironment: null,
    activeEnvironmentUnavailable: props.connection !== undefined,
    activeEnvironmentUnavailableState: props.connection
      ? { environmentId: server, label: "gpu-01", connection: props.connection }
      : null,
    activeThreadEnvironmentId: server,
    serverConfig: {
      environment: {
        label: "gpu-01",
        capabilities: props.storageUsage ? { storageUsage: true } : {},
      },
    } as BannersInput["serverConfig"],
    hasMultipleRegisteredEnvironments: true,
    // Leaves out the update notice, which this config without a version would raise.
    automaticEnvironment: true,
    autoUpdateEnvironments: [],
  });
  return <ComposerBannerStack items={items} />;
}

const failed = (error: string): EnvironmentConnectionPresentation => ({
  phase: "error",
  error,
  traceId: null,
});

const disk = (freeGiB: number) => ({
  path: "/home/user",
  availableBytes: freeGiB * GIB,
  totalBytes: 2000 * GIB,
});

const telemetry = (freeGiB: number, overrides: Partial<HostStatusEntry> = {}) => ({
  reports: new Map([
    [
      "server",
      [
        {
          host: null,
          reachability: "ok",
          metrics: {
            sampledAt: 1,
            cpuUtilization: 0.1,
            cpuCount: 8,
            availableMemoryBytes: GIB,
            totalMemoryBytes: 2 * GIB,
            loadAvg: null,
            disk: disk(freeGiB),
            threads: { running: 0, waiting: 0, queued: 0 },
            quotas: [],
          },
          ...overrides,
        } satisfies HostStatusEntry,
      ],
    ],
  ]),
});

const pressure = (
  level: HostPressureLevel,
  freeGiB: number,
  overrides: Partial<HostDiskPressure> = {},
) =>
  AsyncResult.success({
    ...disk(freeGiB),
    level,
    since: "2026-12-01T00:00:00.000Z",
    ...overrides,
  } satisfies HostDiskPressure);

function setup(
  locale: ResearchLocale,
  bridge: object | null = { openDeviceTerminal: vi.fn() },
  { keepShown = false } = {},
) {
  if (!keepShown) localStorage.removeItem(diskNoticeShownKey(server));
  fixture.diskPressure.mockReset().mockReturnValue(fixture.pressure);
  const registry = AtomRegistry.make();
  const open = vi.fn();
  const stack = new DisposableStack();
  stack.use(researchLocaleScope(locale));
  stack.use(stubGlobal("desktopBridge", bridge));
  stack.defer(() => registry.dispose());
  return {
    registry,
    open,
    ui: (props: Parameters<typeof Banners>[0]) => {
      registry.set(fixture.storageUsage, props.storageUsage === true);
      return (
        <RegistryContext value={registry}>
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
            <div className="w-4xl p-4">
              <Banners {...props} />
            </div>
          </DeviceTerminalContext>
          <DiskSpaceNotices />
        </RegistryContext>
      );
    },
    [Symbol.dispose]: () => stack.dispose(),
  };
}

it("explains a runtime failure on one line and opens a shell on that server", async () => {
  using context = setup("ko");
  await page.viewport(1100, 400);
  await using screen = await render(
    context.ui({ connection: failed("ssh exited with code 1\nremote launch failed") }),
  );
  const alert = screen.getByRole("alert");
  await expect.element(screen.getByText("gpu-01 · Connection failed")).toBeVisible();
  const text = alert.getByText(/원격 런타임에 연결하지 못했어요/);
  await expect.element(text).toMatchTextContent(/remote launch failed/);
  // One line of text: a second line or a block child would make the row taller.
  const lineHeight = Number.parseFloat(getComputedStyle(text.element()).lineHeight);
  expect(text.element().getBoundingClientRect().height).toBeLessThan(lineHeight * 1.5);
  expect(
    alert
      .getByRole("button")
      .all()
      .map((button) => button.element().getAttribute("aria-label") ?? button.element().textContent)
      .filter((name) => name !== "Show notice details"),
  ).toEqual(["터미널 열기", "다시 연결", "진단 복사"]);
  await captureBoard("runtime-failure");

  await alert.getByRole("button", { name: "터미널 열기" }).click();
  expect(context.open).toHaveBeenCalledExactlyOnceWith({
    target: { alias: "gpu-01", mode: "shell" },
    title: "gpu-01 · 터미널",
  });
});

it("says the disk is full when the runtime failed for lack of space", async () => {
  using context = setup("ko");
  await page.viewport(1100, 400);
  await using screen = await render(
    context.ui({
      connection: { ...failed("ENOSPC: no space left on device, write"), unreachable: true },
    }),
  );
  await expect.element(screen.getByText("gpu-01 · 디스크 공간 부족")).toBeVisible();
  await expect
    .element(screen.getByText(/서버 디스크가 가득 차서 ntpo 런타임을 시작할 수 없어요/))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "터미널 열기" })).toBeVisible();
  await captureBoard("runtime-disk-full");
});

it("leaves the terminal out where this client cannot open one", async () => {
  using context = setup("en", null);
  await using screen = await render(context.ui({ connection: failed("launch failed") }));
  await expect.element(screen.getByRole("button", { name: "Reconnect" })).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Open terminal" }))
    .not.toBeInTheDocument();
});

const notice = () => page.getByRole("complementary", { name: "디스크 경고" });

it("warns once in the corner, and never again after a close, a worse level or a restart", async () => {
  using context = setup("ko");
  await page.viewport(1100, 620);
  context.registry.set(fixture.pressure, pressure("elevated", 40));
  {
    await using _screen = await render(context.ui({ storageUsage: true }));
    await expect.element(notice()).toMatchTextContent(/gpu-01 디스크 공간이 부족해요/);
    await expect.element(notice()).toMatchTextContent(/1\.95 TB 중 40\.0 GB 남았어요\./);
    expect(page.getByRole("alert").query()).toBeNull();
    using _theme = darkTheme();
    await captureBoard("disk-notice");
    await notice().getByRole("button", { name: "닫기" }).click();
    await expect.element(notice()).not.toBeInTheDocument();
    await act(() => context.registry.set(fixture.pressure, pressure("critical", 5)));
    await act(() => context.registry.set(fixture.pressure, pressure("ok", 200)));
    await act(() => context.registry.set(fixture.pressure, pressure("critical", 5)));
    expect(notice().query()).toBeNull();
  }
  using restarted = setup("ko", undefined, { keepShown: true });
  await using _screen = await render(restarted.ui({ storageUsage: true }));
  await act(() => restarted.registry.set(fixture.pressure, pressure("critical", 4)));
  expect(notice().query()).toBeNull();
});

it("does not warn again after a restart when the notice was seen but never closed", async () => {
  using context = setup("ko");
  await page.viewport(390, 620);
  context.registry.set(fixture.pressure, pressure("critical", 5));
  {
    await using _screen = await render(context.ui({ storageUsage: true }));
    await expect.element(notice()).toBeVisible();
    await captureBoard("disk-notice-narrow");
  }
  using restarted = setup("ko", undefined, { keepShown: true });
  await using _screen = await render(restarted.ui({ storageUsage: true }));
  await act(() => restarted.registry.set(fixture.pressure, pressure("critical", 5)));
  expect(notice().query()).toBeNull();
});

it("shows one machine at a time when several are low", async () => {
  using context = setup("ko");
  const second = EnvironmentId.make("second");
  localStorage.removeItem(diskNoticeShownKey(second));
  const only = fixture.identities;
  fixture.identities = [...only, { environmentId: second, label: "gpu-02" }];
  using _restore = { [Symbol.dispose]: () => void (fixture.identities = only) };
  context.registry.set(fixture.pressure, pressure("elevated", 40));
  await using _screen = await render(context.ui({ storageUsage: true }));
  await expect.element(notice()).toMatchTextContent(/gpu-01/);
  await notice().getByRole("button", { name: "닫기" }).click();
  await expect.element(notice()).toMatchTextContent(/gpu-02/);
  await notice().getByRole("button", { name: "닫기" }).click();
  await expect.element(notice()).not.toBeInTheDocument();
});

it("opens storage for that machine and closes", async () => {
  using context = setup("ko");
  context.registry.set(fixture.pressure, pressure("elevated", 40, { path: "/scratch" }));
  await using screen = await render(context.ui({ storageUsage: true }));
  await expect.element(notice()).toMatchTextContent(/\/scratch · 1\.95 TB 중 40\.0 GB/);
  await notice().getByRole("button", { name: "저장소 관리" }).click();
  await vi.waitFor(() =>
    expect(screen.router?.state.location).toMatchObject({
      pathname: "/settings/storage",
      search: { machine: "server" },
    }),
  );
  await expect.element(notice()).not.toBeInTheDocument();
});

it("warns from telemetry for a server that cannot report its own disk", async () => {
  using context = setup("en");
  context.registry.set(fixture.telemetry, telemetry(5));
  await using screen = await render(context.ui({}));
  const warning = screen.getByRole("complementary", { name: "Disk warning" });
  await expect.element(warning).toMatchTextContent(/gpu-01 is low on disk space/);
  await expect.element(warning).toMatchTextContent(/5\.00 GB of 1\.95 TB left\./);
  await expect
    .element(warning.getByRole("button", { name: "Storage", exact: true }))
    .not.toBeInTheDocument();
  expect(fixture.diskPressure).not.toHaveBeenCalled();
});

it.each([
  ["a healthy disk", telemetry(200), false],
  ["a reading from before the server stopped answering", telemetry(5, { lastKnown: true }), false],
  ["low telemetry before the server gives its own verdict", telemetry(5), true],
])("stays quiet for %s", async (_, reading, storageUsage) => {
  using context = setup("ko");
  context.registry.set(fixture.telemetry, reading);
  await using _screen = await render(context.ui({ storageUsage }));
  await expect.element(notice()).not.toBeInTheDocument();
});
