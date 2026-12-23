import * as Schema from "effect/Schema";
const nativeText = Schema.String.check(Schema.isPattern(/\S/u));
export const ResearchApprovalOperation = Schema.Union([
  Schema.Struct({ type: Schema.Literal("unchecked") }),
  Schema.Struct({
    type: Schema.Literal("command"),
    command: nativeText.check(Schema.isMaxLength(8000)),
  }),
  Schema.Struct({
    type: Schema.Literal("file_change"),
    path: nativeText.check(Schema.isMaxLength(1024)),
    change: Schema.Literals(["write", "delete"]),
  }),
]);
export type ResearchApprovalOperation = typeof ResearchApprovalOperation.Type;
export const ResearchApprovalOperations = Schema.Array(ResearchApprovalOperation).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(64),
);
