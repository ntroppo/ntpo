import * as Schema from "effect/Schema";

import { TrimmedString } from "./baseSchemas.ts";

export const STANDING_INSTRUCTIONS_MAX_CHARS = 20_000;

export const StandingInstructions = TrimmedString.check(
  Schema.isMaxLength(STANDING_INSTRUCTIONS_MAX_CHARS),
);
