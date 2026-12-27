import { describe, expect, it, vi } from "vite-plus/test";

import {
  EXPERIMENT_MEMORY_STORAGE_KEY,
  type ExperimentMemoryInput,
  selectProjectExperimentMemories,
} from "./experimentMemoryStore";

const failure = (title: string, projectKey = "a"): ExperimentMemoryInput => ({
  projectKey,
  verdict: "failure",
  doNotRetry: true,
  title,
});

/** Loads a fresh store, as a page load would, against the given saved text. */
async function loadStore(saved: string | null) {
  const data = new Map(saved === null ? [] : [[EXPERIMENT_MEMORY_STORAGE_KEY, saved]]);
  const disk = { full: false };
  vi.stubGlobal("window", {
    addEventListener: () => {},
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (disk.full) throw new Error("QuotaExceededError");
        data.set(key, value);
      },
      removeItem: (key: string) => void data.delete(key),
    },
  });
  vi.resetModules();
  const { useExperimentMemoryStore } = await import("./experimentMemoryStore");
  return {
    state: useExperimentMemoryStore.getState,
    disk,
    saved: () => data.get(EXPERIMENT_MEMORY_STORAGE_KEY) ?? null,
    [Symbol.dispose]: () => void vi.unstubAllGlobals(),
  };
}

describe("experiment memory store", () => {
  it("restores entries, edits and auto-inject choices after a reload", async () => {
    using first = await loadStore(null);
    const added = first.state().addEntry({ ...failure("  배치 4배 "), lesson: "OOM", result: " " });
    expect(added).toMatchObject({ title: "배치 4배", lesson: "OOM" });
    expect(added).not.toHaveProperty("result");
    const id = added!.id;
    first.state().updateEntry(id, { lesson: "", result: "2 epoch" });
    first.state().toggleDoNotRetry(id);
    first.state().setAutoInject("a", false);

    using second = await loadStore(first.saved());
    const [entry] = second.state().entries;
    expect(entry).toMatchObject({ id, result: "2 epoch", doNotRetry: false });
    expect(entry).not.toHaveProperty("lesson");
    expect(second.state().isAutoInjectEnabled("a")).toBe(false);
    expect(second.state().isAutoInjectEnabled("b")).toBe(true);
  });

  it("removes one entry or one project's entries without touching the rest", async () => {
    using page = await loadStore(null);
    page.state().addEntry(failure("a1"));
    page.state().addEntry(failure("b1", "b"));
    page.state().addEntry(failure("a2"));
    page.state().addEntry(failure("b2", "b"));
    const titles = (projectKey: string) =>
      selectProjectExperimentMemories(page.state().entries, projectKey).map(({ title }) => title);
    expect(titles("a")).toEqual(["a2", "a1"]);

    page.state().clearProject("a");
    expect(titles("a")).toEqual([]);
    page.state().removeEntry(page.state().entries[0]!.id);
    expect(titles("b")).toEqual(["b1"]);
  });

  it("rejects a blank title without reporting a storage problem", async () => {
    using page = await loadStore(null);
    expect(page.state().addEntry(failure(" "))).toBeNull();
    const entry = page.state().addEntry(failure("kept"))!;
    expect(page.state().updateEntry(entry.id, { title: " " })).toBe(false);
    expect(page.state().entries).toEqual([entry]);
    expect(page.state().saveError).toBe(false);
  });

  it("keeps earlier projects after 200 more entries and a reload", async () => {
    using page = await loadStore(null);
    const first = page.state().addEntry(failure("first", "a"));
    for (let index = 0; index < 200; index += 1) {
      page.state().addEntry(failure(`run ${index}`, "b"));
    }
    expect(page.state().entries).toHaveLength(201);
    expect(selectProjectExperimentMemories(page.state().entries, "a")).toEqual([first]);

    using reloaded = await loadStore(page.saved());
    expect(reloaded.state().entries).toEqual(page.state().entries);
  });

  it("reports blocked storage without applying the change", async () => {
    using page = await loadStore(null);
    const kept = page.state().addEntry(failure("kept"));
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("SecurityError");
      },
    });
    expect(page.state().addEntry(failure("lost"))).toBeNull();
    expect(page.state()).toMatchObject({ entries: [kept], saveError: true });
  });

  it("reports a full browser without applying the change, until a save works", async () => {
    using page = await loadStore(null);
    page.disk.full = true;
    expect(page.state().addEntry(failure("lost"))).toBeNull();
    expect(page.state()).toMatchObject({ entries: [], saveError: true });

    page.disk.full = false;
    expect(page.state().addEntry(failure("kept"))).not.toBeNull();
    expect(page.state().saveError).toBe(false);
  });

  it("starts empty from corrupt storage and skips malformed entries", async () => {
    for (const saved of ["{broken", "null", "[]"]) {
      using corrupt = await loadStore(saved);
      expect(corrupt.state().entries).toEqual([]);
    }
    const valid = { ...failure("ok"), id: "1", createdAt: "2026-01-01T00:00:00.000Z" };
    using mixed = await loadStore(
      JSON.stringify({
        entries: [null, { title: "no id" }, { ...valid, verdict: "maybe" }, valid],
        autoInjectByProject: { a: false, b: "no" },
      }),
    );
    expect(mixed.state().entries).toEqual([valid]);
    expect(mixed.state().autoInjectByProject).toEqual({ a: false });
  });
});
