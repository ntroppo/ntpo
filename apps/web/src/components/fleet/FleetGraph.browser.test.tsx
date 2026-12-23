import { GTProvider } from "gt-react";
import chinese from "../../i18n/translations/zh.json";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { cdp } from "vite-plus/test/browser";

import "../../index.css";
import { FleetGraph } from "./FleetGraph";
import { fleetHeatDemo } from "./fleetHeatDemo";

const REDUCED = "(prefers-reduced-motion: reduce)";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  container.style.width = "960px";
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  act(() => root.unmount());
  container.remove();
  document.documentElement.classList.remove("dark");
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

async function renderDemo(locale: "en" | "zh" = "en") {
  const demo = fleetHeatDemo();
  await act(async () => {
    root.render(
      <GTProvider locale={locale} translations={{ en: {}, zh: chinese }}>
        <FleetGraph
          snapshot={demo.snapshot}
          connections={demo.connections}
          currentMachineId={demo.currentMachineId}
          selectedMachineId={null}
          onSelectMachine={() => {}}
          heat={demo.heat}
        />
      </GTProvider>,
    );
  });
  await vi.waitFor(() => expect(container.querySelector("svg g[data-heat]")).not.toBeNull());
  const node = (label: string) =>
    [...container.querySelectorAll<SVGGElement>("g[data-heat]")].find((element) =>
      element.getAttribute("aria-label")!.startsWith(label + ","),
    )!;
  return node;
}

describe("FleetGraph heat", () => {
  it("resizes the graph without a ResizeObserver loop", async () => {
    const errors: string[] = [];
    const record = (event: ErrorEvent) => {
      if (event.message.includes("ResizeObserver")) errors.push(event.message);
    };
    window.addEventListener("error", record);
    try {
      await renderDemo();
      const graph = container.querySelector("svg[viewBox^='0 0 ']")!;
      const initial = graph.getAttribute("viewBox");
      container.style.width = "430px";
      await vi.waitFor(() => expect(graph.getAttribute("viewBox")).not.toBe(initial));
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener("error", record);
    }
  });

  it("sets a burning machine alight and says why", async () => {
    const node = await renderDemo();
    const burning = node("macmini");
    expect(burning.dataset.heat).toBe("burning");
    expect(burning.getAttribute("aria-label")).toContain("Burning: load 1.7/core, CPU 91%");
    expect(burning.querySelector("title")!.textContent).toContain(
      "Burning: load 1.7/core · CPU 91%",
    );

    const spots = [...container.querySelectorAll<HTMLElement>(".fleet-heat")];
    expect(spots.map((spot) => spot.dataset.tier).toSorted()).toEqual(["burning", "hot"]);
    const fire = spots.find((spot) => spot.dataset.tier === "burning")!;
    expect(fire.querySelectorAll(".fleet-flame")).toHaveLength(3);
    expect(getComputedStyle(fire.querySelector(".fleet-flames")!).animationName).toBe(
      "fleet-flame",
    );
    expect(fire.querySelectorAll(".fleet-ember")).toHaveLength(2);

    const glow = spots.find((spot) => spot.dataset.tier === "hot")!;
    expect(glow.querySelector(".fleet-flame")).toBeNull();
    expect(getComputedStyle(glow.querySelector(".fleet-heat-glow")!).animationName).toBe("none");

    expect(node("macbookpro-2").dataset.heat).toBe("hot");
    expect(node("lidge-ai").dataset.heat).toBe("warm");
    expect(node("lidge-ai").getAttribute("aria-label")).toContain("Warm: Codex weekly 82%");
    expect(node("clisu-oracle").dataset.heat).toBe("normal");
    expect(node("clisu-oracle").querySelector("title")!.textContent).toContain("Metrics not live");
    expect(node("box").dataset.heat).toBe("normal");
    expect(node("box").getAttribute("aria-label")).not.toContain("CPU");
  });

  it("describes machine work and heat in Chinese in both the tooltip and accessible name", async () => {
    const node = await renderDemo("zh");
    const machine = node("macmini");
    for (const text of [
      machine.getAttribute("aria-label"),
      machine.querySelector("title")?.textContent,
    ]) {
      expect(text).toContain("2 个运行中");
      expect(text).toContain("每核负载 1.7");
    }
    expect(node("lidge-ai").getAttribute("aria-label")).toContain("Codex 每周 82%");
  });

  it("keeps the tier color but drops fire and motion under reduced motion", async () => {
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    expect(window.matchMedia(REDUCED).matches).toBe(true);
    const node = await renderDemo();
    const burning = node("macmini");
    expect(burning.dataset.heat).toBe("burning");
    expect(container.querySelector(".fleet-heat-layer")).toBeNull();
    expect(container.querySelector(".fleet-orbit")).toBeNull();
    expect(burning.querySelector(".fill-heat-burning\\/25")).not.toBeNull();
  });
});

