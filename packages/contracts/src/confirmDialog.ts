export type ConfirmDialogVariant = "default" | "destructive";

export interface ConfirmDialogOptions {
  /** Names the action on the confirming button. Defaults to "Confirm". */
  readonly confirmLabel?: string;
  readonly variant?: ConfirmDialogVariant;
  /** Which button takes focus on open. Defaults to Cancel; destructive confirms always keep Cancel. */
  readonly initialFocus?: "confirm" | "cancel";
}
