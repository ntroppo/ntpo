import type { FleetThread } from "@ntpo/client-runtime/state/fleet";
import type { DesktopTmuxPane } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { DeviceSnapshot } from "./deviceTasks";
import {
  fleetAttentionItems,
  fleetServerGroup,
  fleetWorkingCount,
  type PendingDecision,
} from "./fleetServerList";
import type { FleetExperiment } from "./groupFleetExperiments";

const pane = (key: string, over: Partial<DesktopTmuxPane> = {}): DesktopTmuxPane => ({
  key,
  session: "$1",
  name: key,
  window: 0,
  index: 0,
  command: "claude",
  attached: 0,
  dead: false,
  ...over,
});
const waiting = pane("waiting", { agentState: "waiting_input" });
const working = pane("working", { agentState: "working" });
const shell = pane("shell", { command: "bash" });

const project = { environmentId: "desk", id: "p", title: "p" };
const run = (runId: string, status: string, over: object = {}) =>
  ({
    study: { project, state: {} },
    run: { runId, status, execution: status },
    review: false,
    blocked: status === "failed",
    ...over,
  }) as unknown as FleetExperiment;
const thread = (key: string, state: FleetThread["state"]) => ({ key, state }) as FleetThread;
const server = (
  id: string,
  work: {
    panes?: DesktopTmuxPane[];
    experiments?: FleetExperiment[];
    threads?: FleetThread[];
  } = {},
) => ({
  id,
  label: id,
  environmentId: null,
  alias: id,
  panes: [],
  experiments: [],
  threads: [],
  ...work,
});

describe("counts of the filter tabs", () => {
  it("counts a pane once when two aliases reach the same server", () => {
    const servers = [
      server("a", { panes: [waiting, working] }),
      {
        ...server("a", { panes: [waiting, working, pane("other", { agentState: "working" })] }),
        alias: "alternate",
      },
    ];
    expect(fleetAttentionItems([], servers)).toHaveLength(1);
    expect(fleetWorkingCount(servers)).toBe(2);
  });

  it("counts and identifies identical pane keys separately on different servers", () => {
    const servers = ["a", "b"].map((id) => server(id, { panes: [waiting, working] }));
    const items = fleetAttentionItems([], servers);
    expect(items.map((item) => item.kind === "pane" && item.server.id)).toEqual(["a", "b"]);
    expect(new Set(items.map((item) => item.key)).size).toBe(2);
    expect(fleetWorkingCount(servers)).toBe(2);
  });

  it("adds up panes, runs and threads, and counts a silent run as something to check", () => {
    const silent = run("silent", "running", {
      run: {
        runId: "silent",
        status: "running",
        execution: "running",
        transportState: "disconnected",
      },
    });
    const servers = [
      server("a", {
        panes: [working, shell],
        experiments: [run("live", "running"), silent],
        threads: [thread("t", "running"), thread("r", "reported")],
      }),
    ];
    expect(fleetWorkingCount(servers)).toBe(3);
    expect(fleetAttentionItems([], servers).map(({ tone }) => tone)).toEqual(["failed"]);
  });
});

it("lists requests first, then failed or unknown work, then results", () => {
  const decision = {
    study: { project, state: { study: { studyId: "s" } } },
    question: { id: "q" },
  } as unknown as PendingDecision;
  const servers = [
    server("a", {
      panes: [pane("lost", { jobState: "unknown" })],
      experiments: [run("result", "completed", { review: true }), run("broken", "failed")],
    }),
    server("b", { panes: [waiting], threads: [thread("question", "attention")] }),
  ];
  expect(fleetAttentionItems([decision], servers).map(({ kind, tone }) => [kind, tone])).toEqual([
    ["decision", "waiting"],
    ["pane", "waiting"],
    ["thread", "waiting"],
    ["pane", "failed"],
    ["run", "failed"],
    ["run", "reporting"],
  ]);
});

describe("server groups", () => {
  const list = (...panes: DesktopTmuxPane[]): DeviceSnapshot => ({ kind: "list", panes });
  const none = { experiments: [], threads: [] };
  const group = (over: Partial<Parameters<typeof fleetServerGroup>[0]>) =>
    fleetServerGroup({
      work: none,
      savedState: "connected",
      device: undefined,
      readsPanes: false,
      ...over,
    });

  it("calls a server idle only after everything that can be read there was read", () => {
    expect(group({})).toBe("idle");
    expect(group({ readsPanes: true, device: list(shell) })).toBe("idle");
    expect(group({ readsPanes: true })).toBe("check");
    expect(group({ readsPanes: true, device: { kind: "error", code: "ssh" } })).toBe("check");
    expect(group({ savedState: "unknown" })).toBe("check");
    expect(group({ savedState: "offline" })).toBe("check");
  });

  it("requires a connection check even when SSH returned an empty list", () => {
    expect(group({ readsPanes: true, device: list(), savedState: "offline" })).toBe("check");
    expect(group({ readsPanes: true, device: list(), environmentFailed: true })).toBe("check");
  });

  it("keeps known work active unless the server is offline", () => {
    expect(group({ readsPanes: true, device: list(shell, working) })).toBe("active");
    expect(
      group({ savedState: "offline", work: { ...none, threads: [thread("t", "running")] } }),
    ).toBe("check");
  });

  it("does not move a server while its list is read again", () => {
    const device: DeviceSnapshot = {
      kind: "loading",
      refreshing: true,
      panes: [working],
      failed: undefined,
    };
    expect(group({ readsPanes: true, savedState: "unknown", device })).toBe("active");
  });
});
