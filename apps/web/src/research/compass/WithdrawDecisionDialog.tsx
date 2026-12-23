import type { ResearchDecisionId } from "@ntpo/contracts";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";

import { useResearch, useResearchAction } from "../context";
import { useResearchText } from "../i18n";

export interface WithdrawTarget {
  readonly decisionId: ResearchDecisionId;
  readonly label: string;
}

export function useWithdrawDecision(onWithdrawn: () => Promise<unknown> | void) {
  const { calls } = useResearch();
  const action = useResearchAction();
  const withdraw = async (target: WithdrawTarget): Promise<boolean> => {
    if (action.pending) return false;
    const result = await action.run(() =>
      calls.decisionWithdraw({ decisionId: target.decisionId, confirm: true }),
    );
    if (!result?.ok) return false;
    await onWithdrawn();
    return true;
  };
  return { withdraw, failure: action.failure, pending: action.pending };
}

export function WithdrawDecisionDialog(props: {
  readonly target: WithdrawTarget | null;
  readonly onCancel: () => void;
  readonly onConfirm: (target: WithdrawTarget) => void;
}) {
  const text = useResearchText();
  return (
    <AlertDialog
      open={props.target !== null}
      onOpenChange={(open) => {
        if (!open) props.onCancel();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{text.withdrawTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            <span className="block font-semibold text-foreground">{props.target?.label}</span>
            {text.withdrawBody}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{text.cancel}</AlertDialogClose>
          <AlertDialogAction
            data-testid="withdraw-confirm"
            onClick={() => {
              if (props.target !== null) props.onConfirm(props.target);
            }}
          >
            {text.withdraw}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
