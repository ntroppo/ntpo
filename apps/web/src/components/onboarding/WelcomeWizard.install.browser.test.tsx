import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AuthTerminalReadScope, EnvironmentId, ProviderInstanceId } from "@ntpo/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";

const state = vi.hoisted(() => ({
  providers: null as unknown,
  config: null as unknown,
  running: null as unknown,
  readable: null as unknown,
  refresh: vi.fn(),
  open: vi.fn(),
  openAfterRetry: vi.fn(),
  replacement: false,
  write: vi.fn(),
  close: vi.fn(),
}));

vi.mock(import("../../state/environments"), async (original) => {
  const environment = {
    environmentId: EnvironmentId.make("install-test"),
    label: "Test machine",
    connection: { phase: "connected" },
    entry: { enabled: true, target: { _tag: "PrimaryConnectionTarget" }, profile: Option.none() },
  };
  return {
    ...(await original()),
    usePrimaryEnvironment: (() => environment) as never,
    useEnvironments: (() => ({ environments: [environment] })) as never,
  };
});
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: function useScope(_environmentId: unknown, scope: unknown) {
    const readable = useAtomValue(state.readable as Atom.Atom<boolean>);
    return scope !== AuthTerminalReadScope || readable;
  } as never,
  readEnvironmentScope: ((_environmentId: unknown, scope: unknown) =>
    scope !== AuthTerminalReadScope ||
    appAtomRegistry.get(state.readable as Atom.Atom<boolean>)) as never,
  useEnvironmentsWithScope: (() => new Set()) as never,
}));
vi.mock(import("../../state/server"), async (original) => ({
  ...(await original()),
  serverEnvironment: {
    ...(await original()).serverEnvironment,
    providersValueAtom: (() => state.providers) as never,
    configValueAtom: (() => state.config) as never,
    refreshProviders: "refresh" as never,
  },
}));
vi.mock(import("../../state/terminal"), async (original) => ({
  ...(await original()),
  terminalEnvironment: {
    ...(await original()).terminalEnvironment,
    open: "open",
    write: "write",
    close: "close",
  } as never,
}));
vi.mock(import("../../state/terminalSessions"), async (original) => ({
  ...(await original()),
  useThreadRunningTerminalIds: () => useAtomValue(state.running as Atom.Atom<readonly string[]>),
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: "refresh" | "open" | "write" | "close") =>
    command === "open" && state.replacement ? state.openAfterRetry : state[command]) as never,
}));
vi.mock(import("../../onboarding/useProjectScans"), async (original) => ({
  ...(await original()),
  useProjectScans: () => [],
}));
vi.mock(import("../ThreadTerminalDrawer"), async (original) => ({
  ...(await original()),
  TerminalViewport: () => <div />,
}));
vi.mock(import("../../research/onboarding/OnboardingSshSection"), () => ({
  OnboardingSshSection: () => <></>,
}));
vi.mock(import("../settings/ChatGptWelcomeCoordinator"), async (original) => ({
  ...(await original()),
  ChatGptWelcomeCoordinator: () => <></>,
}));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { WelcomeWizard } from "./WelcomeWizard";

