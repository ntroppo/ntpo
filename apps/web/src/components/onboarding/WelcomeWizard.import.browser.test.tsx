import { page } from "vite-plus/test/browser";
import { researchLocaleScope } from "~/research/harness.testkit";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { RegistryContext } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthProvidersManageScope,
  EnvironmentId,
  ProjectId,
  type AgentSessionProjectCandidate,
  type AuthEnvironmentScope,
  type AuthSessionState,
} from "@ntpo/contracts";
import { AsyncResult, Atom } from "effect/reactivity";

import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { act, render } from "../../../test/render";

type SessionResult = AsyncResult.AsyncResult<AuthSessionState, Error>;
type Project = { id: ProjectId; environmentId: EnvironmentId; workspaceRoot: string };
type CreateProjectInput = {
  environmentId: EnvironmentId;
  input: { projectId: ProjectId; workspaceRoot: string };
};
type ImportThreadsInput = {
  environmentId: EnvironmentId;
  input: { windowDays?: number };
};
const state = vi.hoisted(() => ({
  cloud: false,
  discovery: vi.fn(),
  selectedEnvironment: "primary",
  addedEnvironments: [] as string[],
  sessions: new Map<string, unknown>(),
  projects: null as unknown,
  providers: null as unknown,
  config: null as unknown,
  candidates: [] as AgentSessionProjectCandidate[],
  createProject: vi.fn(),
  importThreads: vi.fn(),
  refreshProviders: vi.fn(),
  mutateProviderInstance: vi.fn(),
  connectPairing: vi.fn(),
  completeOnboarding: vi.fn(),
  onDone: vi.fn(),
  scan: vi.fn(),
  refreshScan: vi.fn(),
  waitForProject: vi.fn(),
}));

vi.mock(import("@ntpo/client-runtime/state/session"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    createEnvironmentSessionAtoms: ((runtime: never) => ({
      ...actual.createEnvironmentSessionAtoms(runtime),
      sessionStateAtom: (id: EnvironmentId) => state.sessions.get(id),
    })) as never,
  };
});
vi.mock(import("../../cloud/publicConfig"), async (original) => ({
  ...(await original()),
  hasCloudPublicConfig: () => state.cloud,
}));
vi.mock(import("../../onboarding/firstRun"), async (original) => ({
  ...(await original()),
  completeOnboarding: state.completeOnboarding,
}));
vi.mock("@clerk/react", () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: true }) }));
vi.mock("../clerk/useNtpoConnectAuthPrompt", () => ({
  useNtpoConnectAuthPrompt: () => ({ openAuthPrompt: vi.fn() }),
}));
vi.mock("../cloud/CloudEnvironmentConnectList", () => ({
  CloudEnvironmentConnectRows: ({ onDiscoveryReady }: { onDiscoveryReady: () => void }) => {
    state.discovery(onDiscoveryReady);
    return null;
  },
}));
vi.mock(import("../../state/environments"), async (original) => {
  const environment = (environmentId: string) => ({
    environmentId,
    label: environmentId,
    connection: { phase: "connected" },
    entry: { enabled: true, target: { _tag: "DirectConnectionTarget" } },
  });
  const primary = environment("primary");
  return {
    ...(await original()),
    usePrimaryEnvironment: (() => primary) as never,
    useEnvironments: (() => ({
      environments: [state.selectedEnvironment, ...state.addedEnvironments].map(environment),
    })) as never,
  };
});
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => state.providers) as never,
      configValueAtom: (() => state.config) as never,
      refreshProviders: "refreshProviders" as never,
      mutateProviderInstance: "mutateProviderInstance" as never,
    },
  };
});
vi.mock(import("../../state/entities"), async (original) => {
  const { useAtomValue } = await import("@effect/atom-react");
  return {
    ...(await original()),
    useProjects: (() => useAtomValue(state.projects as Atom.Atom<Project[]>)) as never,
    readProjects: (() => appAtomRegistry.get(state.projects as Atom.Atom<Project[]>)) as never,
    waitForProject: ((ref: unknown) => state.waitForProject(ref)) as never,
  };
});
vi.mock(import("../../state/projects"), async (original) => ({
  ...(await original()),
  projectEnvironment: { create: "createProject" } as never,
}));
vi.mock(import("../../state/agentSessions"), async (original) => ({
  ...(await original()),
  agentSessionImport: "importThreads" as never,
}));
vi.mock(import("../../onboarding/useProjectScans"), async (original) => ({
  ...(await original()),
  useProjectScans: (ids: readonly EnvironmentId[], windowDays?: number) =>
    ids.map((environmentId) => {
      state.scan({ environmentId, windowDays });
      return {
        environmentId,
        data: { candidates: state.candidates, truncated: false } as never,
        isPending: false,
        error: null,
        refresh: state.refreshScan,
      };
    }),
}));
vi.mock(import("../../connection/onboarding"), async (original) => ({
  ...(await original()),
  connectPairing: "connectPairing" as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((
    command: "createProject" | "importThreads" | "refreshProviders" | "connectPairing",
  ) => state[command]) as never,
}));
vi.mock(import("../../research/onboarding/OnboardingSshSection"), () => ({
  OnboardingSshSection: () => <></>,
}));
vi.mock(import("../settings/ChatGptWelcomeCoordinator"), async (original) => ({
  ...(await original()),
  ChatGptWelcomeCoordinator: () => <></>,
}));
vi.mock(import("../settings/MemoryGenerationSettings"), () => ({
  MemoryGenerationSettings: () => <></>,
}));
vi.mock(import("./MemorySharingChoice"), () => ({ MemorySharingChoice: () => null }));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import ko from "../../i18n/translations/ko.json";
import { ToastProvider } from "../ui/toast";
import { WelcomeWizard } from "./WelcomeWizard";

