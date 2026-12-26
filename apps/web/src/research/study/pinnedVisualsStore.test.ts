import { describe, expect, it, vi } from "vite-plus/test";

import {
  MAX_PINNED_VISUALS,
  PINNED_VISUALS_STORAGE_KEY,
  type PinnedVisualInput,
} from "./pinnedVisualsStore";

const chart = (code: string): PinnedVisualInput => ({
  kind: "chart",
  title: code,
  code,
  language: "ntpo-chart",
});

/** Loads a fresh store, as a page load would, against the given saved text. */
async function loadStore(saved: string | null, options: { readonly full?: boolean } = {}) {
  const data = new Map(saved === null ? [] : [[PINNED_VISUALS_STORAGE_KEY, saved]]);
  vi.stubGlobal("window", {
    addEventListener: () => {},
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (options.full) throw new Error("QuotaExceededError");
        data.set(key, value);
      },
      removeItem: (key: string) => void data.delete(key),
    },
  });
  vi.resetModules();
  const { usePinnedVisualsStore } = await import("./pinnedVisualsStore");
  return {
    store: usePinnedVisualsStore,
    saved: () => data.get(PINNED_VISUALS_STORAGE_KEY) ?? null,
    [Symbol.dispose]: () => void vi.unstubAllGlobals(),
  };
}

describe("pinned visuals", () => {
  it("restores pins after a reload and forgets them once unpinned", async () => {
    using first = await loadStore(null);
    first.store.getState().pinVisual(chart("a"));
    first.store.getState().pinVisual({ ...chart("a"), kind: "svg", projectKey: "project" });

    using second = await loadStore(first.saved());
    expect(second.store.getState().items).toEqual(first.store.getState().items);

    second.store.getState().unpinByKey("chart", "a");
    expect(second.store.getState().isVisualPinned("chart", "a")).toBe(false);
    expect(second.store.getState().isVisualPinned("svg", "a")).toBe(true);
    second.store.getState().unpinVisual(second.store.getState().items[0]!.id);
    expect(second.store.getState().items).toEqual([]);
    expect(second.saved()).toBeNull();
  });

  it("keeps one pin per kind and code", async () => {
    using page = await loadStore(null);
    page.store.getState().pinVisual(chart("a"));
    page.store.getState().pinVisual({ ...chart("a"), title: "Renamed" });
    expect(page.store.getState().items.map((item) => item.title)).toEqual(["Renamed"]);
  });

  it("drops the oldest pin past the cap", async () => {
    using page = await loadStore(null);
    for (let index = 0; index <= MAX_PINNED_VISUALS; index += 1) {
      page.store.getState().pinVisual(chart(`chart ${index}`));
    }
    expect(page.store.getState().items).toHaveLength(MAX_PINNED_VISUALS);
    expect(page.store.getState().isVisualPinned("chart", "chart 0")).toBe(false);
    expect(page.store.getState().items[0]?.code).toBe(`chart ${MAX_PINNED_VISUALS}`);
  });

  it("starts empty from corrupt storage and skips malformed entries", async () => {
    using corrupt = await loadStore("{broken");
    expect(corrupt.store.getState().items).toEqual([]);

    const valid = { ...chart("a"), id: "1", pinnedAt: 1 };
    using mixed = await loadStore(JSON.stringify([null, { kind: "chart" }, valid]));
    expect(mixed.store.getState().items).toEqual([valid]);
  });

  it("reports a pin it could not save instead of showing it as pinned", async () => {
    using page = await loadStore(null, { full: true });
    expect(page.store.getState().pinVisual(chart("a"))).toBe(false);
    expect(page.store.getState().isVisualPinned("chart", "a")).toBe(false);
  });
});
