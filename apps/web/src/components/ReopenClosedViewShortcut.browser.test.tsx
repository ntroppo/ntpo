import type { ResolvedKeybindingsConfig, ScopedThreadRef } from "@ntpo/contracts";
import {
  compileResolvedKeybindingsConfig,
  DEFAULT_RESOLVED_KEYBINDINGS,
} from "@ntpo/shared/keybindings";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, render } from "../../test/render";

const state = vi.hoisted(() => ({
  keybindings: [] as ResolvedKeybindingsConfig,
  params: {} as Record<string, string>,
  workspaceAvailable: true,
  navigate: vi.fn(),
  openPreview: vi.fn(),
  setShortcuts: vi.fn(async () => undefined),
  toast: vi.fn(),
  projectsSidebarEnabled: true,
  updateClientSettings: vi.fn(async (_patch: { projectsSidebarEnabled: boolean }) => true),
  toggleSidebar: vi.fn(),
}));

vi.mock(import("./preview/openPreviewSession"), async (original) => ({
  ...(await original()),
  openPreviewSession: state.openPreview,
}));
vi.mock(import("@effect/atom-react"), async (original) => ({
  ...(await original()),
  useAtomValue: (() => state.keybindings) as never,
}));
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => state.navigate) as never,
  useParams: (() => state.params) as never,
  useLocation: (({ select }: { select: (location: { pathname: string }) => unknown }) =>
    select({ pathname: "/settings" })) as never,
}));
vi.mock(import("../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) => command) as never,
}));
vi.mock(import("../state/preview"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    previewEnvironment: { ...actual.previewEnvironment, open: state.openPreview as never },
  };
});
vi.mock(import("../connection/catalog"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  return {
    ...actual,
    environmentCatalog: {
      ...actual.environmentCatalog,
      catalogValueAtom: Atom.make({ isReady: true, entries: new Map([["remote", {}]]) }) as never,
    },
  };
});
vi.mock(import("../state/shell"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const live = Atom.make({ status: "live" });
  return {
    ...actual,
    environmentShell: { ...actual.environmentShell, stateValueAtom: (() => live) as never },
  };
});
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  readThreadShell: (() => ({ projectId: "project-1", worktreePath: null })) as never,
  readProject: (() =>
    state.workspaceAvailable ? { workspaceRoot: "/work/project" } : null) as never,
}));
vi.mock(import("./ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: state.toast } };
});

vi.mock(import("../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentIdentificationMode: (() => "none") as never,
  useLegacySidebarEnabled: () => state.projectsSidebarEnabled,
  updateClientSettings: state.updateClientSettings as never,
}));
vi.mock("./LegacySidebar", () => ({ default: () => null }));
vi.mock("./Sidebar", () => ({ default: () => null }));
vi.mock("./settings/SettingsSidebarNav", () => ({ SettingsSidebarNav: () => null }));
vi.mock("./sidebar/SidebarChrome", () => ({
  SidebarBrandWidthProbe: () => null,
  SidebarChromeHeader: () => null,
  SidebarCollapsedBrand: () => null,
}));
vi.mock("../hooks/useThreadVisitedMigration", () => ({ useThreadVisitedMigration: () => {} }));
vi.mock("./sidebar/mainAppLocation", async (original) => ({
  ...(await original<typeof import("./sidebar/mainAppLocation")>()),
  MainAppLocationTracker: () => null,
}));
vi.mock("./sidebar/DestinationRail", () => ({ DestinationRail: () => null }));
vi.mock("../panelAnimations", () => ({
  PanelAnimationSuppressionProvider: () => null,
  usePanelAnimationSettings: () => ({}),
  usePanelNavigationSuppression: () => false,
}));
vi.mock("./ui/sidebar", () => ({
  Sidebar: () => null,
  SidebarProvider: () => null,
  SidebarRail: () => null,
  SidebarTrigger: () => null,
  useSidebar: () => ({ toggleSidebar: state.toggleSidebar }),
  useSidebarVisibility: () => true,
}));
vi.mock("./ui/tooltip", () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: () => null,
  TooltipPopup: () => null,
}));

