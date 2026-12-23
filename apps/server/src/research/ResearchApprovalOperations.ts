import { ResearchApprovalOperation } from "@ntpo/contracts";
import * as Schema from "effect/Schema";

const unchecked = [{ type: "unchecked" }] as const;
const validOperation = Schema.is(ResearchApprovalOperation);
const bounded = (operations: ReadonlyArray<ResearchApprovalOperation>) => {
  if (!operations.length) return unchecked;
  const accepted = operations.slice(0, 64).map((op) => (validOperation(op) ? op : unchecked[0]));
  if (operations.length > 64) accepted[63] = unchecked[0];
  return accepted;
};

export const commandOperations = (command: unknown) =>
  typeof command === "string" ? bounded([{ type: "command", command }]) : unchecked;

export const fileOperations = (
  changes:
    | Readonly<Record<string, { readonly type: string; readonly move_path?: string | null }>>
    | undefined,
  grantRoot?: string | null,
) => {
  const operations: ResearchApprovalOperation[] = [];
  for (const [path, kind] of Object.entries(changes ?? {})) {
    if (kind.type === "delete" || kind.move_path)
      operations.push({ type: "file_change", change: "delete", path });
    if (kind.type === "add" || kind.type === "update")
      operations.push({ type: "file_change", change: "write", path: kind.move_path ?? path });
    if (!["delete", "add", "update"].includes(kind.type)) operations.push(...unchecked);
  }
  if (grantRoot) operations.push(...unchecked);
  return bounded(operations);
};

export const claudeOperations = (name: string, input: Record<string, unknown>) => {
  if (name === "Bash") return commandOperations(input.command);
  if (["Edit", "Write", "MultiEdit"].includes(name) && typeof input.file_path === "string")
    return bounded([{ type: "file_change", change: "write", path: input.file_path }]);
  return unchecked;
};
