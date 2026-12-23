import { describe, expect, it } from "vite-plus/test";
import type { ResearchReportDocument } from "@ntpo/contracts";
import { reportFiles } from "./reviewTransfer";

const baseDoc = (
  studyOverrides?: Partial<NonNullable<ResearchReportDocument["study"]>>,
): ResearchReportDocument =>
  ({
    version: {
      reportId: "rep-1",
      projectId: "proj-1",
      version: 1,
      title: "Latency test",
      sha256: "a".repeat(64),
      createdAt: "2026-12-23T00:00:00Z",
    },
    markdown: "# Latency test\n",
    study: {
      digest: "b".repeat(64),
      comparable: true,
      assessment: "supported",
      history: [{ version: 1, shellDigest: "a".repeat(64) }],
      evidenceText: null,
      material: {
        schema: 1,
        synthetic: false,
        question: "Does batching reduce latency?",
        execution: "completed",
        interpretation: "Improved.",
        changes: "Batching enabled.",
        limitation: "Provisional.",
        next: "Replicate.",
        proposedAssessment: "supported",
        replication: "not_requested",
        comparison: {
          compatible: true,
          explanation: "Same inputs",
          baseline: {
            condition: "baseline",
            metric: "p95_ms",
            unit: "ms",
            value: 100,
            evaluator: "ntpo",
            inputVersion: "worktree",
            codeVersion: "recipe 1234",
            source: "ev-baseline",
          },
          condition: {
            condition: "batched",
            metric: "p95_ms",
            unit: "ms",
            value: 75,
            evaluator: "ntpo",
            inputVersion: "worktree",
            codeVersion: "recipe 1234",
            source: "ev-condition",
          },
        },
        checks: [],
        sources: [],
      },
      proposal: {} as never,
      ...studyOverrides,
    },
  }) as unknown as ResearchReportDocument;

describe("reportFiles", () => {
  it("preserves legacy 2-row CSV when no samples or secondary metrics exist", () => {
    const out = reportFiles(baseDoc());
    expect(out.csv?.split("\n")).toHaveLength(3);
    expect(out.csv).toContain(
      "role,value,condition,metric,unit,evaluator,inputVersion,codeVersion,source",
    );
    const manifest = JSON.parse(out.manifest);
    expect(manifest.metrics).toEqual([
      { source: { file: "measurements.csv", record: 2, column: 2 }, value: 100 },
      { source: { file: "measurements.csv", record: 3, column: 2 }, value: 75 },
    ]);
  });

  it("exports per-sample rows and secondary metric columns when present", () => {
    const base = baseDoc();
    const doc: ResearchReportDocument = {
      ...base,
      study: {
        ...base.study!,
        material: {
          ...base.study!.material,
          comparison: {
            ...base.study!.material.comparison,
            baseline: {
              ...base.study!.material.comparison.baseline!,
              stdDev: 1,
              sampleCount: 3,
              samples: [99, 100, 101],
            },
            condition: {
              ...base.study!.material.comparison.condition!,
              stdDev: 1,
              sampleCount: 3,
              samples: [74, 75, 76],
            },
          },
          secondaryMetrics: [
            {
              metric: "accuracy",
              unit: "%",
              baseline: 80.5,
              condition: 80.2,
              guardrail: { operator: ">=", threshold: 79, passed: true },
            },
          ],
        },
      },
    };
    const out = reportFiles(doc);
    const lines = out.csv!.split("\n");
    expect(lines[0]).toBe('role,condition,sample,"p95_ms",unit,"accuracy"');
    expect(lines).toHaveLength(7);
    expect(lines[1]).toBe('baseline,"baseline",1,99,"ms",80.5');
    expect(lines[4]).toBe('condition,"batched",1,74,"ms",80.2');
    const manifest = JSON.parse(out.manifest);
    expect(manifest.metrics).toEqual([
      { source: { file: "measurements.csv", record: 2, column: 4 }, value: 99 },
      { source: { file: "measurements.csv", record: 3, column: 4 }, value: 100 },
      { source: { file: "measurements.csv", record: 4, column: 4 }, value: 101 },
      { source: { file: "measurements.csv", record: 5, column: 4 }, value: 74 },
      { source: { file: "measurements.csv", record: 6, column: 4 }, value: 75 },
      { source: { file: "measurements.csv", record: 7, column: 4 }, value: 76 },
    ]);
    expect(manifest.secondaryMetrics).toHaveLength(1);
  });

  it("declares metrics that match their CSV cells and never repeats the primary column", () => {
    const base = baseDoc();
    const { material } = base.study!;
    const { baseline, condition } = material.comparison;
    const out = reportFiles({
      ...base,
      study: {
        ...base.study!,
        material: {
          ...material,
          comparison: {
            ...material.comparison,
            baseline: { ...baseline!, value: 100, sampleCount: 3, samples: [98, 101, 101] },
            condition: { ...condition!, value: null },
          },
          secondaryMetrics: [
            {
              metric: "p95_ms",
              unit: "ms",
              baseline: 100,
              condition: null,
              guardrail: { operator: "<=", threshold: 90, passed: false },
            },
          ],
        },
      },
    });
    const cells = out.csv!.split("\n").map((line) => line.split(","));
    expect(cells[0]).toEqual(["role", "condition", "sample", '"p95_ms"', "unit"]);
    const { metrics } = JSON.parse(out.manifest) as {
      metrics: Array<{ source: { record: number; column: number }; value: number }>;
    };
    expect(metrics).toHaveLength(3);
    for (const { source, value } of metrics)
      expect(Number(cells[source.record - 1]?.[source.column - 1])).toBe(value);
  });
});
