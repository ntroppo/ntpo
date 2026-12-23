import { act, useSyncExternalStore, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

vi.mock(import("@ntpo/shared/ntpoFeatures"), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    isNtpoFeatureEnabled: (feature) =>
      feature === "inAppBot" || original.isNtpoFeatureEnabled(feature),
  };
});
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useLocation: ({ select }: { select: (location: { pathname: string }) => unknown }) =>
    select({ pathname: "/" }),
  useParams: () => ({}),
  useRouter: () => ({ state: { location: { pathname: "/", search: {} } } }),
  Link: ({ to, ...props }: ComponentProps<"a"> & { to: string }) => <a href={to} {...props} />,
}));

const botState = vi.hoisted(() => ({ count: undefined as number | undefined }));
const countListeners = new Set<() => void>();
function setCount(count: number | undefined) {
  botState.count = count;
  for (const listener of countListeners) listener();
}
vi.mock("../ntpoBot/useNtpoBotWaitingCount", () => ({
  useNtpoBotWaitingCount: () =>
    useSyncExternalStore(
      (listener) => {
        countListeners.add(listener);
        return () => countListeners.delete(listener);
      },
      () => botState.count,
    ),
  useMarkNtpoBotRead: () => null,
}));

import { publishSidebarPriorityCount } from "../Sidebar.logic";
import {
  SidebarBrandWidthProbe,
  SidebarChromeHeader,
  SidebarCollapsedBrand,
  SidebarUtilityMenu,
} from "./SidebarChrome";

const brandState = vi.hoisted(() => ({
  channel: "stable" as "stable" | "dev",
  mode: "pill" as "pill" | "none",
  realToggles: false,
}));
vi.mock("./brandChannel", () => ({ currentBrandChannel: () => brandState.channel }));
vi.mock("../../hooks/useSettings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/useSettings")>()),
  useEnvironmentIdentificationMode: () => brandState.mode,
  useLegacySidebarEnabled: () => false,
}));
vi.mock("../ui/sidebar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../ui/sidebar")>()),
  useSidebar: () => ({ isMobile: false }),
  SidebarTrigger: () => <button aria-label="Toggle main sidebar" />,
}));
vi.mock("./DestinationRail", () => ({
  DestinationRail: ({ badge }: { badge?: React.ReactNode }) => <nav>{badge}</nav>,
}));
vi.mock("./SidebarViewToggles", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./SidebarViewToggles")>();
  return {
    ...actual,
    SidebarViewToggles: () => (brandState.realToggles ? <actual.SidebarViewToggles /> : null),
  };
});

let root: Root | undefined;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  botState.count = undefined;
  brandState.channel = "stable";
  brandState.mode = "pill";
  brandState.realToggles = false;
  publishSidebarPriorityCount(0);
});

afterEach(async () => {
  await act(() => root?.unmount());
  container?.remove();
  root = undefined;
  publishSidebarPriorityCount(null);
  vi.unstubAllGlobals();
});

async function renderBrand(visible: boolean) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(() => {
    root?.render(<SidebarCollapsedBrand visible={visible} onWidthChange={() => {}} />);
  });
}

it("renders a non-interactive measurement copy while the sidebar is expanded", async () => {
  await renderBrand(false);
  const wrapper = container.querySelector("[data-collapsed-brand]");
  expect(wrapper?.classList.contains("invisible")).toBe(true);
  expect(wrapper?.getAttribute("aria-hidden")).toBe("true");
  expect(container.querySelector("a, button, [tabindex]")).toBeNull();
  expect(container.querySelector('[class*="no-drag"]')).toBeNull();
  expect(container.textContent?.trim()).toBe("");
});

it.each([true, false])(
  "opens waiting requests directly, only when needed (collapsed %s)",
  async (collapsed) => {
    await renderBrand(collapsed);
    if (!collapsed) await act(() => root?.render(<SidebarChromeHeader isElectron />));
    expect(container.querySelector("a")).toBeNull();
    await act(() => setCount(3));
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/bot");
    expect(link?.getAttribute("aria-label")).toContain("3");
    expect(link?.classList.contains("[-webkit-app-region:no-drag]")).toBe(true);
    link?.focus();
    expect(document.activeElement).toBe(link);
    await act(() => setCount(0));
    expect(container.querySelector("a")).toBeNull();
  },
);

