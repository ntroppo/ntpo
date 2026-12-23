import { RegistryProvider } from "@effect/atom-react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { fakeTimers, render } from "../../../test/render";
import { autoConnectSshDevicesKey, registeredAliasesKey } from "../../state/registeredSshHosts";
import { AutoConnectSshDevices } from "./AutoConnectSshDevices";
import { ConfiguredSshHost } from "./FleetTmux";

const hosts = vi.hoisted(() => ({ aliases: [] as string[] }));
const twoHosts = ["gpu-lab-01", "train-box-02"];

vi.mock("~/state/fleet", async (importOriginal) => {
  const original = await importOriginal<typeof import("~/state/fleet")>();
  const { Atom } = await import("effect/reactivity");
  return { ...original, fleetPageEnvironmentsAtom: Atom.make([]) };
});

vi.mock("~/state/registeredSshHosts", async (importOriginal) => {
  const original = await importOriginal<typeof import("~/state/registeredSshHosts")>();
  return {
    ...original,
    useRegisteredSshHosts: (_saved: readonly string[], active = true) => ({
      enabled: active,
      aliases: hosts.aliases,
      save: vi.fn(),
      refresh: vi.fn(),
      error: null,
      isPending: false,
      data: active
        ? hosts.aliases.map((alias) => ({
            alias,
            source: "ssh-config" as const,
            hostName: alias.toLowerCase(),
          }))
        : null,
    }),
  };
});

function setupEnv(autoConnect?: boolean, aliases = twoHosts) {
  hosts.aliases = aliases;
  window.localStorage.clear();
  window.localStorage.setItem(registeredAliasesKey, JSON.stringify(aliases));
  if (autoConnect !== undefined) {
    window.localStorage.setItem(autoConnectSshDevicesKey, String(autoConnect));
  }
  const readTmux = vi.fn().mockResolvedValue({ kind: "list", panes: [] });
  window.desktopBridge = { readTmux } as never;
  return {
    readTmux,
    [Symbol.dispose]() {
      delete window.desktopBridge;
      window.localStorage.clear();
    },
  };
}

it("auto-connects registered SSH devices on launch by default", async () => {
  using env = setupEnv();
  await using _screen = await render(
    <RegistryProvider>
      <AutoConnectSshDevices />
    </RegistryProvider>,
  );

  await vi.waitFor(() => {
    expect(env.readTmux).toHaveBeenCalledWith({ alias: "gpu-lab-01" });
    expect(env.readTmux).toHaveBeenCalledWith({ alias: "train-box-02" });
  });
  expect(env.readTmux).toHaveBeenCalledTimes(2);
});

it("skips auto-connect when disabled in settings", async () => {
  using env = setupEnv(false);
  await using _screen = await render(
    <RegistryProvider>
      <AutoConnectSshDevices />
    </RegistryProvider>,
  );
  await Promise.resolve();

  expect(env.readTmux).not.toHaveBeenCalled();
});

it("tries an unreachable device again until it answers, and leaves a refused key alone", async () => {
  using env = setupEnv();
  let spark = "off";
  env.readTmux.mockImplementation(async ({ alias }) =>
    alias === "gpu-lab-01"
      ? { kind: "error", code: "auth" }
      : spark === "off"
        ? { kind: "error", code: "timeout" }
        : { kind: "list", panes: [] },
  );
  const tries = (alias: string) =>
    env.readTmux.mock.calls.filter(([input]) => input.alias === alias).length;
  await using _screen = await render(
    <RegistryProvider>
      <AutoConnectSshDevices />
      <ConfiguredSshHost alias="train-box-02" ko onAddSsh={undefined} />
    </RegistryProvider>,
  );
  using _timers = fakeTimers();
  // Coming back online retries at once, so the waits after it run on the fake clock.
  window.dispatchEvent(new Event("online"));
  await expect.element(page.getByText("자동으로 다시 시도할게요", { exact: false })).toBeVisible();
  await vi.waitFor(() => expect(tries("train-box-02")).toBe(2));
  spark = "on";
  await vi.advanceTimersByTimeAsync(5_000);
  await vi.waitFor(() => expect(tries("train-box-02")).toBe(3));
  await expect.element(page.getByText("연결됨")).toBeVisible();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(tries("train-box-02")).toBe(3);
  expect(tries("gpu-lab-01")).toBe(1);
});

it("keeps a device the person disconnected off, also after the page is left", async () => {
  using env = setupEnv();
  const shown = (key: string) => (
    <RegistryProvider>
      <AutoConnectSshDevices key={key} />
      <ConfiguredSshHost alias="train-box-02" ko onAddSsh={undefined} />
    </RegistryProvider>
  );
  await using screen = await render(shown("first"));
  await page.getByRole("button", { name: "연결 메뉴" }).click();
  await page.getByRole("menuitem", { name: "연결 해제" }).click();
  await screen.rerender(shown("second"));
  await expect.element(page.getByRole("button", { name: "기기 연결" })).toBeEnabled();
  expect(env.readTmux).toHaveBeenCalledTimes(2);
  await page.getByRole("button", { name: "기기 연결" }).click();
  await expect.element(page.getByText("연결됨")).toBeVisible();
});

it("connects at most three devices at once so the rest never read as busy", async () => {
  const aliases = ["a1", "a2", "a3", "a4", "a5"];
  using env = setupEnv(undefined, aliases);
  const answers = new Map<string, () => void>();
  env.readTmux.mockImplementation(
    ({ alias }: { alias: string }) =>
      new Promise((resolve) => answers.set(alias, () => resolve({ kind: "list", panes: [] }))),
  );
  await using _screen = await render(
    <RegistryProvider>
      <AutoConnectSshDevices />
    </RegistryProvider>,
  );
  await vi.waitFor(() => expect(env.readTmux).toHaveBeenCalledTimes(3));
  answers.get("a1")?.();
  await vi.waitFor(() => expect(env.readTmux).toHaveBeenCalledTimes(4));
  answers.get("a2")?.();
  answers.get("a3")?.();
  await vi.waitFor(() => expect(env.readTmux).toHaveBeenCalledTimes(5));
  expect(env.readTmux.mock.calls.map(([input]) => input.alias)).toEqual(aliases);
});
