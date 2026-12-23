import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import "../index.css";
import { SidebarInset } from "./ui/sidebar";
import { WorkspacePageHeader } from "./WorkspacePageHeader";
import { render } from "../../test/render";

vi.mock(import("../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@ntpo/shared/keybindings");
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "mod+b", command: "sidebar.toggle", when: "!terminalFocus" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});
// The thread list needs live environments; the shortcut lives in the shell around it.
vi.mock(import("./Sidebar"), () => ({ default: (() => null) as never }));

import { AppSidebarLayout } from "./AppSidebarLayout";

function withExpandedSidebar() {
  const reset = () => localStorage.removeItem("chat_thread_sidebar_open");
  reset();
  return { [Symbol.dispose]: reset };
}

describe("sidebar toggle shortcut", () => {
  it("leaves the key to a focused terminal when its rule excludes terminalFocus", async () => {
    await page.viewport(1280, 800);
    using _sidebar = withExpandedSidebar();
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    await using screen = await render(
      <AppSidebarLayout>
        <div data-terminal-owner="drawer">
          <textarea aria-label="Terminal input" />
        </div>
        <button type="button">Outside</button>
      </AppSidebarLayout>,
    );
    const wrapper = screen.container.querySelector('[data-slot="sidebar-wrapper"]')!;

    await userEvent.click(screen.getByRole("textbox", { name: "Terminal input" }));
    await userEvent.keyboard("{Control>}b{/Control}");
    expect(wrapper.getAttribute("data-sidebar-state")).toBe("expanded");

    await userEvent.click(screen.getByRole("button", { name: "Outside" }));
    await userEvent.keyboard("{Control>}b{/Control}");
    await vi.waitFor(() => expect(wrapper.getAttribute("data-sidebar-state")).toBe("collapsed"));
  });
});

it("frames the pane below the tabs only when the desktop sidebar is visible", async () => {
  await page.viewport(1280, 800);
  using _sidebar = withExpandedSidebar();
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
  await using screen = await render(
    <AppSidebarLayout>
      <SidebarInset>
        <WorkspacePageHeader className="border-b">Tabs</WorkspacePageHeader>
      </SidebarInset>
    </AppSidebarLayout>,
  );
  const pane = screen.container.querySelector("main")!;
  const header = screen.container.querySelector("header")!;
  const sidebar = screen.container.querySelector('[data-slot="sidebar-inner"]')!;
  const frame = () => getComputedStyle(pane, "::after");
  expect(getComputedStyle(header).backgroundColor).toBe(getComputedStyle(sidebar).backgroundColor);
  expect(getComputedStyle(sidebar.parentElement!).borderRightWidth).toBe("0px");
  expect(frame().top).toBe(`${header.offsetHeight - 1}px`);
  expect(frame().borderTopLeftRadius).toBe("14px");
  expect(frame().borderBottomLeftRadius).toBe("14px");
  expect(frame().pointerEvents).toBe("none");

  await userEvent.keyboard("{Control>}b{/Control}");
  await vi.waitFor(() => expect(frame().borderTopLeftRadius).toBe("0px"));
  expect(frame().borderLeftWidth).toBe("0px");
  expect(frame().borderTopWidth).toBe("1px");

  await page.viewport(600, 740);
  await vi.waitFor(() => expect(frame().content).toBe("none"));
});
