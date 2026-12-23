import { getTranslationsSnapshot, GTProvider } from "gt-react";
import { initializeI18n } from "../../i18n/initializeI18n";
import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@ntpo/contracts";
import { act, render as renderScreen } from "../../../test/render";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

const actions = vi.hoisted(() => ({
  toast: vi.fn(),
  onOpenChange: vi.fn(),
  onFinished: vi.fn(),
  canManageProviders: true,
  providers: [] as ServerProvider[],
}));
const settingsHooks = vi.hoisted(() => ({
  read: vi.fn(() => ({ providerInstances: {} })),
  mutate: vi.fn(),
  useMutation: vi.fn(),
}));

vi.mock(import("@ntpo/client-runtime/state/runtime"), async (original) => ({
  ...(await original()),
  squashAtomCommandFailure: () => new Error("The settings update failed."),
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: settingsHooks.read as never,
  usePersistEnvironmentProviderInstanceMutation: settingsHooks.useMutation as never,
}));
vi.mock(import("../../state/session"), async (original) => {
  const hasScope = (environmentId: EnvironmentId, scope: string) =>
    environmentId === "remote-device" && scope === "providers:manage" && actions.canManageProviders;
  return {
    ...(await original()),
    useEnvironmentScope: hasScope as never,
    readEnvironmentScope: hasScope as never,
  };
});
vi.mock(import("../ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: actions.toast } };
});
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");

  let cached: { readonly value: ServerProvider[]; readonly atom: unknown } | undefined;
  const providers = () => {
    if (cached?.value !== actions.providers) {
      cached = { value: actions.providers, atom: Atom.make(actions.providers) };
    }
    return cached.atom;
  };
  return {
    ...actual,
    serverEnvironment: { ...actual.serverEnvironment, providersValueAtom: providers as never },
  };
});
vi.mock(import("./ProviderWizardAuthenticationStep"), async (original) => ({
  ...(await original()),
  ProviderWizardAuthenticationStep: (props: {
    environmentId: string;
    instanceId: string;
    onFinish: (result: { readonly signedIn: boolean }) => void;
  }) => (
    <section aria-label="Setup step">
      {props.environmentId}/{props.instanceId}
      <button type="button" onClick={() => props.onFinish({ signedIn: true })}>
        Finish sign-in
      </button>
    </section>
  ),
}));

import { AddProviderInstanceDialog } from "./AddProviderInstanceDialog";

const remoteEnvironmentId = EnvironmentId.make("remote-device");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function button(label: string) {
  const found = [...document.querySelectorAll("button")].find(
    (element) =>
      element.textContent?.trim() === label || element.getAttribute("aria-label") === label,
  );
  expect(found, `button ${label}`).toBeDefined();
  return found!;
}
const click = (label: string) => act(async () => button(label).click());

const input = (selector: string) => {
  const found = document.querySelector<HTMLInputElement>(selector);
  expect(found, selector).not.toBeNull();
  return found!;
};
async function type(selector: string, value: string) {
  await userEvent.fill(input(selector), value);
  await act(async () => input(selector).blur());
}
const signInStep = () => document.querySelector('[aria-label="Setup step"]');
const radio = (label: string) =>
  [...document.querySelectorAll('[role="radio"]')].find((element) =>
    element.textContent?.includes(label),
  ) as HTMLElement;

function snapshot(
  instanceId: string,
  driver: string,
  patch: Partial<ServerProvider> = {},
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "unauthenticated" },
    checkedAt: "2026-10-20T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    ...patch,
  };
}

