import {
  Dialog,
  DialogHeader,
  DialogPopup,
  DialogTitle,
  DialogPanel,
} from "~/components/ui/dialog";
import type { ReactNode } from "react";

export function ReviewDialog({
  title,
  children,
  withHeader = false,
  wide = false,
  focusId,
  dismiss,
}: {
  title: string;
  children: ReactNode;
  withHeader?: boolean;
  wide?: boolean;
  focusId?: string | undefined;
  dismiss: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <DialogPopup
        {...(focusId ? { initialFocus: () => document.getElementById(focusId) ?? true } : {})}
        className={
          wide
            ? "max-h-[85dvh] w-11/12 max-w-3xl overflow-y-auto"
            : "max-h-[85dvh] w-11/12 max-w-xl overflow-y-auto"
        }
      >
        {withHeader ? (
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
        ) : (
          <DialogTitle className="sr-only">{title}</DialogTitle>
        )}
        <DialogPanel>
          <div className="grid min-w-0 gap-3 text-sm leading-relaxed wrap-anywhere">{children}</div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