import { useClosedViewStore } from "../closedViewStore";
import {
  PULL_REQUESTS_PANEL_REF,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "../rightPanelStore";
import { useTerminalUiStateStore } from "../terminalUiStateStore";
import { writePullRequestListPreferences } from "./pullRequest/pullRequestListPreferences";
import { ReopenClosedViewShortcut } from "./ReopenClosedViewShortcut";
import { SidebarControl } from "./AppSidebarLayout";

const ref = { environmentId: "remote", threadId: "thread-1" } as ScopedThreadRef;
const snapshot = {
  threadId: ref.threadId,
  tabId: "closed-tab",
  navStatus: { _tag: "Success", url: "https://example.com", title: "Example" },
  canGoBack: false,
  canGoForward: false,
  updatedAt: "2026-09-22T12:00:00.000Z",
} as const;
const menuListeners = vi.hoisted(() => new Set<(action: string) => void>());
function menuAction(action: string) {
  for (const listener of menuListeners) listener(action);
}

function setup() {
  vi.clearAllMocks();
  Object.assign(state, {
    keybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    params: {},
    workspaceAvailable: true,
    projectsSidebarEnabled: true,
  });
  state.navigate.mockResolvedValue(undefined);
  state.openPreview.mockReset();
  state.updateClientSettings.mockImplementation(async (patch) => {
    state.projectsSidebarEnabled = patch.projectsSidebarEnabled;
    return true;
  });
  menuListeners.clear();
  useClosedViewStore.setState({ entries: [] });
  useRightPanelStore.setState({ byThreadKey: {}, userActionRevisionByThreadKey: {} });
  useTerminalUiStateStore.setState({
    terminalUiStateByThreadKey: {},
    suppressedTerminalIdsByThreadKey: {},
  });
}

async function renderShortcut(includeSidebar = false) {
  await using stack = new AsyncDisposableStack();
  stack.use(vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64"));
  window.desktopBridge = {
    preview: { setForwardedShortcuts: state.setShortcuts },
    onMenuAction: (listener: (action: string) => void) => {
      menuListeners.add(listener);
      return () => {
        menuListeners.delete(listener);
      };
    },
  } as unknown as NonNullable<typeof window.desktopBridge>;
  stack.defer(() => {
    delete window.desktopBridge;
  });
  const ui = () => (
    <>
      <ReopenClosedViewShortcut />
      {includeSidebar ? <SidebarControl onCollapsedBrandWidthChange={() => {}} /> : null}
    </>
  );
  const screen = stack.use(await render(ui()));
  const environment = stack.move();
  return {
    rerender: () => screen.rerender(ui()),
    router: screen.router!,
    append(element: HTMLElement) {
      document.body.append(element);
      environment.defer(() => element.remove());
      return element;
    },
    [Symbol.asyncDispose]: () => environment.disposeAsync(),
  };
}

function press(target: Element = document.body) {
  const event = new KeyboardEvent("keydown", {
    key: "T",
    ctrlKey: true,
    shiftKey: true,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

describe("root reopen shortcut", () => {
  it("skips obsolete browser entries and restores the previous diff", async () => {
    setup();
    const store = useClosedViewStore.getState();
    store.remember({ kind: "panel-tab", threadRef: ref, surface: { kind: "diff", id: "diff" } });
    store.remember({ kind: "browser", threadRef: ref, snapshot });
    await using _view = await renderShortcut();
    await act(() => {
      press();
    });
    expect(state.openPreview).not.toHaveBeenCalled();
    expect(useClosedViewStore.getState().entries).toEqual([]);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref).activeSurfaceId,
    ).toBe("diff");
  });

  it.each(["files", "file"] as const)(
    "keeps a failed %s restore retryable without blocking older history",
    async (kind) => {
      setup();
      const store = useClosedViewStore.getState();
      const older = store.remember({
        kind: "panel-tab",
        threadRef: ref,
        surface: { kind: "diff", id: "diff" },
      });
      const failed = store.remember({
        kind: "panel-tab",
        threadRef: ref,
        surface:
          kind === "files"
            ? { kind: "files", id: "files" }
            : {
                kind: "file",
                id: "file:src/app.ts",
                relativePath: "src/app.ts",
                revealLine: null,
                revealRequestId: 0,
              },
      });
      state.workspaceAvailable = false;
      state.openPreview.mockResolvedValue(AsyncResult.failure(Cause.fail(new Error("offline"))));
      await using _view = await renderShortcut();
      await act(() => {
        press();
      });
      expect(useClosedViewStore.getState().entries.map((entry) => entry.id)).toEqual([
        older,
        failed,
      ]);
      expect(state.navigate).not.toHaveBeenCalled();
      await act(() => {
        menuAction?.("view.reopenClosed");
      });
      expect(
        selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref).activeSurfaceId,
      ).toBe("diff");
      expect(useClosedViewStore.getState().entries.map((entry) => entry.id)).toEqual([failed]);
      state.workspaceAvailable = true;
      state.openPreview.mockResolvedValue(AsyncResult.success({ ...snapshot, tabId: "new-tab" }));
      await act(() => {
        press();
      });
      expect(
        selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref).activeSurfaceId,
      ).toBe(kind === "file" ? "file:src/app.ts" : "files");
      expect(useClosedViewStore.getState().entries).toEqual([]);
    },
  );

  it("does not install browser forwarding on old clients", async () => {
    setup();
    await using _view = await renderShortcut();
    expect(state.setShortcuts).not.toHaveBeenCalled();
  });

  it("ignores closed pull request tabs when the pullRequests feature is disabled", async () => {
    setup();
    window.localStorage.removeItem("t3.pullRequests.preferences");
    using _cleanup = {
      [Symbol.dispose]: () => window.localStorage.removeItem("t3.pullRequests.preferences"),
    };
    writePullRequestListPreferences({ involvement: "reviewing", state: "merged" });
    useClosedViewStore.getState().remember({
      kind: "panel-tab",
      threadRef: PULL_REQUESTS_PANEL_REF,
      surface: {
        id: "pull-request:remote:project-1:github.com:ntroppo/ntpo#42",
        kind: "pull-request",
        environmentId: "remote",
        projectId: "project-1",
        host: "github.com",
        repository: "ntroppo/ntpo",
        number: 42,
      },
    });

    const history = createMemoryHistory({
      initialEntries: ["/other?who=assigned&status=closed&q=login&host=linear.app"],
    });
    const root = createRootRoute({
      component: () => (
        <>
          <ReopenClosedViewShortcut />
          <Outlet />
        </>
      ),
    });
    const router = createRouter({
      history,
      routeTree: root.addChildren([
        createRoute({ getParentRoute: () => root, path: "other" }),
        createRoute({ getParentRoute: () => root, path: "pull-requests" }),
      ]),
    });
    state.navigate.mockImplementation(router.navigate);
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    await using _view = await render(<RouterProvider router={router} />, { router: false });

    await act(() => {
      press();
    });

    expect(router.state.location.pathname).toBe("/other");
  });

  it("toggles the activity view and back through its menu command", async () => {
    setup();
    await using screen = await renderShortcut(true);
    await act(() => menuAction("sidebar.toggleActivity"));
    expect(state.projectsSidebarEnabled).toBe(false);
    expect(state.updateClientSettings).toHaveBeenLastCalledWith({ projectsSidebarEnabled: false });
    expect(state.toggleSidebar).not.toHaveBeenCalled();

    await screen.rerender();
    await act(() => menuAction("sidebar.toggleActivity"));
    expect(state.projectsSidebarEnabled).toBe(true);
    expect(state.updateClientSettings).toHaveBeenLastCalledWith({ projectsSidebarEnabled: true });
    expect(state.updateClientSettings).toHaveBeenCalledTimes(2);

    await act(() => menuAction("sidebar.toggle"));
    expect(state.toggleSidebar).toHaveBeenCalledOnce();
    expect(state.updateClientSettings).toHaveBeenCalledTimes(2);
  });

  it("keeps the activity menu working after a shortcut remap", async () => {
    setup();
    state.keybindings = compileResolvedKeybindingsConfig([
      { key: "mod+shift+u", command: "sidebar.toggleActivity" },
    ]);
    await using _view = await renderShortcut(true);
    await act(() => menuAction("sidebar.toggleActivity"));
    expect(state.projectsSidebarEnabled).toBe(false);
    expect(state.toggleSidebar).not.toHaveBeenCalled();
  });
});
