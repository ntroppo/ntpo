import { cliReleaseChannelOf, isPublishableCliReleaseVersion } from "@ntpo/shared/cliRelease";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import { compareExactServiceVersions } from "./serviceProtocol.ts";

/**
 * The one automatic-update policy (ADR-0019). The launcher-managed scheduler and the
 * client-launched SSH runtime both decide eligibility, rollout and the failed-target memory
 * here; they differ only in how a chosen target is activated.
 */

const HOUR = 3_600_000;

/** Only published stable builds update on their own; dev, PR and preview builds do not. */
export function followsAutomaticUpdates(version: string): boolean {
  return isPublishableCliReleaseVersion(version) && cliReleaseChannelOf(version) === "stable";
}

export type AutomaticTargetVerdict =
  | "eligible"
  | "unpublished-or-preview-build"
  | "wrong-channel-or-unpublished"
  | "not-newer"
  | "previous-failure";

/**
 * Whether `targetVersion` may replace `ownVersion` without a person: same channel, strictly
 * newer, and not the target of the last failed or rolled-back replacement.
 */
export function classifyAutomaticTarget(input: {
  readonly ownVersion: string;
  readonly targetVersion: string;
  readonly failedTarget: string | undefined;
}): AutomaticTargetVerdict {
  if (!followsAutomaticUpdates(input.ownVersion)) return "unpublished-or-preview-build";
  if (!followsAutomaticUpdates(input.targetVersion)) return "wrong-channel-or-unpublished";
  if (compareExactServiceVersions(input.targetVersion, input.ownVersion) <= 0) return "not-newer";
  if (input.targetVersion === input.failedTarget) return "previous-failure";
  return "eligible";
}

/**
 * Picks the newest eligible target among competing requests, so clients on different builds
 * can never move the runtime backwards, sideways onto another channel, or back onto a target
 * that already rolled back.
 */
export function arbitrateAutomaticTargets(input: {
  readonly ownVersion: string;
  readonly failedTarget: string | undefined;
  readonly candidates: ReadonlyArray<string>;
}): string | undefined {
  let chosen: string | undefined;
  for (const targetVersion of input.candidates) {
    if (classifyAutomaticTarget({ ...input, targetVersion }) !== "eligible") continue;
    if (chosen === undefined || compareExactServiceVersions(targetVersion, chosen) > 0)
      chosen = targetVersion;
  }
  return chosen;
}

export const rolloutBucket = Effect.fn("server.auto_update.rollout_bucket")(function* (
  environmentId: string,
  targetVersion: string,
) {
  const digest = yield* Digest.Digest;
  const bytes = yield* digest.digest(
    Digest.sha256,
    new TextEncoder().encode(`${environmentId}:${targetVersion}`),
  );
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0) % 100;
});

export function isRolloutEligible(input: {
  readonly bucket: number;
  readonly publishedAt: string | undefined;
  readonly now: number;
}): boolean {
  const publishedAt = input.publishedAt === undefined ? NaN : Date.parse(input.publishedAt);
  return (
    Number.isFinite(publishedAt) &&
    input.now >= publishedAt + 48 * HOUR + (input.bucket / 100) * 72 * HOUR
  );
}
