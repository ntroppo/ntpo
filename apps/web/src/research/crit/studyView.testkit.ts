import type { StudyView } from "@ntpo/contracts";
import { PROJECT_ID, SHA_A } from "../fixtures.testkit";

export function studyViewFixture(): StudyView {
  const base = {
    condition: "Baseline",
    metric: "Time",
    value: 6,
    unit: "ms",
    evaluator: "v1",
    inputVersion: "inputs",
    codeVersion: "code",
    source: "a",
  };
  return {
    digest: SHA_A,
    assessment: "inconclusive",
    comparable: true,
    history: [],
    evidenceText: null,
    material: {
      schema: 1,
      synthetic: true,
      question: "Which query ran faster?",
      execution: "completed",
      interpretation: "DEMO observation",
      changes: "New condition",
      limitation: "Uncertain sample",
      next: "Review manifest",
      proposedAssessment: "inconclusive",
      replication: "not_requested",
      comparison: {
        compatible: true,
        explanation: "Same inputs",
        baseline: base,
        condition: { ...base, source: "b", condition: "Indexed", value: 3 },
      },
      checks: [],
      sources: [
        {
          id: "a",
          name: "Open baseline source",
          attempt: "test-attempt",
          digest: SHA_A,
          availability: "available",
        },
      ],
    },
    proposal: {
      previous: null,
      revision: 1,
      target: "test",
      generation: 1,
      enrollment: SHA_A,
      project: PROJECT_ID,
      account: "account",
      recipe: SHA_A,
      digest: SHA_A,
      purpose: "exploration",
      unit: "cpu_ms",
      ceiling: 5,
      expires: 10,
      direction: 1,
      evaluation: "Compare",
      evaluationRevision: 1,
      directionDigest: SHA_A,
      decision: "d",
      validFrom: 0,
      accounting: null,
      policy: null,
    },
  };
}