function setup() {
  const environmentId = EnvironmentId.make("install-test");
  const instanceId = ProviderInstanceId.make("claudeAgent");
  state.readable = Atom.make(true).pipe(Atom.keepAlive);
  state.replacement = false;
  state.openAfterRetry.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.running = Atom.make<readonly string[]>([]).pipe(Atom.keepAlive);
  state.providers = Atom.make([
    {
      driver: "claudeAgent",
      instanceId,
      displayName: "Claude",
      enabled: true,
      installed: false,
      status: "error",
      auth: { status: "unknown" },
      models: [],
    },
  ]).pipe(Atom.keepAlive);
  state.config = Atom.make({
    cwd: "/test",
    environment: { platform: { os: "darwin" } },
    settings: { providerInstances: {} },
    keybindings: [],
  }).pipe(Atom.keepAlive);
  for (const command of [state.refresh, state.open, state.write, state.close])
    command.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  return { environmentId, instanceId };
}
function wizard(environmentId: EnvironmentId) {
  return (
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomeWizard localAvailable resumeEnvironmentId={environmentId} onDone={() => {}} />
    </RegistryContext.Provider>
  );
}
it("rechecks the installed provider after the setup command exits", async () => {
  const { environmentId, instanceId } = setup();
  await using _screen = await render(wizard(environmentId));
  await userEvent.click(page.getByRole("button", { name: "Install" }));
  await vi.waitFor(() => expect(state.write).toHaveBeenCalledOnce());
  const { terminalId } = state.open.mock.calls[0]![0].input;
  const running = state.running as Atom.Writable<readonly string[]>;
  state.refresh.mockClear();
  await act(async () => appAtomRegistry.set(running, [terminalId]));
  expect(state.refresh).not.toHaveBeenCalled();
  await act(async () => appAtomRegistry.set(running, []));
  expect(state.refresh).toHaveBeenCalledWith({ environmentId, input: { instanceId } });
  expect(state.close).not.toHaveBeenCalled();
  state.refresh.mockClear();
  await act(async () => appAtomRegistry.set(running, [terminalId]));
  await act(() => appAtomRegistry.set(state.readable as Atom.Writable<boolean>, false));
  await act(async () => appAtomRegistry.set(running, []));
  expect(state.refresh).not.toHaveBeenCalled();
});

it("does not type a setup command after terminal read access is revoked during open", async () => {
  const { environmentId } = setup();
  const opened = Promise.withResolvers<ReturnType<typeof AsyncResult.success<void>>>();
  state.open.mockReturnValueOnce(opened.promise);
  await using screen = await render(wizard(environmentId));
  await userEvent.click(page.getByRole("button", { name: "Install" }));
  await vi.waitFor(() => expect(state.open).toHaveBeenCalledOnce());
  await act(() => appAtomRegistry.set(state.readable as Atom.Writable<boolean>, false));
  await screen.rerender(wizard(environmentId));
  await act(async () => opened.resolve(AsyncResult.success(undefined)));
  expect(state.write).not.toHaveBeenCalled();
});

it("types the setup command once after retrying a failed open", async () => {
  const { environmentId } = setup();
  state.open.mockResolvedValueOnce({ _tag: "Failure" });
  await using screen = await render(wizard(environmentId));
  await userEvent.click(page.getByRole("button", { name: "Install" }));
  await screen.getByRole("button", { name: "Retry" }).click();
  await expect
    .element(screen.getByText("Review the command, then press Enter to run it."))
    .toBeVisible();
  state.replacement = true;
  await screen.rerender(wizard(environmentId));
  expect(state.openAfterRetry).not.toHaveBeenCalled();
  expect(state.open).toHaveBeenCalledTimes(2);
  expect(state.write).toHaveBeenCalledOnce();
});

it("discards a write result after losing and regaining access while it is pending", async () => {
  const { environmentId } = setup();
  const written = Promise.withResolvers<ReturnType<typeof AsyncResult.success<void>>>();
  state.write.mockReturnValueOnce(written.promise);
  await using screen = await render(wizard(environmentId));
  await screen.getByRole("button", { name: "Install" }).click();
  await vi.waitFor(() => expect(state.write).toHaveBeenCalledOnce());
  await act(() => appAtomRegistry.set(state.readable as Atom.Writable<boolean>, false));
  await screen.rerender(wizard(environmentId));
  await act(() => appAtomRegistry.set(state.readable as Atom.Writable<boolean>, true));
  await screen.rerender(wizard(environmentId));
  await act(async () => written.resolve(AsyncResult.success(undefined)));
  await expect.element(screen.getByText("Terminal access changed during setup.")).toBeVisible();
  expect(state.write).toHaveBeenCalledOnce();
});

it("opens setup for a second Claude account selected on the first screen", async () => {
  setup();
  const [first] = appAtomRegistry.get(state.providers as Atom.Atom<readonly object[]>);
  state.providers = Atom.make([
    first,
    { ...first, instanceId: "claude2", displayName: "Work" },
  ]).pipe(Atom.keepAlive);
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomeWizard localAvailable onDone={() => {}} />
    </RegistryContext.Provider>,
  );
  await screen.getByRole("button", { name: /Claude.*Work/ }).click();
  await expect.element(screen.getByRole("button", { name: "Install" })).toBeVisible();
  expect(state.open).not.toHaveBeenCalled();
});
