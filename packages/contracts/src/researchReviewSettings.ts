import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { ModelSelection } from "./modelSelection.ts";

export const ResearchReviewStart = Schema.Literals(["manual", "auto", "per_study"]);
export type ResearchReviewStart = typeof ResearchReviewStart.Type;

export const ResearchReviewSettingsFields = {
  /** Null follows the first available review model. */
  researchReviewModelSelection: Schema.NullOr(ModelSelection).pipe(
    Schema.withDecodingDefault(Effect.succeed(null)),
  ),
  researchReviewStart: ResearchReviewStart.pipe(
    Schema.withDecodingDefault(Effect.succeed("manual" as const)),
  ),
  researchReviewHidesConclusion: Schema.Boolean.pipe(
    Schema.withDecodingDefault(Effect.succeed(true)),
  ),
};
export const ResearchReviewSettingsPatchFields = {
  researchReviewModelSelection: Schema.optionalKey(Schema.NullOr(ModelSelection)),
  researchReviewStart: Schema.optionalKey(ResearchReviewStart),
  researchReviewHidesConclusion: Schema.optionalKey(Schema.Boolean),
};
