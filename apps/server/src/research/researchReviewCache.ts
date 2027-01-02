import type { MasterRequest, MasterRoute } from "@ntpo/contracts";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type {
  MasterBundle,
  MasterResult,
} from "../../../../packages/research-workbench-core/src/master.ts";

export type VerifiedAnalysis = Extract<MasterResult, { interrupted: false }>;

export const REVIEW_CACHE_MAX_ENTRIES = 64;
export const REVIEW_CACHE_TTL_MS = 30 * 60_000;

export const reviewCacheKey = (input: {
  readonly bundle: MasterRequest["bundle"];
  readonly route: MasterRoute;
  readonly blind: boolean;
}) => sha256Hex(canonicalJson({ bundle: input.bundle, route: input.route, blind: input.blind }));

/** Least recently used entries leave first. A hit does not extend an entry's lifetime. */
export function makeReviewCache(
  maxEntries = REVIEW_CACHE_MAX_ENTRIES,
  ttlMs = REVIEW_CACHE_TTL_MS,
) {
  const entries = new Map<
    string,
    { readonly value: VerifiedAnalysis; readonly storedAt: number }
  >();
  return {
    get: (key: string, now: number): VerifiedAnalysis | undefined => {
      const entry = entries.get(key);
      if (!entry) return undefined;
      entries.delete(key);
      const age = now - entry.storedAt;
      // A negative age means the clock was set back, so the real age is unknown.
      if (age < 0 || age >= ttlMs) return undefined;
      entries.set(key, entry);
      return structuredClone(entry.value);
    },
    set: (key: string, value: VerifiedAnalysis, now: number) => {
      entries.delete(key);
      entries.set(key, { value: structuredClone(value), storedAt: now });
      for (const oldest of entries.keys()) {
        if (entries.size <= maxEntries) break;
        entries.delete(oldest);
      }
    },
    clear: () => entries.clear(),
  };
}

export const studyReviewCache = makeReviewCache();
export const resetStudyReviewCacheForTest = () => studyReviewCache.clear();

export interface PrecheckFinding {
  readonly code: "empty_evidence" | "no_measurements" | "not_comparable" | "missing_checks";
  /** A blocking finding leaves a model nothing to cite, so its answer is already known. */
  readonly blocking: boolean;
  readonly message: string;
  readonly fix: string;
}

const Side = Schema.NullOr(
  Schema.Struct({
    value: Schema.optionalKey(Schema.Unknown),
    samples: Schema.optionalKey(Schema.Unknown),
  }),
);
const decodeMeasurements = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ baseline: Schema.optionalKey(Side), condition: Schema.optionalKey(Side) }),
  ),
);
const isMeasured = (side: typeof Side.Type | undefined) =>
  Number.isFinite(side?.value) ||
  (Array.isArray(side?.samples) && side.samples.some((sample) => Number.isFinite(sample)));

/** Finds what a study bundle lacks without asking a model. A complete bundle has no findings. */
export function precheckStudyBundle(
  bundle: Pick<MasterBundle, "evidence" | "comparisons">,
): ReadonlyArray<PrecheckFinding> {
  const findings: PrecheckFinding[] = [];
  if (!bundle.evidence.some((item) => item.excerpt.trim()))
    findings.push({
      code: "empty_evidence",
      blocking: true,
      message: "읽을 수 있는 증거가 없습니다. / No readable evidence is attached.",
      fix: "원본 출력을 첨부하세요. / Attach the raw output.",
    });
  const sides = bundle.comparisons.map(({ status, mathSummary }) => {
    const { baseline, condition } = Option.getOrElse(decodeMeasurements(mathSummary), () => ({
      baseline: null,
      condition: null,
    }));
    return { status, baseline: isMeasured(baseline), condition: isMeasured(condition) };
  });
  if (!sides.some((side) => side.baseline || side.condition))
    findings.push({
      code: "no_measurements",
      blocking: false,
      message: "측정값이 없습니다. / No numeric measurement was recorded.",
      fix: "기준과 조건을 측정하세요. / Measure the baseline and the condition.",
    });
  else if (!sides.some((side) => side.status === "compatible" && side.baseline && side.condition))
    findings.push({
      code: "not_comparable",
      blocking: false,
      message:
        "비교할 수 있는 측정값 한 쌍이 없습니다. / No comparable pair of measurements was recorded.",
      fix: "같은 조건에서 양쪽을 측정하세요. / Measure both sides under the same conditions.",
    });
  if (!bundle.comparisons.some((comparison) => comparison.checks.length > 0))
    findings.push({
      code: "missing_checks",
      blocking: false,
      message: "비교 점검 기록이 없습니다. / No comparison check was recorded.",
      fix: "비교 점검을 실행하세요. / Run the comparison checks.",
    });
  return findings;
}

/** The analysis to return instead of a model's, or nothing when a model still has work to do. */
export function precheckAnalysis(
  findings: ReadonlyArray<PrecheckFinding>,
): VerifiedAnalysis | undefined {
  const blocker = findings.find((finding) => finding.blocking);
  if (!blocker) return undefined;
  return {
    interrupted: false,
    droppedCitations: [],
    observations: [],
    interpretations: [],
    counterarguments: findings.map(({ message, fix }) => ({
      text: message,
      evidenceIds: [],
      checkExperiment: fix,
    })),
    questions: [],
    verdict: {
      judgment: "inconclusive",
      reason: blocker.message + " 모델을 호출하지 않았습니다. / No model was called.",
      proposal: blocker.fix,
    },
  };
}