const primaryId = EnvironmentId.make("primary");
const remoteId = EnvironmentId.make("remote");
const permissionMessage = "This connection cannot import projects or thread history.";

function session(scopes: ReadonlyArray<AuthEnvironmentScope>): AuthSessionState {
  return {
    authenticated: true,
    scopes: [AuthOrchestrationReadScope, ...scopes],
    auth: {
      policy: "remote-reachable",
      bootstrapMethods: ["one-time-token"],
      sessionMethods: ["bearer-access-token"],
      sessionCookieName: "ntpo_session",
    },
  };
}

function sessionAtom(environmentId: EnvironmentId) {
  return state.sessions.get(environmentId) as Atom.Writable<SessionResult>;
}

function projectsAtom() {
  return state.projects as Atom.Writable<ReadonlyArray<Project>>;
}

function setGrant(environmentId: EnvironmentId, allowed: boolean) {
  appAtomRegistry.set(
    sessionAtom(environmentId),
    AsyncResult.success(session(allowed ? [AuthOrchestrationOperateScope] : [])),
  );
}

const NOW = Date.parse("2026-01-01T00:00:00.000Z");

function candidate(path: string): AgentSessionProjectCandidate {
  return {
    path,
    title: path.split("/").at(-1)!,
    sources: ["codex"],
    threadCount: 10,
    lastActiveAt: new Date(NOW - 60_000).toISOString(),
    alreadyImported: false,
  };
}

function recordProject({ environmentId, input }: CreateProjectInput) {
  appAtomRegistry.set(projectsAtom(), [
    ...appAtomRegistry.get(projectsAtom()),
    { id: input.projectId, environmentId, workspaceRoot: input.workspaceRoot },
  ]);
  return AsyncResult.success(undefined);
}

