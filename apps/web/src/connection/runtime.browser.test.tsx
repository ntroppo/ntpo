import { RegistryContext } from "@effect/atom-react";
import { GTProvider } from "gt-react";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  hosted: false,
  disabled: false,
  gate: vi.fn(),
  socket: vi.fn(),
  register: vi.fn(),
}));

vi.mock("../hostedPairing", () => ({
  isHostedStaticApp: () => state.hosted,
  readHostedPairingRequest: () => ({ host: "backend.example.com", token: "one-time", label: "" }),
}));
vi.mock("../environments/primary", () => ({
  peekPairingTokenFromUrl: () => null,
  stripPairingTokenFromUrl: () => {
    const url = new URL(window.location.href);
    url.hash = "";
    window.history.replaceState(window.history.state, "", url);
  },
  submitServerAuthCredential: () => Promise.resolve(),
}));
vi.mock("../localEnvironment", () => ({ isLocalEnvironmentDisabled: () => state.disabled }));
vi.mock("../environments/primary/auth", () => ({
  resolveInitialServerAuthGateState: () => state.gate(),
}));
vi.mock("../lib/runtime", async () => ({ layer: (await import("effect/Layer")).empty }));
vi.mock("../lib/backgroundActivityReporter", async () => {
  const { empty } = await import("effect/Layer");
  return { layer: empty, layerObserver: empty };
});
vi.mock("./platform", async () => ({ layer: (await import("effect/Layer")).empty }));
vi.mock("./catalogHost", async () => ({ layer: (await import("effect/Layer")).empty }));
vi.mock("@ntpo/client-runtime/state/shell", async () => ({
  ShellSnapshotLoader: { layer: (await import("effect/Layer")).empty },
}));
vi.mock("@ntpo/client-runtime/state/threads", async () => {
  const { empty } = await import("effect/Layer");
  return {
    BoundedThreadSnapshotLoader: { layer: empty },
    ThreadHistoryController: { layer: empty },
  };
});
vi.mock("@ntpo/client-runtime/state/pull-requests", async () => ({
  PullRequestDiffLoader: { layer: (await import("effect/Layer")).empty },
}));
vi.mock("@ntpo/client-runtime/connection", async () => {
  const Layer = await import("effect/Layer");
  const Effect = await import("effect/Effect");
  const { ConnectionOnboarding } = await vi.importActual<
    typeof import("@ntpo/client-runtime/connection")
  >("@ntpo/client-runtime/connection");
  const { EnvironmentId } = await import("@ntpo/contracts");
  const layer = Layer.merge(
    Layer.effectDiscard(Effect.sync(() => new WebSocket("ws://pairing.example.test/ws"))),
    Layer.mock(ConnectionOnboarding.ConnectionOnboarding)({
      registerPairing: (input) =>
        Effect.sync(() => {
          state.register(input);
          return EnvironmentId.make("paired");
        }),
    }),
  );
  return { Connection: { layer, layerWithOptions: () => layer }, ConnectionOnboarding };
});

import { connectionAtomRuntime } from "./runtime";
import { render, stubGlobal } from "../../test/render";
import { HostedPairingRouteSurface } from "../components/auth/PairingRouteSurface";

function setup(
  surface: "browser" | "desktop" | "hosted" | "disabled" | "server-hosted" = "browser",
  gate: Promise<{ status: "authenticated" | "requires-auth" }> = Promise.resolve({
    status: "requires-auth",
  }),
) {
  state.hosted = surface === "hosted";
  state.disabled = surface === "disabled";
  state.gate.mockReset();
  state.gate.mockReturnValue(gate);
  state.socket.mockReset();
  state.register.mockReset();
  const originalUrl = window.location.href;
  const originalState = window.history.state;
  window.history.replaceState(
    originalState,
    "",
    surface === "server-hosted" ? "/pair?host=backend.example.com#token=one-time" : "/pair",
  );
  const socket = stubGlobal("WebSocket", state.socket);
  const bridge = stubGlobal("desktopBridge", surface === "desktop" ? {} : undefined);
  const registry = AtomRegistry.make();
  const unmount = registry.mount(connectionAtomRuntime);
  return {
    registry,
    [Symbol.dispose]() {
      unmount();
      registry.dispose();
      socket[Symbol.dispose]();
      bridge[Symbol.dispose]();
      window.history.replaceState(originalState, "", originalUrl);
    },
  };
}

it("never constructs a WebSocket for an endpoint that requires pairing", async () => {
  using app = setup();
  await vi.waitFor(() =>
    expect(state.gate.mock.calls.length + state.socket.mock.calls.length).toBeGreaterThan(0),
  );
  expect(state.socket).not.toHaveBeenCalled();
  expect(AsyncResult.isInitial(app.registry.get(connectionAtomRuntime))).toBe(true);
});

it("waits for authentication and opens the connection when the gate admits the page", async () => {
  const gate = Promise.withResolvers<{ status: "authenticated" }>();
  using app = setup("browser", gate.promise);
  await vi.waitFor(() => expect(state.gate).toHaveBeenCalledOnce());
  expect(state.socket).not.toHaveBeenCalled();
  gate.resolve({ status: "authenticated" });
  await vi.waitFor(() =>
    expect(AsyncResult.isSuccess(app.registry.get(connectionAtomRuntime))).toBe(true),
  );
  expect(state.socket).toHaveBeenCalledExactlyOnceWith("ws://pairing.example.test/ws");
});

it("opens a fresh runtime after pairing and the page reload", async () => {
  {
    using _before = setup();
    await vi.waitFor(() =>
      expect(state.gate.mock.calls.length + state.socket.mock.calls.length).toBeGreaterThan(0),
    );
    expect(state.socket).not.toHaveBeenCalled();
  }
  using after = setup("browser", Promise.resolve({ status: "authenticated" }));
  await vi.waitFor(() =>
    expect(AsyncResult.isSuccess(after.registry.get(connectionAtomRuntime))).toBe(true),
  );
  expect(state.socket).toHaveBeenCalledOnce();
});

it.each(["desktop", "hosted", "disabled"] as const)(
  "preserves the %s connection without requiring a page-origin cookie",
  async (surface) => {
    using app = setup(surface);
    await vi.waitFor(() =>
      expect(AsyncResult.isSuccess(app.registry.get(connectionAtomRuntime))).toBe(true),
    );
    expect(state.socket).toHaveBeenCalledOnce();
    expect(state.gate).not.toHaveBeenCalled();
  },
);

it("runs connectPairing after confirmation on a server-origin hosted link even after token removal", async () => {
  using app = setup("server-hosted");
  await using screen = await render(
    <RegistryContext.Provider value={app.registry}>
      <GTProvider locale="en" translations={{ en: {} }}>
        <HostedPairingRouteSurface />
      </GTProvider>
    </RegistryContext.Provider>,
  );
  await expect.element(screen.getByRole("button", { name: "Add backend" })).toBeVisible();
  expect(state.register).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "Add backend" }).click();
  await expect.element(screen.getByRole("heading", { name: "Backend paired" })).toBeVisible();
  expect(window.location.hash).toBe("");
  expect(state.register).toHaveBeenCalledExactlyOnceWith({
    host: "backend.example.com",
    pairingCode: "one-time",
  });
  expect(state.gate).not.toHaveBeenCalled();
});
