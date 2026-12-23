import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { BotProfile, EnvironmentId } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { cloneElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import "~/index.css";

const bots = vi.hoisted(() => ({
  roster: [] as Array<object>,
  mainWaiting: 0,
  pending: 0,
}));

vi.mock(import("@ntpo/shared/ntpoFeatures"), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    isNtpoFeatureEnabled: (feature) =>
      feature === "inAppBot" || original.isNtpoFeatureEnabled(feature),
  };
});
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useParams: () => ({}),
  useLocation: () => "/fleet",
  Link: ({
    children,
    to,
    params: _params,
    activeOptions: _activeOptions,
    ...props
  }: ComponentProps<"a"> & { to: string; params?: object; activeOptions?: object }) => (
    <a {...props} href={to}>
      {children}
    </a>
  ),
}));
vi.mock("../ui/tooltip", () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ render }: { render: ReactElement }) => cloneElement(render),
  TooltipPopup: () => null,
}));
vi.mock("../../state/decisionInbox", async () => {
  const { Atom } = await import("effect/reactivity");
  return { decisionInbox: { summaryAtom: Atom.make(() => ({ count: bots.pending, total: 3 })) } };
});
vi.mock("../ntpoBot/useBotRoster", () => ({ useBotRoster: () => ({ roster: bots.roster }) }));
vi.mock("../ntpoBot/useNtpoBotWaitingCount", () => ({
  useNtpoBotWaitingCount: () => bots.mainWaiting,
}));
vi.mock("../ntpoBot/useNtpoBotReadMenu", () => ({ useNtpoBotReadMenu: () => ({}) }));
vi.mock("../ntpoBot/useNtpoBotSession", () => ({ useNtpoBotEnabled: () => ({ enabled: false }) }));
vi.mock("~/state/entities", () => ({
  useThreadShell: () => null,
  useQuietThreadShell: () => null,
  resolveThreadDetailRef: () => null,
  useThreadVisibleTurnItems: () => [],
}));

vi.mock("../../hooks/useSettings", async (original) => ({
  ...(await original<typeof import("../../hooks/useSettings")>()),
  useClientSettingsHydrationStatus: () => "ready",
  useClientSettings: () => ({ order: ["bot", "fleet"], shown: ["bot", "decisions"], hidden: [] }),
}));
vi.mock("../../state/fleet", () => ({
  useFleetSummary: () => ({ machines: [], running: 7, attention: 2 }),
}));
vi.mock("./SidebarUpdatePill", () => ({
  SidebarUpdatePill: () => <button type="button" aria-label="Update" className="size-8" />,
}));

import { BotRailItem, DecisionsRailItem, DestinationRail } from "./DestinationRail";

const decodeProfile = Schema.decodeSync(BotProfile);
const environmentId = EnvironmentId.make("env-1");
const profile = (botId: string, name: string, role: "main" | "member" = "member") =>
  decodeProfile({
    botId,
    role,
    name,
    avatar: null,
    purpose: "",
    defaultModelSelection: null,
    defaultProjectId: null,
    environmentId,
    sessionThreadId: `thread-${botId}`,
    createdAt: "2026-11-07T00:00:00.000Z",
    updatedAt: "2026-11-07T00:00:00.000Z",
  });

function setup() {
  bots.roster = [
    { kind: "main", profile: profile("main", "Helper", "main") },
    { kind: "member", profile: profile("scout", "Scout") },
    { kind: "member", profile: profile("quiet", "Quiet") },
  ];
  bots.mainWaiting = 0;
}

it("keeps a single bot destination when members are added", async () => {
  setup();
  await using screen = await render(<BotRailItem active={false} />, { router: false });
  await expect.element(screen.getByRole("link", { name: "Helper", exact: true })).toBeVisible();
  expect(screen.getByRole("link").elements()).toHaveLength(1);
  bots.roster.push({ kind: "member", profile: profile("extra", "Extra") });
  await screen.rerender(<BotRailItem active />);
  await expect.element(screen.getByRole("link")).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link").elements()).toHaveLength(1);
});

it("the main rail link says waiting once, with the count", async () => {
  setup();
  bots.mainWaiting = 2;
  await using screen = await render(<BotRailItem active={false} />, { router: false });
  await expect
    .element(screen.getByRole("link", { name: "2 waiting for you, Helper", exact: true }))
    .toBeVisible();
});

it("keeps opted-in Decisions accessible with no pending requests", async () => {
  bots.pending = 0;
  await using empty = await render(<DecisionsRailItem active={false} />, { router: false });
  await expect.element(empty.getByRole("link")).toBeInTheDocument();
  await empty.rerender(<DecisionsRailItem active />);
  await expect.element(empty.getByRole("link")).toHaveAttribute("aria-current", "page");
  bots.pending = 2;
  const registry = AtomRegistry.make();
  await using pending = await render(
    <RegistryContext value={registry}>
      <DecisionsRailItem active={false} />
    </RegistryContext>,
    { router: false },
  );
  await expect.element(pending.getByRole("link")).toHaveTextContent("2");
  await pending.unmount();
  registry.dispose();
});

it("fits all shortcuts, pending counts and settings in the sidebar footer", async () => {
  setup();
  bots.pending = 3;
  vi.stubGlobal("reviewBridge", { offline: false, call: vi.fn(), onClose: () => () => {} });
  using _bridge = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const registry = AtomRegistry.make();
  await using screen = await render(
    <RegistryContext value={registry}>
      <div style={{ width: 240 }}>
        <DestinationRail />
      </div>
    </RegistryContext>,
    { router: false },
  );
  const nav = screen.getByRole("navigation").element();
  expect(nav.hasAttribute("data-destination-rail")).toBe(false);
  const links = screen.getByRole("link").elements();
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "/review",
    "/bot",
    "/fleet",
    "/decisions",
    "/settings",
  ]);
  expect(links[2]?.getAttribute("aria-current")).toBe("page");
  expect(links[2]?.textContent).toContain("9");
  expect(links[3]?.textContent).toContain("3");
  const rowCount = () => new Set(links.map((link) => link.getBoundingClientRect().top)).size;
  expect(rowCount()).toBe(1);
  expect(nav.scrollWidth).toBeLessThanOrEqual(nav.clientWidth);
  // Minimum sidebar width minus the footer padding.
  (nav as HTMLElement).style.width = "152px";
  expect(nav.scrollWidth).toBeLessThanOrEqual(nav.clientWidth);
  expect(rowCount()).toBe(2);
  await screen.unmount();
  registry.dispose();
});

it("keeps Reports and workspace navigation above the lists and only settings in the footer", async () => {
  setup();
  bots.pending = 0;
  vi.stubGlobal("reviewBridge", { offline: false, call: vi.fn(), onClose: () => () => {} });
  using _bridge = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  await using screen = await render(
    <>
      <DestinationRail placement="primary" />
      <DestinationRail placement="footer" />
    </>,
    { router: false },
  );
  const nav = screen.getByRole("navigation", { name: "App" });
  await expect.element(nav.getByRole("link", { name: "Reports" })).toHaveTextContent("Reports");
  expect(nav.getByRole("link", { name: "Home" }).query()).toBeNull();
  const fleet = nav.getByRole("link", { name: /Devices & runs/ });
  expect(fleet.element().textContent).toContain("Devices & runs");
  expect(fleet.element().textContent).toContain("9");
  await expect.element(fleet).toHaveAttribute("aria-current", "page");
  const footer = screen.getByRole("navigation", { name: "Settings" });
  await expect.element(footer.getByRole("link")).toHaveTextContent("Settings");
  expect(screen.getByRole("link").elements()).toHaveLength(4);
});
