import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  useAllEnvironmentProjectSnapshotsReady,
  useAllEnvironmentShellsBootstrapped,
} from "~/state/entities";
import type { LoopBridge } from "../../../../../packages/research-workbench-core/src/execution.ts";
import { studySnapshot } from "./studyOrbit";
import type { HomeStudy } from "./useHomeStudies";
import type { useOpenStudy } from "./useOpenStudy";

export function useLoopBridge(
  entries: HomeStudy[],
  loading: boolean,
  checked: number | null,
  failures: number,
  open: ReturnType<typeof useOpenStudy>,
  error: (message: string) => void,
) {
  const bridge = (window as Window & { ntpoLoops?: LoopBridge }).ntpoLoops;
  const ready = useAllEnvironmentProjectSnapshotsReady();
  const booted = useAllEnvironmentShellsBootstrapped();
  const [routing, setRouting] = useState<"pending" | "opening" | "normal">(
    bridge ? "pending" : "normal",
  );
  const lookup = useRef<ReturnType<LoopBridge["target"]> | null>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- A retained desktop window can receive another deep link without remounting the home route.
  useEffect(() => {
    const reset = () => {
      lookup.current = null;
      setRouting("pending");
    };
    window.addEventListener("ntpo-loop-ready", reset);
    return () => window.removeEventListener("ntpo-loop-ready", reset);
  }, []);
  const sent = useRef<number | null>(null);
  const navigate = useEffectEvent(async (target: Awaited<ReturnType<LoopBridge["target"]>>) => {
    setRouting(target ? "opening" : "normal");
    if (!target) return;
    const row = entries.find(
      (r) =>
        r.project.id === target.projectId &&
        r.project.environmentId === target.environmentId &&
        r.state.study?.studyId === target.studyId,
    );
    if (!row) {
      error("대상 연구를 찾을 수 없어요. 연결 상태와 보관함을 확인해 주세요.");
      return;
    }
    const run = row.state.runs.find((r) => r.runId === target.runId);
    const panel =
      target.panel !== "run" ? "decisions" : run?.status === "failed" ? "evidence" : undefined;
    if (!(await open(row, run?.runId, panel))) error("연구를 열지 못했어요.");
  });
  const failed = useEffectEvent(() => {
    setRouting("normal");
    error("검토 홈과 실행 현황을 연결하지 못했어요.");
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- Resolve a one-shot desktop launch against fresh project identities, never the cached snapshot.
  useEffect(() => {
    if (!bridge || !ready || !booted || loading || routing !== "pending") return;
    let live = true;
    lookup.current ??= bridge.target();
    void lookup.current
      .then(async (target) => {
        if (live) await navigate(target);
      })
      .catch(() => {
        if (live) failed();
      });
    return () => {
      live = false;
    };
  }, [bridge, ready, booted, loading, routing]);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Publish only complete reads. A failed host must not silently erase another machine's last known state.
  useEffect(() => {
    if (!bridge || !ready || !booted || loading || failures || !checked || sent.current === checked)
      return;
    sent.current = checked;
    const rows = entries.flatMap(({ state, project }) => {
      const row = studySnapshot(state, project.environmentId, checked);
      return row && row.projectId === project.id ? [row] : [];
    });
    void bridge
      .save(rows)
      .then((ok) => {
        if (!ok) failed();
      })
      .catch(() => failed());
  }, [bridge, ready, booted, loading, failures, checked, entries]);
  return routing;
}
