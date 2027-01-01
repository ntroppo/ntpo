import { presentMemoryRunAccess } from "@ntpo/client-runtime/memory-presentation";
import { msg, useGT, useMessages } from "gt-react";
import type { MemoryCurrentAccess, MemoryTaskGrantCeiling } from "@ntpo/contracts";

const ceilingLabels = { none: msg("none"), read: msg("read"), read_write: msg("read & write") };
const accessLabels = {
  none: msg("None"),
  read: msg("Read only"),
  read_write: msg("Read and write"),
};
const reasonLabels = {
  policy_unready: msg("Policy is not ready"),
  environment_off: msg("Agent memory access is off"),
  legacy_none: msg("No saved permission"),
  ceiling: msg("Within the saved limit"),
  read_only_destination: msg("Destination allows reads only"),
  dispatch_scope: msg("Limited by this dispatch"),
};

export function MemoryRunAccessLabel(props: {
  memoryGrantCeiling?: MemoryTaskGrantCeiling | undefined;
  currentMemoryAccess?: MemoryCurrentAccess | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const view = presentMemoryRunAccess({
    ...(props.memoryGrantCeiling === undefined
      ? {}
      : { memoryGrantCeiling: props.memoryGrantCeiling }),
    ...(props.currentMemoryAccess === undefined
      ? {}
      : { currentMemoryAccess: props.currentMemoryAccess }),
  });
  return (
    <span className="text-xs text-muted-foreground">
      {gt("Memory limit: {access}", { access: m(ceilingLabels[view.savedCeiling]) })}
      {view.effectiveAccess !== "unknown" ? (
        <>
          {" "}
          · {gt("Allowed now: {access}", { access: m(accessLabels[view.effectiveAccess]) })}
          {view.effectiveReason ? ` (${m(reasonLabels[view.effectiveReason])})` : null}
        </>
      ) : null}
    </span>
  );
}
