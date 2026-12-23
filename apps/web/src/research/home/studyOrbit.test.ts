import { it, expect } from "vite-plus/test";
import type { ResearchStudyState } from "@ntpo/contracts";
import { executionOrbit } from "../../../../../packages/research-workbench-core/src/execution.ts";
import {
  reviewOrbit,
  rankOrbits,
} from "../../../../../packages/research-workbench-core/src/loop.ts";
import { mergeOrbits, linkedRun } from "./mergeOrbits";
import { studySnapshot } from "./studyOrbit";
function orbit(status: string, transportState = "", approval = false) {
  const state = {
    study: {
      projectId: "a",
      studyId: "b",
      hypothesis: "test /home/secret/path",
      status: "running",
      workspaceMode: "worktree",
    },
    questions: approval ? [{ kind: "plan_approval", status: "open" }] : [],
    runs: [
      {
        runId: "r1",
        status,
        transportState,
        exitCode: 1,
        liveProgress: { completedSamples: 1, totalSamples: 3 },
      },
    ],
  } as unknown as ResearchStudyState;
  return executionOrbit(studySnapshot(state, "local", 123)!);
}
it("ranks uncertain or failed execution above review gates, then approval and verified work", () => {
  const review = (kind: "condition_mismatch" | "evidence_changed") =>
    reviewOrbit(
      { id: "a", name: "test", goal: "", updated: "", primary: false, sample: false },
      {
        versionId: "v",
        seq: 1,
        claimCount: 1,
        checkpointId: "",
        comparisonCount: 1,
        evidenceCount: 1,
        issues: [{ kind, claimId: "c", versionId: "v" }],
      },
    );
  const failed = orbit("failed", "", true),
    live = orbit("running"),
    approval = orbit("completed", "", true);
  expect(failed.intervention?.severity).toBe("error");
  expect(orbit("running", "disconnected").intervention?.severity).toBe("warning");
  expect(failed.other[0]?.kind).toBe("plan_approval");
  expect(orbit("running", "disconnected").intervention?.kind).toBe("execution_anomaly");
  expect(live.lastSummary).toContain("1/3");
  expect(live.title).toBe("제목 없는 연구 · b");
  expect(live.nodes.some((n) => n.label.includes("로컬 실행"))).toBe(true);
  expect(
    [live, approval, review("evidence_changed"), failed, review("condition_mismatch")]
      .sort(rankOrbits)
      .map((o) => o.intervention?.kind ?? o.orbitState),
  ).toEqual([
    "execution_anomaly",
    "condition_mismatch",
    "evidence_changed",
    "plan_approval",
    "running",
  ]);
});

it("merges only the linked run and retains both entry points across machines", () => {
  const live = orbit("running");
  const review = reviewOrbit(
    { id: "prj-review", name: "Report", goal: "", updated: "", primary: false, sample: false },
    {
      versionId: "v",
      seq: 2,
      claimCount: 1,
      checkpointId: "",
      comparisonCount: 1,
      evidenceCount: 1,
      issues: [{ kind: "condition_mismatch", claimId: "c", versionId: "v" }],
    },
  );
  const remote = { ...live, execution: { ...live.execution!, environmentId: "remote" } };
  const row = {
    orbit: review,
    project: { linkedProjectId: "a", linkedEnvironmentId: "local", linkedStudyId: "b" },
  };
  const result = mergeOrbits([row], [live, remote]);
  expect(
    mergeOrbits([{ ...row, project: { linkedProjectId: "a", linkedReportId: "general" } }], [live]),
  ).toHaveLength(2);
  expect(result).toHaveLength(2);
  expect(result[0]?.destination.claimId).toBe("c");
  expect(result[0]?.companion).toBe(live);
  expect(result[1]).toBe(remote);
  expect(mergeOrbits([{ ...row, project: { linkedProjectId: "a" } }], [live, remote])).toHaveLength(
    3,
  );
  expect(mergeOrbits([row], [orbit("failed")])[0]?.companion).toBe(review);
});

it("keeps general reports and ambiguous project links separate from study rows", () => {
  const a = { projectId: "a", execution: { studyId: "1", environmentId: "local" } };
  const b = { projectId: "a", execution: { studyId: "2", environmentId: "local" } };
  expect(linkedRun({ linkedProjectId: "a" }, [a, b])).toBeUndefined();
  expect(linkedRun({ linkedProjectId: "a", linkedStudyId: "2" }, [a, b])).toBe(b);
  expect(linkedRun({ linkedProjectId: "a", linkedReportId: "file" }, [a])).toBeUndefined();
  expect(linkedRun({ linkedProjectId: "a", linkedEnvironmentId: "remote" }, [a])).toBeUndefined();
});