it("reserves space only for visible controls and pending counts in the width probes", async () => {
  await renderBrand(false);
  await act(() =>
    root?.render(
      <>
        <SidebarBrandWidthProbe onWidthChange={() => {}} />
        <SidebarCollapsedBrand visible={false} onWidthChange={() => {}} />
      </>,
    ),
  );
  expect(container.textContent?.trim()).toBe("New chat");
  await act(() => setCount(101));
  expect(container.textContent?.trim()).toBe("101New chat101");
  expect(container.querySelector("a, button, [tabindex]")).toBeNull();
  await act(() => setCount(undefined));
  expect(container.textContent?.trim()).toBe("New chat");
});

it("renders the sidebar toggle, ghost New chat button, and icon-only Add project button without history or activity controls", async () => {
  await renderBrand(false);
  await act(() => root?.render(<SidebarChromeHeader isElectron />));
  const buttons = Array.from(container.querySelectorAll("button")).map(
    (button) => button.getAttribute("aria-label") ?? button.textContent?.trim(),
  );
  expect(buttons).toEqual(["Toggle main sidebar", "New chat", "Add project"]);
  expect(container.querySelector('[aria-label="Go back"]')).toBeNull();
  expect(container.querySelector('[aria-label="Go forward"]')).toBeNull();
  expect(container.querySelector('[aria-label*="activity view"]')).toBeNull();
  expect(container.querySelector('[aria-label*="ntpo bot"]')).toBeNull();
  expect(container.querySelector('[aria-label="Search threads"]')).toBeNull();
});

it.each([
  ["dev", "pill", "Dev"],
  ["dev", "none", null],
  ["stable", "pill", null],
] as const)(
  "respects the %s badge policy in %s mode in the footer and beside the collapsed toggle",
  async (channel, mode, label) => {
    brandState.channel = channel;
    brandState.mode = mode;
    await renderBrand(false);
    await act(() =>
      root?.render(
        <>
          <div data-placement="expanded">
            <SidebarChromeHeader isElectron />
            <SidebarUtilityMenu />
          </div>
          <div data-placement="collapsed">
            <SidebarCollapsedBrand visible onWidthChange={() => {}} />
          </div>
          <div data-placement="expanded-probe">
            <SidebarBrandWidthProbe onWidthChange={() => {}} />
          </div>
          <div data-placement="collapsed-probe">
            <SidebarCollapsedBrand visible={false} onWidthChange={() => {}} />
          </div>
        </>,
      ),
    );
    const placements = container.querySelectorAll("[data-placement]");
    expect(placements).toHaveLength(4);
    for (const placement of placements) {
      const pill = placement.querySelector('[data-environment-identification="pill"]');
      const expectedLabel =
        placement.getAttribute("data-placement") === "expanded-probe" ? null : label;
      expect(pill?.textContent ?? null).toBe(expectedLabel);
      expect(placement.textContent).not.toContain("ntpo");
    }
    for (const placement of Array.from(placements).slice(0, 2)) {
      const pill = placement.querySelector('[data-environment-identification="pill"]');
      if (pill) {
        expect(pill.closest('[aria-hidden="true"]')).toBeNull();
        expect(pill.closest('[class*="no-drag"]')).toBeNull();
      }
    }
    const expandedHeader = placements[0]?.firstElementChild;
    expect(expandedHeader?.querySelector('[data-environment-identification="pill"]')).toBeNull();
    expect(expandedHeader?.classList.contains("drag-region")).toBe(true);
    expect(expandedHeader?.firstElementChild?.matches('span[aria-hidden="true"]')).toBe(
      label !== null,
    );
    expect(placements[1]?.querySelector('span[aria-hidden="true"].h-0\\.5')).toBeNull();
  },
);
