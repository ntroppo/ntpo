import { resolveNtpoBotHome, type NtpoBotHomeTarget } from "@ntpo/client-runtime/ntpoBot/home";
import { EnvironmentId, compareNtpoBotHomeClaims } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { planNtpoBotHomeChange, writeNtpoBotHomeChange } from "./home.ts";

const a = EnvironmentId.make("A"),
  b = EnvironmentId.make("B");
const initial = { environmentId: a, claimedAt: 100, claimId: "initial" };
const target = (environmentId: EnvironmentId): NtpoBotHomeTarget => ({
  environmentId,
  connected: true,
  supportsHome: true,
  supportsBot: true,
  settingsLoaded: true,
  home: initial,
});
const input = () => ({
  environmentId: b,
  targets: [target(a), target(b)],
  writableIds: new Set([a, b]),
  currentClaim: initial,
  observedMax: null,
  now: 5,
  randomId: () => "next",
});

describe("NTPO Bot home changes", () => {
  it("moves A to B to A after a partial failure and clock rollback", async () => {
    const toB = planNtpoBotHomeChange(input())!;
    const writeB = vi.fn(async (environmentId: EnvironmentId) => environmentId === b);
    expect(await writeNtpoBotHomeChange(toB, writeB)).toBe(false);
    expect(writeB.mock.calls.map(([id]) => id)).toEqual([a, b]);
    expect(toB.claim.claimedAt).toBe(101);
    // The settings snapshot may still show A while B's accepted write is in flight.
    const toA = planNtpoBotHomeChange({
      ...input(),
      environmentId: a,
      observedMax: toB.claim,
      randomId: () => "back",
    })!;
    expect(toA.claim.claimedAt).toBe(102);
    expect(compareNtpoBotHomeClaims(toA.claim, toB.claim)).toBeGreaterThan(0);
    let snapshots = [target(a), { ...target(b), home: toB.claim }];
    expect(
      await writeNtpoBotHomeChange(toA, async (id, claim) => {
        snapshots = snapshots.map((entry) =>
          entry.environmentId === id ? { ...entry, home: claim } : entry,
        );
        return true;
      }),
    ).toBe(true);
    expect(resolveNtpoBotHome({ targets: snapshots })).toMatchObject({
      state: "claimed",
      claim: toA.claim,
      staleTargetIds: [],
    });
  });
  it("can retry the same selection when no server read back the previous write", async () => {
    const failed = planNtpoBotHomeChange(input())!;
    expect(await writeNtpoBotHomeChange(failed, async () => false)).toBe(false);
    const retry = planNtpoBotHomeChange({
      ...input(),
      observedMax: failed.claim,
      randomId: () => "retry",
    })!;
    expect(retry.claim.environmentId).toBe(b);
    expect(retry.claim.claimedAt).toBe(102);
  });
  it("does not issue a claim to an offline or unauthorized selected computer", () => {
    expect(planNtpoBotHomeChange({ ...input(), writableIds: new Set([a]) })).toBeNull();
    expect(
      planNtpoBotHomeChange({
        ...input(),
        targets: [target(a), { ...target(b), connected: false }],
      }),
    ).toBeNull();
    expect(planNtpoBotHomeChange({ ...input(), environmentId: a })).toBeNull();
  });
  it("writes only to connected supporting writable servers and reports a rejected write", async () => {
    const change = planNtpoBotHomeChange({
      ...input(),
      targets: [
        target(a),
        target(b),
        { ...target(EnvironmentId.make("old")), supportsHome: false },
        { ...target(EnvironmentId.make("offline")), connected: false },
        target(EnvironmentId.make("readonly")),
      ],
    })!;
    expect(change.targetIds).toEqual([a, b]);
    const write = vi.fn(async (id: EnvironmentId) => {
      if (id === a) throw new Error("disconnected");
      return true;
    });
    expect(await writeNtpoBotHomeChange(change, write)).toBe(false);
    expect(write).toHaveBeenCalledTimes(2);
  });
});
