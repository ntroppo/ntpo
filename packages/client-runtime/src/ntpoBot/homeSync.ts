import {
  compareNtpoBotHomeClaims,
  type EnvironmentId,
  type NtpoBotHomeClaim,
} from "@ntpo/contracts";

import {
  ntpoBotHomeAttemptKey,
  newNtpoBotHomeClaim,
  planNtpoBotHomeSync,
  reduceNtpoBotHomeAttempts,
  type NtpoBotHomeAttempts,
  type NtpoBotHomeResolution,
  type NtpoBotHomeTarget,
} from "./home.ts";

/** Owns home claim and retry state; callers supply current snapshots, writes and timers. */
export function createNtpoBotHomeSync({
  now,
  randomId,
  onSettled,
}: {
  now: () => number;
  randomId: () => string;
  onSettled: () => void;
}) {
  let attempts: NtpoBotHomeAttempts = new Map();
  const inFlight = new Map<string, symbol>();
  let observedMax: NtpoBotHomeClaim | null = null;
  let pendingClaim: NtpoBotHomeClaim | null = null;
  let previousClaimId: string | null = null;
  let connected = new Set<EnvironmentId>();
  // Successful RPCs wait for snapshot readback rather than rewriting on every update.
  const awaitingReadback = new Map<string, object | null>();
  const snapshots = new Map<EnvironmentId, object | null>();
  let active = false;

  function update({
    targets,
    resolution,
    candidateId,
    writableIds,
    write,
  }: {
    targets: ReadonlyArray<NtpoBotHomeTarget>;
    resolution: NtpoBotHomeResolution;
    candidateId: EnvironmentId | null;
    writableIds: ReadonlySet<EnvironmentId>;
    write: (environmentId: EnvironmentId, claim: NtpoBotHomeClaim) => Promise<boolean>;
  }): { nextWakeAt: number | null } {
    for (const target of targets) {
      const snapshot = target.home;
      if (
        target.supportsHome &&
        snapshot !== null &&
        (observedMax === null || compareNtpoBotHomeClaims(snapshot, observedMax) > 0)
      )
        observedMax = snapshot;
      snapshots.set(target.environmentId, snapshot);
      if (target.connected && !connected.has(target.environmentId)) {
        for (const key of inFlight.keys()) {
          if (key.endsWith(`:${target.environmentId}`)) inFlight.delete(key);
        }
        for (const claimId of [previousClaimId, pendingClaim?.claimId]) {
          if (!claimId) continue;
          attempts = reduceNtpoBotHomeAttempts(attempts, {
            type: "success",
            claimId,
            environmentId: target.environmentId,
          });
          awaitingReadback.delete(ntpoBotHomeAttemptKey(claimId, target.environmentId));
        }
      }
      for (const [key, previousSnapshot] of awaitingReadback) {
        if (key.endsWith(`:${target.environmentId}`) && previousSnapshot !== snapshot)
          awaitingReadback.delete(key);
      }
    }
    connected = new Set(
      targets.filter((target) => target.connected).map((target) => target.environmentId),
    );
    if (resolution.state === "unknown") return { nextWakeAt: null };
    if (resolution.state === "claimed") pendingClaim = null;
    if (resolution.state === "unclaimed" && pendingClaim === null) {
      if (candidateId === null || !writableIds.has(candidateId)) return { nextWakeAt: null };
      pendingClaim = newNtpoBotHomeClaim({
        environmentId: candidateId,
        now: now(),
        observedMax: observedMax,
        randomId,
      });
    }
    const claim = resolution.state === "claimed" ? resolution.claim : pendingClaim;
    if (claim === null) return { nextWakeAt: null };
    if (previousClaimId !== claim.claimId) {
      attempts = reduceNtpoBotHomeAttempts(attempts, {
        type: "claim-changed",
        claimId: claim.claimId,
      });
      awaitingReadback.clear();
      previousClaimId = claim.claimId;
    }
    const staleTargetIds = (
      resolution.state === "claimed"
        ? resolution.staleTargetIds
        : targets
            .filter((target) => target.connected && target.supportsHome)
            .map((target) => target.environmentId)
    ).filter((id) => writableIds.has(id));
    const planned = planNtpoBotHomeSync({
      resolution: {
        state: "claimed",
        claim,
        homeKnown: true,
        homeConnected: true,
        homeSupportsBot: true,
        staleTargetIds,
      },
      attempts: attempts,
      inFlight: new Set([...inFlight.keys(), ...awaitingReadback.keys()]),
      now: now(),
    });
    for (const request of planned.writes) {
      const { environmentId } = request;
      const key = ntpoBotHomeAttemptKey(claim.claimId, environmentId);
      const token = Symbol();
      inFlight.set(key, token);
      attempts = reduceNtpoBotHomeAttempts(attempts, {
        type: "start",
        claimId: claim.claimId,
        environmentId,
        now: now(),
      });
      const snapshot = snapshots.get(environmentId) ?? null;
      void write(environmentId, claim)
        .then((success) => {
          if (previousClaimId !== claim.claimId || inFlight.get(key) !== token) return;
          attempts = reduceNtpoBotHomeAttempts(attempts, {
            type: success ? "success" : "failure",
            claimId: claim.claimId,
            environmentId,
            now: now(),
          });
          if (success && snapshots.get(environmentId) === snapshot)
            awaitingReadback.set(key, snapshot);
        })
        .finally(() => {
          if (inFlight.get(key) === token) inFlight.delete(key);
          if (active) onSettled();
        });
    }
    return { nextWakeAt: planned.nextWakeAt };
  }

  return {
    update,
    // React StrictMode may clean up and reactivate the same controller.
    setActive(value: boolean) {
      active = value;
    },
  };
}
