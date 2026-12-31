import { describe, expect, it } from "@effect/vitest";
import { RunId, ThreadId } from "@ntpo/contracts";
import { type GoalObservation, newWorker, planGoal, type SlotObservation } from "./goalPlan.ts";
import { testGoal, testSpec } from "./goalTestkit.ts";

const goal = testGoal("goal_metered", {
  spec: testSpec({ limits: { ...testSpec().limits, maxTokens: 50 } }),
});
const worker = { ...newWorker(goal, 0, null), threadId: ThreadId.make("thread:w") };
const runId = RunId.make("run:1");
const observe = (
  overrides: Partial<Extract<SlotObservation, { kind: "seen" }>>,
): GoalObservation => ({
  now: Date.parse(goal.createdAt),
  owner: { available: true },
  workers: new Map([
    [
      0,
      {
        kind: "seen",
        terminal: true,
        runId,
        runStatus: "completed",
        lastActivityAt: null,
        health: { _tag: "healthy" },
        result: null,
        ...overrides,
      },
    ],
  ]),
  launchClaims: new Map(),
  unmovedReschedules: new Set(),
  pendingMoves: new Map(),
  switchedFallbacks: new Set(),
  pullRequests: new Map(),
  issues: new Map(),
  turns: 1,
  firstClaimAt: null,
  drainingHosts: new Set(),
  refusedReschedules: new Set(),
});

describe("goal budgets and stalled runs", () => {
  it("blocks the next follow-up on the same pass that observes the token limit", () => {
    const zero = planGoal(goal, [worker], observe({ tokens: 0 }));
    expect(zero.status.usage.tokens).toBe(0);
    expect(zero.actions[0]?.type).toBe("followup");
    const spent = planGoal(goal, [worker], observe({ tokens: 50 }));
    expect(spent.status.phase).toBe("blocked");
    expect(spent.actions).toEqual([]);
    expect(spent.status.usage.tokens).toBe(50);
  });

  it("escalates a refused steer without claiming a later human stop", () => {
    const refused = { ...worker, failedSteerRunId: runId };
    const stalled = planGoal(
      goal,
      [refused],
      observe({
        terminal: false,
        runStatus: "running",
        health: { _tag: "stalled", idleMs: 1_500_000 },
      }),
    );
    expect(stalled.actions).toMatchObject([{ type: "recover", reason: "stalled" }]);
    const failed = planGoal(goal, [refused], observe({ runStatus: "failed" }));
    expect(failed.actions).toMatchObject([{ type: "recover", reason: "stalled" }]);
    const stopped = planGoal(goal, [refused], observe({ runStatus: "interrupted" }));
    expect(stopped.workers[0]?.state).toBe("needs_human");
    expect(stopped.actions).toEqual([]);
  });

  it("recovers a steer queued behind a stall and still waits on real approvals", () => {
    const steered = { ...worker, steeredRunId: runId, followedUpRunId: runId };
    const waiting = { terminal: false, runStatus: "running", health: { _tag: "waiting" } } as const;
    const queued = planGoal(goal, [steered], observe({ ...waiting, queuedBehindRun: true }));
    expect(queued.actions).toMatchObject([{ type: "recover", reason: "stalled", runId }]);
    const approval = planGoal(goal, [steered], observe(waiting));
    expect(approval.actions).toEqual([]);
    expect(approval.workers[0]?.state).toBe("needs_human");
  });

  it.each(["failed", "interrupted", "cancelled"])(
    "recovers only the steered run when its status is %s",
    (runStatus) => {
      const steered = { ...worker, steeredRunId: runId, followedUpRunId: runId };
      const plan = planGoal(goal, [steered], observe({ runStatus }));
      expect(plan.actions).toMatchObject([{ type: "recover", reason: "stalled", runId }]);
      const stopped = planGoal(
        goal,
        [steered],
        observe({ runId: RunId.make("run:2"), runStatus: "interrupted" }),
      );
      expect(stopped.actions).toEqual([]);
      expect(stopped.workers[0]?.state).toBe("needs_human");
    },
  );
});
