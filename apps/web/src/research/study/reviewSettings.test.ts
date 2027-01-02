import { RESEARCH_AUTO_REVIEW_WINDOW_MS, type ResearchStudyState } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import { reviewPending } from "./reviewSettings";

const FINISHED = 1_000_000;
const passed = [{ name: "metric_present", status: "passed" }];

const run = (fields: object = {}) => ({
  runId: "run_1",
  status: "completed",
  finishedAt: FINISHED,
  baselineValue: 100,
  conditionValue: 80,
  checks: passed,
  ...fields,
});

const nextQuestion = (fields: object = {}) => ({
  id: "q2_next_abc",
  createdAt: FINISHED,
  options: [{ id: "o1", samplesOverride: 3 }, { id: "o2" }],
  ...fields,
});

const stateWith = (fields: object) =>
  ({
    study: {},
    questions: [],
    reviews: [],
    runs: [run()],
    ...fields,
  }) as unknown as ResearchStudyState;

const pending = (fields: object, now = FINISHED + 1000) =>
  reviewPending(stateWith(fields), "auto", now);

describe("reviewPending", () => {
  it("waits for a conclusive run until it is reviewed or its window closes", () => {
    expect(pending({})).toBe(true);
    expect(pending({ reviews: [{ runId: "run_1", status: "completed" }] })).toBe(false);
    expect(pending({}, FINISHED + RESEARCH_AUTO_REVIEW_WINDOW_MS)).toBe(false);
    expect(reviewPending(stateWith({}), "manual", FINISHED)).toBe(false);
  });

  it.each([
    { left: "a failed check", fields: { runs: [run({ checks: [{ status: "failed" }] })] } },
    {
      left: "a missing metric",
      fields: { runs: [run({ conditionValue: null, checks: [{ status: "missing" }] })] },
    },
    {
      left: "values equal to 12 digits",
      fields: { runs: [run({ baselineValue: 0.3, conditionValue: 0.1 + 0.2 })] },
    },
    { left: "an offer of more samples", fields: { questions: [nextQuestion()] } },
  ])("does not wait for the review an inconclusive run never gets: $left", ({ fields }) => {
    expect(pending(fields)).toBe(false);
  });

  it("still waits when the offer of more samples belongs to a plan or another run", () => {
    expect(pending({ questions: [nextQuestion({ id: "q2_plan" })] })).toBe(true);
    expect(pending({ questions: [nextQuestion({ createdAt: FINISHED - 1 })] })).toBe(true);
  });

  it("waits for a conclusive run beside an inconclusive one", () => {
    const runs = [run({ checks: [{ status: "failed" }] }), run({ runId: "run_2" })];
    expect(pending({ runs })).toBe(true);
  });

  it("waits while a person's review of an inconclusive run is running", () => {
    const runs = [run({ checks: [{ status: "failed" }] })];
    expect(pending({ runs, reviews: [{ runId: "run_1", status: "running" }] })).toBe(true);
  });
});
