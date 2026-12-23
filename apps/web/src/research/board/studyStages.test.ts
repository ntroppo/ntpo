import { expect, it } from "vite-plus/test";
import type { ResearchStudyState } from "@ntpo/contracts";
import { deriveDefaultStages, resolveStageNodes, shortStageLabel } from "./studyStages";

const state = (overrides: Record<string, unknown> = {}) =>
  ({
    study: { status: "running", workspaceMode: "worktree" },
    targets: [],
    questions: [],
    runs: [],
    ...overrides,
  }) as unknown as ResearchStudyState;

it("derives the allowed execution environment and optional verification without a GPU default", () => {
  const label = (s: ResearchStudyState) =>
    deriveDefaultStages(s, true).find((item) => item.bind === "execute")?.label;
  expect(label(state())).toBe("로컬 실행");
  expect(label(state({ targets: [{ mode: "ssh", allowed: false, label: "gpu" }] }))).toBe(
    "로컬 실행",
  );
  expect(label(state({ targets: [{ mode: "ssh", allowed: true, label: "worker" }] }))).toBe(
    "SSH 원격 실행",
  );
  const remote = state({
    study: {
      experimentCommand: "python train.py --cuda",
      followUpCommand: "check",
      workspaceMode: "ssh_remote",
    },
  });
  expect(label(remote)).toBe("원격 GPU 실험");
  expect(deriveDefaultStages(remote, true).map((n) => n.bind)).toEqual([
    "design",
    "approval",
    "execute",
    "verify",
    "review",
  ]);
  expect(deriveDefaultStages(state(), true).map((n) => shortStageLabel(n, true))).toEqual([
    "설계",
    "승인",
    "로컬 실행",
    "검토",
  ]);
});

it("tracks open and held decisions, live samples, verification, failure and completion", () => {
  const config = deriveDefaultStages(state({ study: { followUpCommand: "check" } }), true);
  const current = (s: ResearchStudyState) =>
    resolveStageNodes(config, s, false, true).find(
      (n) => n.status === "attention" || n.status === "active",
    );
  expect(current(state({ questions: [{ status: "open", kind: "plan_approval" }] }))).toMatchObject({
    status: "attention",
    bind: "approval",
  });
  expect(
    current(state({ questions: [{ status: "hold", kind: "next_step" }], latestReportId: "id" })),
  ).toMatchObject({ status: "attention", bind: "review" });
  expect(
    current(
      state({
        runs: [
          {
            status: "running",
            liveProgress: { currentStep: 3, completedSamples: 2, totalSamples: 5 },
          },
        ],
      }),
    ),
  ).toMatchObject({ bind: "verify", sublabel: "2/5회" });
  expect(current(state({ runs: [{ status: "unknown" }] }))).toMatchObject({
    status: "attention",
    bind: "execute",
  });
  expect(
    resolveStageNodes(config, state({ runs: [{ status: "failed" }] }), false, true).find(
      (n) => n.bind === "review",
    ),
  ).toMatchObject({
    status: "attention",
    bind: "review",
  });
  expect(
    resolveStageNodes(config, state({ study: { status: "completed" } }), false, true).every(
      (n) => n.status === "done",
    ),
  ).toBe(true);
});

it.each([
  ["failed", "실패", "Failed"],
  ["stopped", "종료", "Stopped"],
])("never marks a %s execution as completed", (status, korean, english) => {
  const data = state({ runs: [{ status }] });
  for (const ko of [true, false]) {
    const nodes = resolveStageNodes(deriveDefaultStages(data, ko), data, false, ko);
    expect(nodes.find((n) => n.bind === "execute")).toMatchObject({
      status: "attention",
      sublabel: ko ? korean : english,
    });
  }
});