function setup() {
  const stack = new AsyncDisposableStack();
  let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;

  actions.canManageProviders = true;
  actions.providers = [];
  actions.toast.mockReset();
  actions.onOpenChange.mockReset();
  actions.onFinished.mockReset();
  settingsHooks.read.mockReset().mockReturnValue({ providerInstances: {} });
  settingsHooks.mutate.mockReset().mockResolvedValue({ _tag: "Success", value: {} });
  settingsHooks.useMutation.mockReset().mockReturnValue(settingsHooks.mutate);

  async function render(
    onOpenChange = actions.onOpenChange,
    extra: { initialInstanceId?: ProviderInstanceId; initialDriver?: ProviderDriverKind } = {},
  ) {
    const ui = (
      <AddProviderInstanceDialog
        open
        environmentId={remoteEnvironmentId}
        environmentLabel="Remote device"
        onOpenChange={onOpenChange}
        onFinished={actions.onFinished}
        {...extra}
      />
    );
    if (screen) await screen.rerender(ui);
    else screen = stack.use(await renderScreen(ui));
  }

  async function prepareCodexInstance() {
    await render();
    await click("Configure manually");
    await type("#add-provider-label", "Work");
    await click("Next");
  }

  return { render, prepareCodexInstance, [Symbol.asyncDispose]: () => stack.disposeAsync() };
}