function waitForRecordedProject(ref: { environmentId: EnvironmentId; projectId: string }) {
  const find = () =>
    appAtomRegistry
      .get(projectsAtom())
      .find(
        (project) => project.id === ref.projectId && project.environmentId === ref.environmentId,
      );
  return new Promise<Project>((resolve) => {
    const current = find();
    if (current) return resolve(current);
    const unsubscribe = appAtomRegistry.subscribe(projectsAtom(), () => {
      const project = find();
      if (!project) return;
      unsubscribe();
      resolve(project);
    });
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function pageText() {
  return document.body.textContent ?? "";
}

function button(label: string) {
  const found = [...document.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === label,
  );
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}

async function click(label: string) {
  const target = button(label);
  expect(target.disabled).toBe(false);
  await act(async () => target.click());
}

async function mountImport(remote = false, korean = false) {
  state.selectedEnvironment = remote ? "remote" : "primary";
  await using stack = new AsyncDisposableStack();
  const wizard = (
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomeWizard localAvailable={false} onDone={state.onDone} />
    </RegistryContext.Provider>
  );
  const screen = stack.use(
    await render(
      korean ? (
        <GTProvider locale="ko" translations={{ ko }}>
          <ToastProvider>{wizard}</ToastProvider>
        </GTProvider>
      ) : (
        wizard
      ),
    ),
  );
  await click("Continue");
  await click("Continue");
  await click("Continue");
  expect(pageText()).toContain("Import your projects");
  stack.move();
  return screen;
}

function setup() {
  const now = vi.spyOn(Date, "now").mockReturnValue(NOW);
  state.addedEnvironments = [];
  state.selectedEnvironment = "primary";
  state.cloud = false;
  state.discovery.mockReset();
  state.sessions.clear();
  for (const id of [primaryId, remoteId]) {
    state.sessions.set(
      id,
      Atom.make<SessionResult>(AsyncResult.success(session([AuthOrchestrationOperateScope]))).pipe(
        Atom.keepAlive,
      ),
    );
  }
  state.projects = Atom.make<ReadonlyArray<Project>>([]).pipe(Atom.keepAlive);
  state.providers = Atom.make<ReadonlyArray<never>>([]).pipe(Atom.keepAlive);
  state.config = Atom.make(null).pipe(Atom.keepAlive);
  state.candidates = [candidate("/projects/first"), candidate("/projects/second")];
  state.createProject
    .mockReset()
    .mockImplementation(async (input: CreateProjectInput) => recordProject(input));
  state.importThreads
    .mockReset()
    .mockResolvedValue(AsyncResult.success({ importedCount: 1, skippedCount: 0 }));
  state.mutateProviderInstance.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.refreshProviders.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.connectPairing.mockReset().mockResolvedValue(AsyncResult.success(remoteId));
  state.completeOnboarding.mockReset().mockResolvedValue(undefined);
  state.onDone.mockReset();
  state.scan.mockReset();
  state.refreshScan.mockReset();
  state.waitForProject.mockReset().mockImplementation(waitForRecordedProject);
  return now;
}

it("keeps the project selection after going back a stage", async () => {
  using _now = setup();
  await using _screen = await mountImport();
  await click("Select none");
  expect(pageText()).toContain("0 of 2 selected");

  await click("Back");
  await click("Back");
  await click("Continue");
  await click("Continue");
  expect(pageText()).toContain("Import your projects");
  expect(pageText()).toContain("0 of 2 selected");
});

it("explains why nothing is selected when no conversation matches the window", async () => {
  using _now = setup();
  state.candidates = [
    {
      ...candidate("/projects/older"),
      lastActiveAt: "2025-01-01T00:00:00.000Z",
    },
  ];
  await using _screen = await mountImport();

  expect(pageText()).toContain("0 of 1 selected");
  expect(pageText()).toContain("No conversations were found in this window.");
});

it("shows the paths of selected folders that are not repositories", async () => {
  using _now = setup();
  state.candidates = [{ ...candidate("/scratch/notes"), git: null }];
  await using _screen = await mountImport();

  expect(pageText()).toContain("1 of 1 selected");
  await vi.waitFor(() => expect(pageText()).toContain("/scratch/notes"));
});

it("ticks the recent projects of a computer added after the selection changed", async () => {
  using _now = setup();
  await using _screen = await mountImport();
  await click("Select none");

  state.addedEnvironments = ["remote"];
  await click("Back");
  await click("Back");
  await click("Back");
  await click("Continue");
  await click("Continue");
  await click("Continue");
  expect(pageText()).toContain("2 of 4 selected");

  await click("Import 2 projects");
  const created = state.createProject.mock.calls as Array<[CreateProjectInput]>;
  expect(created.map(([call]) => call.environmentId)).toEqual([remoteId, remoteId]);
});

it("imports the conversation window chosen in the projects step", async () => {
  using _now = setup();
  await using _screen = await mountImport();

  const trigger = document.querySelector<HTMLElement>('[aria-label="Conversation import window"]');
  expect(trigger).not.toBeNull();
  await act(async () => trigger?.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((element) =>
    element.textContent?.includes("Last 90 days"),
  );
  expect(option).toBeDefined();
  await act(async () => option?.click());

  await click("Import 2 projects");
  const calls = state.importThreads.mock.calls as Array<[ImportThreadsInput]>;
  expect(calls).toHaveLength(2);
  expect(calls.every(([call]) => call.input.windowDays === 90)).toBe(true);
  expect(state.scan).toHaveBeenCalledWith({ environmentId: primaryId, windowDays: 90 });
});

it("rechecks after project creation and can retry its history without recreating the project", async () => {
  using _now = setup();
  const creation = deferred<void>();
  state.createProject.mockImplementationOnce(async (input: CreateProjectInput) => {
    await creation.promise;
    return recordProject(input);
  });
  await using _screen = await mountImport();
  await click("Import 2 projects");
  expect(state.createProject).toHaveBeenCalledOnce();
  await act(async () => {
    setGrant(primaryId, false);
    creation.resolve();
    await creation.promise;
  });
  expect(state.importThreads).not.toHaveBeenCalled();
  expect(state.createProject).toHaveBeenCalledOnce();
  expect(state.onDone).not.toHaveBeenCalled();
  expect(pageText()).toContain(permissionMessage);

  await act(async () => setGrant(primaryId, true));
  await click("Import 2 projects");
  expect(state.createProject).toHaveBeenCalledTimes(2);
  expect(state.importThreads).toHaveBeenCalledTimes(2);
  expect(state.onDone).toHaveBeenCalledOnce();
});

it("completes accepted imports when permission is revoked after the final server write", async () => {
  using _now = setup();
  state.candidates = state.candidates.slice(0, 1);
  const imported = deferred<{ importedCount: number; skippedCount: number }>();
  state.importThreads.mockImplementationOnce(async () =>
    AsyncResult.success(await imported.promise),
  );
  await using _screen = await mountImport();
  await click("Import 1 project");
  await act(async () => {
    setGrant(primaryId, false);
    imported.resolve({ importedCount: 1, skippedCount: 0 });
    await imported.promise;
  });
  expect(state.createProject).toHaveBeenCalledOnce();
  expect(state.importThreads).toHaveBeenCalledOnce();
  expect(state.completeOnboarding).toHaveBeenCalledOnce();
  expect(state.onDone).toHaveBeenCalledOnce();
});

vi.mock("@ntpo/shared/ntpoConnect", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ntpo/shared/ntpoConnect")>()),
  isNtpoConnectEnabled: () => true,
}));

it("finishes setup without landing when the imported project never reaches the client", async () => {
  using _now = setup();
  state.candidates = state.candidates.slice(0, 1);

  state.createProject.mockResolvedValue(AsyncResult.success(undefined));
  state.waitForProject.mockRejectedValue(new Error("The project did not appear."));
  state.completeOnboarding.mockRejectedValueOnce(new Error("offline"));
  await using _screen = await mountImport();

  await click("Import 1 project");
  await vi.waitFor(() => expect(state.completeOnboarding).toHaveBeenCalledOnce());

  await vi.waitFor(() => expect(button("Import 1 project").disabled).toBe(false));
  expect(state.onDone).not.toHaveBeenCalled();

  await click("Import 1 project");
  await vi.waitFor(() => expect(state.onDone).toHaveBeenCalledOnce());
  expect(state.onDone).toHaveBeenCalledWith(undefined);
});

it("counts completed projects while the remaining history import is pending", async () => {
  using _now = setup();
  const pending = deferred<{ importedCount: number; skippedCount: number }>();
  state.importThreads
    .mockResolvedValueOnce(
      AsyncResult.success({
        importedCount: 0,
        skippedCount: 1,
        skippedThreads: [{ thread: "demo", reason: "Transcript changed during import." }],
      }),
    )
    .mockImplementationOnce(async () => AsyncResult.success(await pending.promise));
  await using _screen = await mountImport();
  await click("Import 2 projects");
  await vi.waitFor(() => expect(pageText()).toContain("1 of 2 projects processed"));
  await act(async () => {
    pending.resolve({ importedCount: 1, skippedCount: 0 });
    await pending.promise;
  });
  await vi.waitFor(() => expect(state.onDone).toHaveBeenCalledOnce());
});

it("translates skipped-thread reasons from the server", async () => {
  using _now = setup();
  state.importThreads.mockResolvedValue(
    AsyncResult.success({
      importedCount: 1,
      skippedCount: 4,
      skippedDetailsOmitted: 3,
      skippedThreads: [{ thread: "Example", reason: "Transcript changed during import." }],
    }),
  );
  await using _screen = await mountImport(false, true);
  await click("Import 2 projects");
  await vi.waitFor(() => expect(pageText()).toContain("Some history was not imported"));
  await click("Show details");
  await vi.waitFor(() => expect(pageText()).toContain("가져오는 동안 대화 기록이 변경됐어요."));
  expect(pageText()).toContain("그 외 6개");
});

import { GTProvider, getTranslationsSnapshot } from "gt-react";

import { initializeI18n } from "../../i18n/initializeI18n";

it("updates the computer pairing action with the onboarding language", async () => {
  initializeI18n(() => {});
  using _fixture = setup();
  const content = (
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomeWizard localAvailable={false} onDone={state.onDone} />
    </RegistryContext.Provider>
  );
  await using screen = await render(content);
  for (const [locale, expected] of [["zh", "添加计算机"]] as const) {
    const translations = await getTranslationsSnapshot(locale);
    await screen.rerender(
      <GTProvider locale={locale} translations={translations}>
        {content}
      </GTProvider>,
    );
    await expect.element(screen.getByText(expected, { exact: true }).first()).toBeVisible();
  }
});

it("keeps an explicitly unchecked computer unchecked across disappearance and rediscovery", async () => {
  using _now = setup();
  const view = () => (
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomeWizard localAvailable={false} onDone={state.onDone} />
    </RegistryContext.Provider>
  );
  state.addedEnvironments = ["remote"];
  await using screen = await render(view());
  const remote = screen.getByRole("checkbox", { name: /remote/ });
  await expect.element(remote).toBeChecked();
  await remote.click();
  state.addedEnvironments = [];
  await screen.rerender(view());
  await expect.element(remote).not.toBeInTheDocument();
  state.addedEnvironments = ["remote", "second"];
  await screen.rerender(view());
  await expect.element(remote).not.toBeChecked();
  await expect.element(screen.getByRole("checkbox", { name: /second/ })).toBeChecked();
});

it("shows the translated product label and guidance after cloud discovery", async () => {
  using _now = setup();
  state.cloud = true;
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <GTProvider locale="ko" translations={{ ko }}>
        <WelcomeWizard localAvailable={false} onDone={state.onDone} />
      </GTProvider>
    </RegistryContext.Provider>,
  );
  await expect.element(screen.getByText("ntpo Connect", { exact: true })).toBeVisible();
  await act(() => state.discovery.mock.lastCall?.[0]());
  await expect
    .element(
      screen.getByText("ntpo를 계속 실행해 둬 주세요. 위에서 설정할 컴퓨터를 선택해 주세요."),
    )
    .toBeVisible();
});

it("starts on this PC with AI choices, no setup tracker, no automatic import", async () => {
  using _now = setup();
  using _locale = researchLocaleScope("ko");
  await page.viewport(880, 640);
  state.providers = Atom.make(
    ["codex", "claudeAgent", "grok"].map((driver) => ({
      driver,
      instanceId: driver,
      displayName: driver,
      installed: true,
      enabled: true,
      status: "ready",
      auth: { status: "authenticated" },
      models: [{ slug: "test", isDefault: true }],
    })),
  ).pipe(Atom.keepAlive);
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomeWizard localAvailable onDone={state.onDone} />
    </RegistryContext.Provider>,
  );
  expect(pageText()).not.toContain("Connect your computers");
  expect(document.querySelector('[aria-label="Setup progress"]')).toBeNull();
  expect(pageText()).toContain("ChatGPT");
  expect(pageText()).toContain("Grok Build");
  expect(pageText()).toContain("Antigravity");
  expect(state.connectPairing).not.toHaveBeenCalled();
  document.documentElement.classList.add("dark");
  try {
    await captureBoard("first-ai");
    await page.viewport(390, 705);
    await captureBoard("first-ai-mobile");
  } finally {
    document.documentElement.classList.remove("dark");
  }
  await screen.getByRole("button", { name: "Grok Build", exact: true }).click();
  await vi.waitFor(() => expect(state.onDone).toHaveBeenCalled());
  expect(state.createProject).not.toHaveBeenCalled();
});