describe("FleetGraph Boat machines", () => {
  it("marks Boat machines with their state, and a stopped one apart from an away host", async () => {
    const node = await renderDemo();
    const running = node("boat-agent");
    const stopped = node("weekly-eval");

    for (const boat of [running, stopped]) {
      expect(boat.getAttribute("aria-label")).toContain("Boat machine");
    }

    expect(running.textContent).toContain("Boat · Running");
    expect(running.getAttribute("aria-label")).toContain("Connected");
    expect(stopped.textContent).toContain("Boat · Stopped");
    expect(stopped.getAttribute("aria-label")).toContain("Stopped: Resume it in Settings");

    expect(stopped.querySelector("rect")).not.toBeNull();
    expect(stopped.querySelector('circle[r="3.4"][stroke-dasharray]')).toBeNull();
  });
});

describe("FleetGraph arch", () => {
  it.each([0, 1])("omits the guide and zero-work summary for %i idle machines", async (count) => {
    const { snapshot, connections } = fleetHeatDemo();
    const machines = snapshot.machines.filter((machine) => machine.label === "box").slice(0, count);
    await act(async () => {
      root.render(
        <GTProvider locale="en" translations={{ en: {} }}>
          <FleetGraph
            snapshot={{
              ...snapshot,
              machines,
              threads: [],
              totals: {
                ...snapshot.totals,
                running: 0,
                attention: 0,
                reported: 0,
                machines: count,
              },
            }}
            connections={connections}
            currentMachineId={null}
            selectedMachineId={null}
            onSelectMachine={() => {}}
          />
        </GTProvider>,
      );
    });
    await vi.waitFor(() =>
      expect(container.querySelector("svg[aria-label='ntpo']")).not.toBeNull(),
    );
    expect(container.querySelectorAll("svg[role='group'] > g[fill='none'] > path")).toHaveLength(0);
    expect(container.textContent).not.toContain("0 running · 0 need you · 0 reported");
    expect(container.querySelectorAll(".fleet-node")).toHaveLength(count);
    if (count === 1) expect(container.textContent).toContain("Idle machines");
  });

  it("benches idle machines under the hub with a summary, and rings an unreachable host on the arch in dashed red", async () => {
    const node = await renderDemo();
    const y = (element: Element) =>
      Number(/translate\([\d.]+ ([\d.]+)\)/.exec(element.getAttribute("transform")!)![1]);
    const hub = container.querySelector('svg[aria-label="ntpo"]')!.parentElement!;
    const guides = container.querySelectorAll<SVGPathElement>(
      "svg[role='group'] > g[fill='none'] > path",
    );
    expect(guides).toHaveLength(2);
    for (const guide of guides) {
      expect(guide.getPointAtLength(0).y).toBeCloseTo(y(hub) + 42, 1);
      expect(guide.getPointAtLength(guide.getTotalLength()).y).toBeCloseTo(y(hub) + 42, 1);
    }
    const summary = [...container.querySelectorAll("text")].map((text) => text.textContent);
    expect(summary).toContain("5 running · 0 need you · 2 reported");
    expect(summary).toContain("Idle machines");
    for (const idle of ["lidge-ai", "box"]) expect(y(node(idle))).toBeGreaterThan(y(hub));
    for (const working of ["macmini", "boat-agent", "clisu-oracle"])
      expect(y(node(working))).toBeLessThan(y(hub));
    expect(
      node("clisu-oracle").querySelector('circle.stroke-destructive[stroke-dasharray="3 3"]'),
    ).not.toBeNull();
    expect(node("macmini").querySelector("circle.stroke-destructive")).toBeNull();
  });
});
