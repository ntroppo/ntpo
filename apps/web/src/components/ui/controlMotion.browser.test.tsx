import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { CollapsibleRegion, DisclosureChevron } from "./collapsible";
import { Tabs, TabsList, TabsPanel, TabsTab } from "./tabs";
import { Toggle, ToggleGroup } from "./toggle-group";

// The browser suite normally disables CSS transitions. Respect the system setting here.
function withMotion(): Disposable {
  const style = document.querySelector<HTMLStyleElement>("style[data-test-no-motion]")!;
  style.disabled = true;
  return { [Symbol.dispose]: () => void (style.disabled = false) };
}

function marker(group: Element) {
  const indicator = group.querySelector<HTMLElement>("[data-selection-indicator]");
  if (!indicator) throw new Error("Missing selection indicator");
  return indicator;
}

async function expectAligned(mark: HTMLElement, item: Element) {
  await expect
    .poll(() => {
      const actual = mark.getBoundingClientRect();
      const expected = item.getBoundingClientRect();
      return Math.max(
        Math.abs(actual.x - expected.x),
        Math.abs(actual.y - expected.y),
        Math.abs(actual.width - expected.width),
      );
    })
    .toBeLessThan(1.1);
}

it("follows unequal labels, rapid changes and empty selection without activating disabled items", async () => {
  using _motion = withMotion();
  await using screen = await render(
    <ToggleGroup aria-label="Mode" defaultValue={["a"]}>
      <Toggle value="a">A</Toggle>
      <Toggle value="b">Research design</Toggle>
      <Toggle value="c" disabled>
        Unavailable
      </Toggle>
    </ToggleGroup>,
  );
  const group = screen.getByRole("group", { name: "Mode" }).element();
  const mark = marker(group);
  const first = screen.getByRole("button", { name: "A", exact: true });
  const second = screen.getByRole("button", { name: "Research design" });
  await document.fonts.ready;
  await expectAligned(mark, first.element());
  await second.click();
  expect(mark.hasAttribute("data-slide")).toBe(true);
  expect(getComputedStyle(mark).transitionDuration).toBe(
    matchMedia("(prefers-reduced-motion: reduce)").matches ? "0s" : "0.2s",
  );
  await expect.element(screen.getByRole("button", { name: "Unavailable" })).toBeDisabled();
  await first.click();
  await second.click();
  await expectAligned(mark, second.element());
  await second.click();
  expect(mark.hidden).toBe(true);
  (first.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(second).toHaveFocus();
  await userEvent.keyboard(" ");
  await expect.element(second).toHaveAttribute("aria-pressed", "true");
  await expectAligned(mark, second.element());
});

it("preserves independent checks in a multiple selection", async () => {
  await using screen = await render(
    <ToggleGroup aria-label="Run on" multiple variant="outline" size="sm" defaultValue={["m"]}>
      <Toggle value="m">Mon</Toggle>
      <Toggle value="t">Tue</Toggle>
    </ToggleGroup>,
  );
  const group = screen.getByRole("group", { name: "Run on" }).element();
  expect(group.querySelector("[data-selection-indicator]")).toBeNull();
  const checks = () =>
    Array.from(group.querySelectorAll("[data-choice-check]")).filter(
      (icon) => icon.getClientRects().length,
    );
  expect(checks()).toHaveLength(1);
  await screen.getByRole("button", { name: "Tue" }).click();
  expect(checks()).toHaveLength(2);
  await screen.getByRole("button", { name: "Mon" }).click();
  expect(checks()).toHaveLength(1);
});

it("underlines the selected panel and snaps across rows", async () => {
  using _motion = withMotion();
  await using screen = await render(
    <Tabs defaultValue="a">
      <TabsList aria-label="Panels" className="grid grid-cols-2">
        <TabsTab value="a">First</TabsTab>
        <TabsTab value="b">Second</TabsTab>
        <TabsTab value="c">Third</TabsTab>
      </TabsList>
      <TabsPanel value="a">One</TabsPanel>
      <TabsPanel value="b">Two</TabsPanel>
      <TabsPanel value="c">Three</TabsPanel>
    </Tabs>,
  );
  const mark = marker(screen.getByRole("tablist").element());
  const third = screen.getByRole("tab", { name: "Third" });
  await screen.getByRole("tab", { name: "Second" }).click();
  expect(mark.dataset.selectionIndicator).toBe("line");
  expect(mark.hasAttribute("data-slide")).toBe(true);
  expect(getComputedStyle(mark).transitionDuration).toBe(
    matchMedia("(prefers-reduced-motion: reduce)").matches ? "0s" : "0.18s",
  );
  await third.click();
  await expect.element(screen.getByText("Three")).toBeVisible();
  expect(mark.hasAttribute("data-slide")).toBe(false);
  await expectAligned(mark, third.element());
});

it("unmounts CollapsibleRegion immediately under the test no-motion guard and preserves closing content with motion", async () => {
  function Demo() {
    const [selected, setSelected] = useState<string | null>("Device list");
    return (
      <div>
        <button
          type="button"
          aria-expanded={selected !== null}
          onClick={() => setSelected(selected ? null : "Device list")}
        >
          <DisclosureChevron open={selected !== null} placement="leading" />
          Devices
        </button>
        <CollapsibleRegion open={selected !== null}>
          {selected ? <p>{selected}</p> : null}
        </CollapsibleRegion>
      </div>
    );
  }
  await using screen = await render(<Demo />);
  const toggle = screen.getByRole("button", { name: "Devices" });
  await expect.element(screen.getByText("Device list")).toBeVisible();
  await toggle.click();
  expect(screen.getByText("Device list").query()).toBeNull();

  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  using _motion = withMotion();
  await toggle.click();
  const panel = screen.container.querySelector<HTMLElement>('[data-slot="collapsible-panel"]');
  expect(panel).not.toBeNull();
  expect(getComputedStyle(panel!).transitionDuration).toBe("0.2s");
  await toggle.click();
  // Kept content stays rendered while closing and unmounts once the 150ms exit finishes.
  await expect.element(screen.getByText("Device list")).not.toBeInTheDocument();
});

it("animates native details::details-content outside timeline roots and disables it under the test guard", async () => {
  await using screen = await render(
    <div>
      <details open data-testid="regular">
        <summary>Regular</summary>
        <p>Regular body</p>
      </details>
      <div data-timeline-root>
        <details open data-testid="timeline">
          <summary>Timeline</summary>
          <p>Timeline body</p>
        </details>
      </div>
    </div>,
  );
  const regular = screen.getByTestId("regular").element();
  const timeline = screen.getByTestId("timeline").element();
  expect(getComputedStyle(regular, "::details-content").transitionDuration).toBe("0s");

  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  using _motion = withMotion();
  expect(getComputedStyle(regular, "::details-content").transitionDuration).toBe("0.2s");
  regular.removeAttribute("open");
  expect(getComputedStyle(regular, "::details-content").transitionDuration).toBe(
    "0.15s, 0.15s, 0.15s",
  );
  expect(getComputedStyle(timeline, "::details-content").transitionDuration).toBe("0s");
});
