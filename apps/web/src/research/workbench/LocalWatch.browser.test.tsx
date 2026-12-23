import { it, expect, vi } from "vite-plus/test";
import "~/index.css";
import { render, act } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { WatchNotice } from "./WatchNotice";
import { useLocalWatch } from "./useLocalWatch";
import type { WatchCandidate } from "../../../../../packages/research-workbench-core/src/model";

function Notice() {
  const snapshots = useLocalWatch();
  return <WatchNotice candidate={snapshots.get("p")} preview={() => {}} dismiss={() => {}} />;
}
it("keeps an incomplete snapshot silent, reacts to a ready event and clears on dismissal", async () => {
  using _locale = researchLocaleScope("ko");
  const file = { name: "report.md", size: 10, mtimeMs: 1 };
  const base = {
    dir: "/results",
    files: [file],
    checkedAt: 3,
    totalBytes: 10,
    fingerprint: "abc",
    projectId: "p",
  };
  const listeners = new Set<(c: WatchCandidate) => void>();
  vi.stubGlobal("reviewBridge", {
    call: async () => ({ ok: true, revision: 0, data: [{ ...base, status: "writing" }] }),
    onWatchChanged: (fn: (c: WatchCandidate) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  });
  try {
    await using screen = await render(<Notice />);
    await expect.element(screen.getByRole("status")).not.toBeInTheDocument();
    const send = (status: WatchCandidate["status"]) =>
      act(() => {
        for (const fn of listeners) fn({ ...base, status });
      });
    await send("ready");
    await expect.element(screen.getByText("새 결과 파일 1개가 준비됐어요")).toBeVisible();
    await send("idle");
    await expect.element(screen.getByRole("status")).not.toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
  expect(listeners.size).toBe(0);
});
