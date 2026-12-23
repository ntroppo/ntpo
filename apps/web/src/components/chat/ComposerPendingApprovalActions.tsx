import { msg, useMessages } from "gt-react";
import {
  type ProviderApprovalOption,
  type ProviderApprovalResponseDecision,
  type RuntimeRequestId,
} from "@ntpo/contracts";
import { memo } from "react";
import { TriangleAlertIcon } from "~/components/solar";
import { type AllowBlockScope, useAllowBlocked } from "../../research/gate/allowBlocks";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

interface ComposerPendingApprovalActionsProps {
  scope: AllowBlockScope;
  isResponding: boolean;
  canRespond: boolean;
  disabled?: boolean;
  options?: ReadonlyArray<ProviderApprovalOption> | undefined;
  onRespondToApproval: (
    requestId: RuntimeRequestId,
    decision: ProviderApprovalResponseDecision,
  ) => Promise<unknown>;
}

type SingleOperationOption = ProviderApprovalOption & {
  readonly decision: "accept" | "decline";
};

const DEFAULT_APPROVAL_OPTIONS = [
  { decision: "decline", label: msg("Decline") },
  { decision: "accept", label: msg("Approve") },
] satisfies ReadonlyArray<SingleOperationOption>;

const isSingleOperation = (option: ProviderApprovalOption): option is SingleOperationOption =>
  option.decision === "accept" || option.decision === "decline";

export const ComposerPendingApprovalActions = memo(function ComposerPendingApprovalActions({
  scope,
  isResponding,
  canRespond,
  disabled = false,
  options = DEFAULT_APPROVAL_OPTIONS,
  onRespondToApproval,
}: ComposerPendingApprovalActionsProps) {
  const m = useMessages();
  const { requestId } = scope;
  const allowBlocked = useAllowBlocked(scope);
  const offered = options.filter(isSingleOperation);
  const blockedFor = (option: SingleOperationOption) =>
    allowBlocked && option.decision === "accept";
  const respondByKey = (key: string) => {
    const decision = key === "1" ? "accept" : key === "2" ? "decline" : null;
    const option = offered.find((entry) => entry.decision === decision);
    if (!option || disabled || isResponding || !canRespond || blockedFor(option)) return false;
    void onRespondToApproval(requestId, option.decision);
    return true;
  };
  function optionLabel(option: SingleOperationOption) {
    const standard = DEFAULT_APPROVAL_OPTIONS.find(
      (entry) => entry.decision === option.decision && entry.label === option.label,
    );
    return standard ? m(standard.label) : option.label;
  }

  return (
    <>
      {offered.map((option) => {
        const button = (
          <Button
            key={option.decision}
            size="sm"
            variant={option.decision === "accept" ? "default" : "outline"}
            disabled={disabled || isResponding || !canRespond || blockedFor(option)}
            data-approval-decision={option.decision}
            aria-description={option.warning}
            onKeyDown={(event) => {
              if (respondByKey(event.key)) event.preventDefault();
            }}
            onClick={() => {
              if (!disabled && !isResponding && !blockedFor(option)) {
                void onRespondToApproval(requestId, option.decision);
              }
            }}
          >
            {option.warning ? <TriangleAlertIcon className="size-3 shrink-0" /> : null}
            <span className="max-w-40 truncate">{optionLabel(option)}</span>
          </Button>
        );
        return option.warning ? (
          <Tooltip key={option.decision}>
            <TooltipTrigger render={button} />
            <TooltipPopup side="top">{option.warning}</TooltipPopup>
          </Tooltip>
        ) : (
          button
        );
      })}
    </>
  );
});
