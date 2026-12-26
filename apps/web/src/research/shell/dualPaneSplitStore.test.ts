import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import type { EnvironmentThreadShell } from "@ntpo/client-runtime/state/shell";
import { EnvironmentId, ThreadId } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";

import { useDualPaneSplitStore } from "./dualPaneSplitStore";
import { splitCandidates, splitServers } from "./splitThreads";

const ref = (environment: string, thread: string) =>
  scopeThreadRef(EnvironmentId.make(environment), ThreadId.make(thread));
const a = ref("desk", "a");
const b = ref("gpu", "b");
const c = ref("gpu", "c");

function setup() {
  useDualPaneSplitStore.setState(useDualPaneSplitStore.getInitialState(), true);
  return () => {
    const { enabled, secondaryThread } = useDualPaneSplitStore.getState();
    return { enabled, secondaryThread };
  };
}

const shell = (thread: typeof a, updatedAt: string) =>
  ({
    environmentId: thread.environmentId,
    id: thread.threadId,
    updatedAt,
  }) as EnvironmentThreadShell;

const environments = [
  { environmentId: a.environmentId, label: "desk", sshAliases: [] },
  { environmentId: b.environmentId, label: "gpu", sshAliases: [] },
];

it("opens on a thread, moves to another, and closes to the starting state", () => {
  const read = setup();
  expect(read()).toEqual({ enabled: false, secondaryThread: null });
  useDualPaneSplitStore.getState().openSplit(a);
  expect(read()).toEqual({ enabled: true, secondaryThread: a });
  useDualPaneSplitStore.getState().setSecondaryThread(b);
  expect(read()).toEqual({ enabled: true, secondaryThread: b });
  useDualPaneSplitStore.getState().closeSplit();
  expect(read()).toEqual({ enabled: false, secondaryThread: null });
});

it("toggles on beside the first thread the main pane is not showing, then off", () => {
  const read = setup();
  const { toggleSplit } = useDualPaneSplitStore.getState();
  toggleSplit([a, b, c], scopedThreadKey(a));
  expect(read()).toEqual({ enabled: true, secondaryThread: b });
  toggleSplit([a, b, c], scopedThreadKey(a));
  expect(read()).toEqual({ enabled: false, secondaryThread: null });
  toggleSplit([a, b]);
  expect(read()).toEqual({ enabled: true, secondaryThread: a });
});

it("tells apart threads that share an id on two servers", () => {
  const read = setup();
  const twin = ref("gpu", "a");
  useDualPaneSplitStore.getState().toggleSplit([a, twin], scopedThreadKey(a));
  expect(read()).toEqual({ enabled: true, secondaryThread: twin });
});

it("stays closed when the main thread is the only candidate", () => {
  const read = setup();
  useDualPaneSplitStore.getState().toggleSplit([a, a], scopedThreadKey(a));
  expect(read()).toEqual({ enabled: false, secondaryThread: null });
});

it("does not notify when the same thread is chosen again", () => {
  setup();
  useDualPaneSplitStore.getState().openSplit(a);
  let changes = 0;
  const stop = useDualPaneSplitStore.subscribe(() => {
    changes += 1;
  });
  useDualPaneSplitStore.getState().openSplit({ ...a });
  useDualPaneSplitStore.getState().setSecondaryThread({ ...a });
  stop();
  expect(changes).toBe(0);
});

it("offers open tabs first, then recent threads, once each and only on connected servers", () => {
  const offline = ref("away", "d");
  const candidates = splitCandidates({
    shells: [
      shell(a, "2026-12-01T00:00:00.000Z"),
      shell(b, "2026-12-02T00:00:00.000Z"),
      shell(c, "2026-12-03T00:00:00.000Z"),
      shell(offline, "2026-12-04T00:00:00.000Z"),
    ],
    openThreadKeys: [scopedThreadKey(a), scopedThreadKey(a), "desk:closed"],
    environments: [
      ...environments,
      { environmentId: offline.environmentId, label: "away", sshAliases: [], connected: false },
    ],
  });
  expect(candidates).toEqual([a, c, b]);
});

it("groups threads by server without the main one, and keeps the shown one listed offline", () => {
  const servers = splitServers({
    shells: [
      shell(a, "2026-12-01T00:00:00.000Z"),
      shell(b, "2026-12-02T00:00:00.000Z"),
      shell(c, "2026-12-03T00:00:00.000Z"),
    ],
    environments: environments.map((entry) => ({ ...entry, connected: entry.label === "desk" })),
    mainThreadKey: scopedThreadKey(a),
    shownThreadKey: scopedThreadKey(b),
  });
  expect(servers.map(({ label, threads }) => [label, threads.map(({ ref }) => ref)])).toEqual([
    ["gpu", [b]],
  ]);
});
