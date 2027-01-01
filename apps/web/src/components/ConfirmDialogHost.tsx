import { useGT } from "gt-react";
import { useId, useState, useSyncExternalStore } from "react";

import {
  completeConfirmDialogClose,
  type ConfirmDialogCheckbox,
  readConfirmDialogState,
  respondToConfirmDialog,
  subscribeConfirmDialogHost,
} from "../confirmDialog";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogAction,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";

type ConfirmationCopy = {
  readonly title: string;
  readonly description: string | null;
};

function resolveConfirmDialogCopy(message: string, gt: ReturnType<typeof useGT>): ConfirmationCopy {
  const normalizedMessage = message.trim();
  const lines = normalizedMessage.split("\n");
  const questionLineIndex = lines.findIndex((line) => /[?？]$/u.test(line.trim()));

  if (questionLineIndex >= 0) {
    const title = lines[questionLineIndex]!.trim();
    const description = lines
      .filter((_, index) => index !== questionLineIndex)
      .join("\n")
      .trim();
    return { title, description: description || null };
  }

  const questionMarkIndex = normalizedMessage.search(/[?？]/u);
  if (questionMarkIndex >= 0) {
    return {
      title: normalizedMessage.slice(0, questionMarkIndex + 1).trim(),
      description: normalizedMessage.slice(questionMarkIndex + 1).trim() || null,
    };
  }

  return {
    title: gt("Confirm action"),
    description: normalizedMessage || gt("This action requires your confirmation."),
  };
}

export function ConfirmDialogHost() {
  const gt = useGT();
  const state = useSyncExternalStore(
    subscribeConfirmDialogHost,
    readConfirmDialogState,
    readConfirmDialogState,
  );

  const copy = resolveConfirmDialogCopy(state.status === "idle" ? "" : state.message, gt);
  const confirmVariant = state.status === "idle" ? "default" : state.variant;
  const focusConfirm = state.status !== "idle" && state.initialFocus === "confirm";
  const onCancel = () => respondToConfirmDialog(false);
  const checkbox = state.status === "idle" ? undefined : state.checkbox;
  // Kept per request, so a tick never carries over to the next dialog.
  const [tickedFor, setTickedFor] = useState<ConfirmDialogCheckbox | null>(null);
  const checked = checkbox !== undefined && tickedFor === checkbox;
  const checkboxId = useId();
  const confirmLabel = (state.status === "idle" ? undefined : state.confirmLabel) ?? gt("Confirm");
  const onConfirm = () => respondToConfirmDialog(true, checked);

  return (
    <AlertDialog
      open={state.status === "confirming"}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) completeConfirmDialogClose();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          {copy.description ? (
            <AlertDialogDescription className="whitespace-pre-line">
              {copy.description}
            </AlertDialogDescription>
          ) : null}
          {checkbox ? (
            <div className="flex gap-2.5 pt-2 text-left text-sm">
              <Checkbox
                id={checkboxId}
                aria-describedby={`${checkboxId}-description`}
                checked={checked}
                onCheckedChange={(next) => setTickedFor(next ? checkbox : null)}
              />
              <div className="grid gap-0.5">
                <label htmlFor={checkboxId}>{checkbox.label}</label>
                <p id={`${checkboxId}-description`} className="text-xs text-muted-foreground">
                  {checkbox.description}
                </p>
              </div>
            </div>
          ) : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />}>{gt("Cancel")}</AlertDialogClose>
          {focusConfirm && confirmVariant === "default" ? (
            <AlertDialogAction onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
          ) : (
            <Button variant={confirmVariant} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
