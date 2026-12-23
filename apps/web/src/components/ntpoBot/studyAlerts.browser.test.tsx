import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@ntpo/contracts";
import type { NtpoBotAlerts } from "@ntpo/contracts/channel-bot-attention";
import { Atom, AtomRegistry } from "effect/reactivity";
import { createRef, useImperativeHandle } from "react";
import { expect, it, vi } from "vite-plus/test";
import { act, render } from "../../../test/render";
import { setStudyAlertDeviceChoice, showBotStudyAlert, useBotStudyAlerts } from "./studyAlerts";

const a = EnvironmentId.make("lab");
const b = EnvironmentId.make("laptop");
const ids = Atom.make<readonly EnvironmentId[]>([a, b]);
const presentation = (phase = "connected", ntpoBotAttention = true) => ({
  connection: { phase },
  serverConfig: { environment: { capabilities: { ntpoBotAttention } } },
});
const computers = Atom.family((_id: EnvironmentId) => Atom.make(presentation()));
const permissions = Atom.family((_id: EnvironmentId) => Atom.make(true));
const settings = Atom.family((id: EnvironmentId) =>
  Atom.make<{ ntpoBotAlerts: NtpoBotAlerts; ntpoBotResultsOnly?: boolean } | null>({
    ntpoBotAlerts: id === a ? "needs_you" : "needs_you_and_results",
  }),
);

vi.mock(import("../../state/channels"), () => ({
  channelEnvironment: {
    listBotAttention: { permissionAtom: (id: EnvironmentId) => permissions(id) },
  } as never,
}));
vi.mock(import("../../state/server"), () => ({
  serverEnvironment: { settingsValueAtom: (id: EnvironmentId) => settings(id) } as never,
}));
vi.mock(import("../../state/presentation"), () => ({
  environmentPresentations: { presentationAtom: (id: EnvironmentId) => computers(id) } as never,
  environmentSummaries: {
    get environmentIdsAtom() {
      return ids;
    },
  } as never,
}));

function setup() {
  const registry = AtomRegistry.make();
  // Persist server state even while permission checks temporarily unsubscribe from the atom.
  const unmountSettings = registry.mount(settings(a));
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const shown: FakeNotification[] = [];
  class FakeNotification extends EventTarget {
    static permission = "granted";
    static requestPermission = vi.fn();
    readonly close = vi.fn();
    constructor(
      readonly title: string,
      readonly options: NotificationOptions,
    ) {
      super();
      shown.push(this);
    }
  }
  vi.stubGlobal("Notification", FakeNotification);
  const policy = createRef<ReturnType<typeof useBotStudyAlerts>>();
  function Probe() {
    const allowed = useBotStudyAlerts();
    useImperativeHandle(policy, () => allowed);
    const values = (id: EnvironmentId) =>
      (["failure", "approval", "result", "review"] as const)
        .filter((kind) => allowed(id, kind))
        .join(" ");
    return (
      <div>
        {values(a)}+{values(b)}
      </div>
    );
  }
  return {
    registry,
    storage,
    shown,
    FakeNotification,
    policy: () => policy.current,
    element: (
      <RegistryContext value={registry}>
        <Probe />
      </RegistryContext>
    ),
    [Symbol.dispose]() {
      unmountSettings();
      registry.dispose();
      vi.unstubAllGlobals();
    },
  };
}

it("keeps device opt-in and per-computer bot policies separate and reacts to revocation", async () => {
  using app = setup();
  await using screen = await render(app.element);
  const value = () => screen.container.textContent;
  expect(value()).toBe("+");
  const first = app.policy();
  await screen.rerender(<>{app.element}</>);
  expect(app.policy()).toBe(first);
  await act(() => {
    setStudyAlertDeviceChoice("on");
  });
  expect(value()).toBe("failure approval+failure approval result review");
  expect(app.policy()).not.toBe(first);
  await act(() =>
    app.registry.set(settings(a), { ntpoBotAlerts: "off", ntpoBotResultsOnly: true }),
  );
  expect(value()).toBe("result review+failure approval result review");
  await act(() => app.registry.set(permissions(a), false));
  expect(value()).toBe("+failure approval result review");
  await act(() => app.registry.set(permissions(a), true));
  expect(value()).toBe("result review+failure approval result review");
  await act(() => app.registry.set(settings(a), { ntpoBotAlerts: "off" }));
  expect(value()).toBe("+failure approval result review");
  await act(() => app.registry.set(permissions(b), false));
  expect(value()).toBe("+");
  await act(() => {
    app.registry.set(permissions(b), true);
    app.registry.set(computers(b), presentation("offline"));
  });
  expect(value()).toBe("+");
  await act(() => app.registry.set(computers(b), presentation("connected", false)));
  expect(value()).toBe("+");
  await act(() => app.registry.set(computers(b), presentation()));
  expect(value()).toBe("+failure approval result review");
  app.FakeNotification.permission = "denied";
  await act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(value()).toBe("+");
  app.FakeNotification.permission = "granted";
  await act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(value()).toBe("+failure approval result review");
  await act(() => app.registry.set(ids, [a]));
  expect(value()).toBe("+");
  expect(app.FakeNotification.requestPermission).not.toHaveBeenCalled();
});

it("honors only previously enabled types until a choice changes across tabs", async () => {
  using app = setup();
  app.storage.set("ntpo:study-notifications:v1", "on");
  app.storage.set("ntpo:study-review-notifications:v1", "off");
  await using screen = await render(app.element);
  const value = () => screen.container.textContent;
  expect(value()).toBe("failure+failure result");
  app.storage.set("ntpo:study-approval-notifications:v1", "on");
  await act(() => {
    window.dispatchEvent(new StorageEvent("storage"));
  });
  expect(value()).toBe("failure approval+failure approval result");
  await act(() => {
    setStudyAlertDeviceChoice("off");
  });
  expect(value()).toBe("+");
  await act(() => {
    setStudyAlertDeviceChoice("previous");
  });
  expect(value()).toBe("failure approval+failure approval result");
  expect(app.storage.get("ntpo:study-review-notifications:v1")).toBe("off");
});

it("opens an OS study alert once, stays silent on success and skips denied permissions", () => {
  using app = setup();
  const open = vi.fn(),
    reveal = vi.fn(async () => {});
  vi.stubGlobal("desktopBridge", { revealWindow: reveal });
  const focus = vi.spyOn(window, "focus").mockImplementation(() => {});
  try {
    showBotStudyAlert("Run completed", open, true);
    expect(app.shown).toHaveLength(1);
    const notice = app.shown[0]!;
    expect(notice.title).toBe("NTPO");
    expect(notice.options).toEqual({ tag: "ntpo-studies", body: "Run completed", silent: true });
    notice.dispatchEvent(new Event("click"));
    notice.dispatchEvent(new Event("click"));
    expect(notice.close).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledOnce();
    expect(reveal).toHaveBeenCalledOnce();
    app.FakeNotification.permission = "denied";
    showBotStudyAlert("Run failed", open, false);
    expect(app.shown).toHaveLength(1);
  } finally {
    focus.mockRestore();
  }
});