it("blocks setup of enabled and disabled managed providers without permission", async () => {
  using _now = setup();
  using _locale = researchLocaleScope("ko");
  setGrant(primaryId, false);
  state.config = Atom.make({ settings: { providerInstances: {} } }).pipe(Atom.keepAlive);
  state.providers = Atom.make([
    {
      driver: "cursor",
      instanceId: "cursor",
      enabled: true,
      installed: false,
      status: "error",
      auth: { status: "unknown" },
      models: [],
    },
  ]).pipe(Atom.keepAlive);
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomeWizard localAvailable onDone={state.onDone} />
    </RegistryContext.Provider>,
  );
  await screen.getByRole("button", { name: "Cursor", exact: true }).click();
  expect(pageText()).toContain("이 계정에서는 이 AI 설정을 변경할 수 없어요.");
  await screen.getByRole("button", { name: "다른 AI 선택" }).click();
  await screen.getByRole("button", { name: "OpenCode", exact: true }).click();
  await expect.element(screen.getByRole("button", { name: "사용하기" })).toBeDisabled();
  await screen.getByRole("button", { name: "뒤로" }).click();
  await screen.getByRole("button", { name: "나중에 설정" }).click();
  await vi.waitFor(() => expect(state.onDone).toHaveBeenCalledOnce());
});

it("enables only the AI explicitly confirmed on the primary PC", async () => {
  using _now = setup();
  using _locale = researchLocaleScope("ko");
  appAtomRegistry.set(
    sessionAtom(primaryId),
    AsyncResult.success(session([AuthProvidersManageScope])),
  );
  state.config = Atom.make({ settings: { providerInstances: {} } }).pipe(Atom.keepAlive);
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomeWizard localAvailable onDone={state.onDone} />
    </RegistryContext.Provider>,
  );
  await screen.getByRole("button", { name: "Cursor", exact: true }).click();
  expect(state.mutateProviderInstance).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "사용하기" }).click();
  expect(state.mutateProviderInstance).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      environmentId: primaryId,
      input: expect.objectContaining({
        providerInstanceMutation: expect.objectContaining({
          instanceId: "cursor",
          expectedInstance: null,
          instance: expect.objectContaining({ enabled: true, driver: "cursor" }),
        }),
      }),
    }),
  );
  expect(state.onDone).not.toHaveBeenCalled();
});