describe("AddProviderInstanceDialog environment routing", () => {
  it("explains separate accounts before adding another signed-in Claude provider", async () => {
    await using fixture = setup();
    actions.providers = [snapshot("claude", "claudeAgent", { auth: { status: "authenticated" } })];
    await fixture.render(undefined, {
      initialDriver: ProviderDriverKind.make("claudeAgent"),
    });
    await userEvent.click(page.getByText("Multi-account guidance", { exact: true }).first());
    await expect
      .element(page.getByRole("note"))
      .toHaveTextContent(
        "ntpo supports separate Claude accounts. Before adding another, check which account is already signed in and keep each account's sign-in separate. Adding an account does not increase another account's usage limits. Multi-account guidance",
      );
    await userEvent.click(radio("OpenCode"));
    expect(document.querySelector('[role="note"]')).toBeNull();
  });

  it("shows each provider's install and sign-in state on the provider list", async () => {
    await using fixture = setup();
    const { render } = fixture;

    actions.providers = [
      snapshot("codex", "codex", { auth: { status: "authenticated" } }),
      snapshot("claudeAgent", "claudeAgent"),
      snapshot("cursor", "cursor", { installed: false, status: "error" }),
    ];
    await render();

    expect(radio("Codex").textContent).toContain("Signed in");
    expect(radio("Claude").textContent).toContain("Installed");
    expect(radio("Cursor").textContent).toContain("Not installed");
    expect(radio("OpenCode").textContent).not.toMatch(/Installed|Signed in/);
  });

  it("keeps favorite agents in a fixed order and opens cloud and other providers separately", async () => {
    await using fixture = setup();
    actions.providers = [snapshot("pi", "pi", { auth: { status: "authenticated" } })];
    await fixture.render();
    const radios = Array.from(document.querySelectorAll('[role="radio"]'));
    const label = (r: Element) => r.querySelector("span.flex-1")?.textContent;
    expect(radios.map(label)).toEqual([
      "Codex",
      "Claude",
      "Antigravity",
      "Cursor",
      "Grok Build",
      "OpenCode",
      "OpenRouter",
      "OpenGateway",
      "Pi",
    ]);
    expect(radio("Pi").textContent).toContain("Signed in");
    expect(document.querySelector('[aria-label="Setup progress"]')).toBeNull();
    expect(document.body.textContent).not.toContain("more agents");
    expect(radio("Claude Cloud")).toBeUndefined();
    await click("Runs in the cloud");
    expect(radio("Claude Cloud")).toBeDefined();
    await userEvent.click(radio("Antigravity"));
    expect(radio("Antigravity").getAttribute("aria-checked")).toBe("true");
    expect(settingsHooks.mutate).not.toHaveBeenCalled();
  });

  it("reveals a preselected cloud agent and keeps the selected row visible", async () => {
    await using fixture = setup();
    await fixture.render(undefined, { initialDriver: ProviderDriverKind.make("claudeCloud") });
    expect(radio("Claude Cloud").getAttribute("aria-checked")).toBe("true");
    await click("Runs in the cloud");
    expect(radio("Claude Cloud").getAttribute("aria-checked")).toBe("true");
  });

  it("finishes in the setup step for every driver and reports the new instance", async () => {
    await using fixture = setup();
    const { render } = fixture;

    await render();

    await act(async () => radio("Grok Build").click());
    await click("Next");
    await click("Next");
    await click("Add and set up");
    expect(settingsHooks.mutate).toHaveBeenCalledWith({
      operation: "create",
      instanceId: "grok",
      instance: { driver: "grok", enabled: true, displayName: "Grok Build" },
    });

    expect(signInStep()?.textContent).toContain("remote-device/grok");
    expect(actions.onOpenChange).not.toHaveBeenCalled();
    await click("Finish sign-in");
    expect(actions.onFinished).toHaveBeenCalledWith({ instanceId: "grok", signedIn: true });
    expect(actions.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("opens an existing instance straight to its setup step", async () => {
    await using fixture = setup();
    const { render } = fixture;

    actions.providers = [snapshot("claudeAgent", "claudeAgent")];
    await render(actions.onOpenChange, {
      initialInstanceId: ProviderInstanceId.make("claudeAgent"),
    });

    expect(signInStep()?.textContent).toContain("remote-device/claudeAgent");
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain("Set up");
    expect(settingsHooks.mutate).not.toHaveBeenCalled();
  });

  it("preselects the requested driver", async () => {
    await using fixture = setup();
    const { render } = fixture;

    await render(actions.onOpenChange, {
      initialDriver: ProviderDriverKind.make("opencode"),
    });

    expect(radio("OpenCode").getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector('[role="dialog"] a')).toBeNull();
  });

  it("adds OpenRouter as its own choice with only an API key", async () => {
    await using fixture = setup();
    const { render } = fixture;

    await render();
    await act(async () => radio("OpenRouter").click());
    expect(radio("OpenRouter").getAttribute("aria-checked")).toBe("true");
    expect(radio("OpenCode").getAttribute("aria-checked")).toBe("false");
    await click("Next");
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("Enter an API key.");
    await type("#add-provider-api-key", " test-key ");
    await click("Next");
    await click("Next");
    await click("Add and set up");
    await vi.waitFor(() => expect(settingsHooks.mutate).toHaveBeenCalledTimes(1));
    expect(settingsHooks.mutate).toHaveBeenCalledWith({
      operation: "create",
      instanceId: "opencode_openrouter",
      instance: {
        driver: "opencode",
        enabled: true,
        displayName: "OpenRouter",
        environment: [
          { name: "OPENROUTER_API_KEY", value: "test-key", sensitive: true },
          {
            name: "OPENCODE_CONFIG_CONTENT",
            value: '{"enabled_providers":["openrouter"]}',
            sensitive: false,
          },
        ],
      },
    });
  });

  it("adds nothing when the OpenGateway model list cannot load", async () => {
    await using fixture = setup();
    const { render } = fixture;
    using _fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));

    await render();
    await act(async () => radio("OpenGateway").click());
    await type("#add-provider-api-key", "test-key");
    await click("Next");
    await click("Next");
    await click("Add and set up");
    await vi.waitFor(() =>
      expect(actions.toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Could not load OpenGateway models" }),
      ),
    );
    expect(settingsHooks.mutate).not.toHaveBeenCalled();
    expect(signInStep()).toBeNull();
  });

  it("chooses an unused identity for another account without replacing configured instances", async () => {
    await using fixture = setup();
    const { render } = fixture;

    settingsHooks.read.mockReturnValue({
      providerInstances: { codex_2: { driver: "codex", enabled: false } },
    });
    await render();
    await click("Configure manually");
    await click("Next");
    await click("Add and set up");
    expect(settingsHooks.mutate).toHaveBeenCalledWith({
      operation: "create",
      instanceId: "codex_3",
      instance: {
        driver: "codex",
        enabled: true,
        displayName: "Codex",
        config: { setupMode: "existing" },
      },
    });
  });

  it("awaits an atomic create before showing the setup step", async () => {
    await using fixture = setup();
    const { prepareCodexInstance } = fixture;

    const mutation = deferred<{ readonly _tag: "Success"; readonly value: unknown }>();
    settingsHooks.mutate.mockReturnValueOnce(mutation.promise);
    await prepareCodexInstance();
    await click("Add and set up");
    expect(signInStep()).toBeNull();

    await act(async () => mutation.resolve({ _tag: "Success", value: {} }));
    expect(actions.onOpenChange).not.toHaveBeenCalled();
    expect(signInStep()?.textContent).toContain("remote-device/codex_work");
    expect(settingsHooks.mutate).toHaveBeenCalledTimes(1);
    await click("Finish sign-in");
    expect(actions.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("keeps the dialog open when the atomic upsert fails", async () => {
    await using fixture = setup();
    const { prepareCodexInstance } = fixture;

    settingsHooks.mutate.mockResolvedValueOnce({ _tag: "Failure", cause: new Error("Conflict") });
    await prepareCodexInstance();
    await click("Add and set up");

    expect(actions.onOpenChange).not.toHaveBeenCalled();
    expect(actions.toast).toHaveBeenCalledWith(
      expect.objectContaining({ type: "error", title: "Could not add provider instance" }),
    );
    expect(button("Add and set up").disabled).toBe(false);
  });

  it("adds an instance with the selected environment's provider grant alone", async () => {
    await using fixture = setup();
    const { prepareCodexInstance } = fixture;

    await prepareCodexInstance();
    await click("Add and set up");

    expect(settingsHooks.mutate).toHaveBeenCalledWith({
      operation: "create",
      instanceId: "codex_work",
      instance: {
        driver: "codex",
        enabled: true,
        displayName: "Work",
        config: { setupMode: "existing" },
      },
    });
    expect(signInStep()?.textContent).toContain("remote-device/codex_work");
  });

  it("rejects a queued save after the provider grant is revoked", async () => {
    await using fixture = setup();
    const { render, prepareCodexInstance } = fixture;

    await prepareCodexInstance();
    const save = button("Add and set up");
    actions.canManageProviders = false;

    await act(async () => save.click());

    expect(settingsHooks.mutate).not.toHaveBeenCalled();
    expect(actions.toast).not.toHaveBeenCalled();
    expect(actions.onOpenChange).not.toHaveBeenCalled();
    await render();
    expect(button("Add and set up").disabled).toBe(true);
  });

  it("keeps a denied draft available when the provider grant arrives", async () => {
    await using fixture = setup();
    const { render, prepareCodexInstance } = fixture;

    actions.canManageProviders = false;
    await prepareCodexInstance();
    expect(button("Add and set up").disabled).toBe(true);
    expect(settingsHooks.mutate).not.toHaveBeenCalled();

    actions.canManageProviders = true;
    await render();
    expect(button("Add and set up").disabled).toBe(false);
    await click("Add and set up");
    expect(settingsHooks.mutate).toHaveBeenCalledOnce();
    expect(signInStep()).not.toBeNull();
  });
});

it("translates the open wizard without losing the provider identity being edited", async () => {
  await using _fixture = setup();
  actions.providers = [snapshot("codex", "codex", { auth: { status: "authenticated" } })];
  initializeI18n(() => {});
  const renderDialog = async (locale: string) => (
    <GTProvider locale={locale} translations={await getTranslationsSnapshot(locale)}>
      <AddProviderInstanceDialog
        open
        environmentId={remoteEnvironmentId}
        environmentLabel="QA host"
        onOpenChange={actions.onOpenChange}
      />
    </GTProvider>
  );
  await using screen = await renderScreen(await renderDialog("en"));
  await click("Configure manually");
  await type("#add-provider-label", "Work account");
  await screen.rerender(await renderDialog("zh"));
  await expect
    .element(page.getByRole("button", { name: "第 2 步，标识", exact: true }))
    .toHaveAttribute("aria-current", "step");
  await expect
    .element(page.getByRole("dialog").getByText("在 QA host 上添加账号或配置提供方。"))
    .toBeVisible();
  expect(document.querySelector<HTMLInputElement>("#add-provider-label")?.value).toBe(
    "Work account",
  );
  await userEvent.click(page.getByRole("button", { name: "第 1 步，提供方，Codex", exact: true }));
  await expect.element(page.getByRole("radio", { name: /Codex.*已登录/ })).toBeVisible();
  await screen.rerender(await renderDialog("en"));
  await expect.element(page.getByRole("radio", { name: /Codex.*Signed in/ })).toBeVisible();
});
