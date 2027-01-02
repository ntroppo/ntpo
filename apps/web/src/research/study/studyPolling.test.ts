import type { ResearchStudyState } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import type { ResearchResult } from "../client";
import { createFakeResearch, deferred, ok, PROJECT_ID } from "../fixtures.testkit";
import { resourceFor } from "../resource";
import { startStudyPolling } from "./studyPolling";

const stateWith = (status: string, extra: object = {}) =>
  ({
    latestReportId: null,
    coordinator: { mode: "local", status: "active", epoch: 1, message: "" },
    runs: [{ runId: "run_1", status }],
    questions: [],
    ...extra,
  }) as unknown as ResearchStudyState;

const running = stateWith("running");

function setup(options: { slow?: boolean; shown?: ResearchStudyState | null } = {}) {
  vi.useFakeTimers();
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const view = new EventTarget();
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", view);
  const server = {
    read: async (): Promise<ResearchResult<ResearchStudyState>> => ok(running),
  };
  const fake = createFakeResearch({
    studyTick: () => server.read(),
    studyStateGet: () => server.read(),
  });
  const refreshed: string[] = [];
  for (const key of [`reports:${PROJECT_ID}`, "review:report_1"])
    void resourceFor(fake.calls, key, async () => {
      refreshed.push(key);
      return ok(null);
    });
  const onState = vi.fn();
  const stop = startStudyPolling(fake.calls, {
    projectId: PROJECT_ID,
    studyId: "study_1",
    observeOnly: false,
    slow: options.slow ?? false,
    shown: options.shown === undefined ? running : options.shown,
    onState,
  });
  const polls = () => fake.inputsOf("studyTick").length;
  return {
    server,
    refreshed,
    onState,
    stop,
    polls,
    /** Expects the next poll exactly `ms` from now. */
    nextPollAfter: async (ms: number) => {
      const before = polls();
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(polls()).toBe(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(polls()).toBe(before + 1);
    },
    setVisibility: async (visibilityState: "visible" | "hidden") => {
      page.visibilityState = visibilityState;
      page.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    },
    focus: async () => {
      view.dispatchEvent(new Event("focus"));
      await vi.advanceTimersByTimeAsync(0);
    },
    [Symbol.dispose]: () => {
      stop();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    },
  };
}

describe("startStudyPolling", () => {
  it.each([
    { slow: false, waits: [1500, 3000, 6000, 12_000, 12_000] },
    { slow: true, waits: [5000, 10_000, 20_000, 20_000] },
  ])("backs off to a ceiling while nothing changes (slow: $slow)", async ({ slow, waits }) => {
    using poller = setup({ slow });
    for (const wait of waits) await poller.nextPollAfter(wait);
    expect(poller.onState).toHaveBeenCalledTimes(waits.length);
    expect(poller.refreshed).toEqual([]);
  });

  it.each([
    { change: "a run settles", next: stateWith("completed") },
    {
      change: "a review starts",
      next: stateWith("running", { reviews: [{ reviewId: "review_1", status: "running" }] }),
    },
  ])("returns to the base interval and refreshes reports once when $change", async ({ next }) => {
    using poller = setup();
    for (const wait of [1500, 3000]) await poller.nextPollAfter(wait);
    poller.server.read = async () => ok(next);
    await poller.nextPollAfter(6000);
    expect(poller.onState).toHaveBeenLastCalledWith(next);
    expect(poller.refreshed).toEqual([`reports:${PROJECT_ID}`, "review:report_1"]);
    await poller.nextPollAfter(1500);
    await poller.nextPollAfter(3000);
    expect(poller.refreshed).toHaveLength(2);
  });

  it("refreshes reports on the first poll only when it differs from the state on screen", async () => {
    {
      using poller = setup({ shown: null });
      await poller.nextPollAfter(1500);
      expect(poller.refreshed).toEqual([]);
    }
    using poller = setup({ shown: running });
    poller.server.read = async () => ok(stateWith("completed"));
    await poller.nextPollAfter(1500);
    expect(poller.refreshed).toHaveLength(2);
  });

  it("stops in a hidden tab and polls at once when the tab is shown again", async () => {
    using poller = setup();
    await poller.nextPollAfter(1500);
    await poller.setVisibility("hidden");
    await vi.advanceTimersByTimeAsync(60_000);
    await poller.focus();
    expect(poller.polls()).toBe(1);
    await poller.setVisibility("visible");
    expect(poller.polls()).toBe(2);
    await poller.nextPollAfter(6000);
  });

  it("polls at once on window focus and replaces the timer that was waiting", async () => {
    using poller = setup();
    await poller.nextPollAfter(1500);
    await vi.advanceTimersByTimeAsync(2000);
    await poller.focus();
    expect(poller.polls()).toBe(2);
    await poller.nextPollAfter(6000);
  });

  it("never overlaps reads, and keeps polling after a failed one", async () => {
    using poller = setup();
    const held = deferred<ResearchResult<ResearchStudyState>>();
    poller.server.read = () => held.promise;
    await poller.nextPollAfter(1500);
    await poller.focus();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(poller.polls()).toBe(1);
    held.resolve({ ok: false, failure: { kind: "unavailable", message: "offline" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(poller.onState).not.toHaveBeenCalled();
    await poller.nextPollAfter(3000);
  });

  it("drops a late answer and ignores focus once stopped", async () => {
    using poller = setup();
    const held = deferred<ResearchResult<ResearchStudyState>>();
    poller.server.read = () => held.promise;
    await poller.nextPollAfter(1500);
    poller.stop();
    held.resolve(ok(stateWith("completed")));
    await poller.focus();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(poller.onState).not.toHaveBeenCalled();
    expect(poller.refreshed).toEqual([]);
    expect(poller.polls()).toBe(1);
  });
});
