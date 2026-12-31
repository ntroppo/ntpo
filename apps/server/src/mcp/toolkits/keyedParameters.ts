import { TrimmedNonEmptyString } from "@ntpo/contracts";
import * as Schema from "effect/Schema";

/** The key ToolAdmission reserves for a write the registry marks `idempotency: "key"`. */
export const KeyedClientRequestId = TrimmedNonEmptyString.check(Schema.isMaxLength(256)).annotate({
  description: "Idempotency key: reuse it only to retry this same write.",
});

export const withClientRequestId = <Fields extends Schema.Struct.Fields>(
  schema: Schema.Struct<Fields>,
) => Schema.Struct({ ...schema.fields, clientRequestId: Schema.optional(KeyedClientRequestId) });
