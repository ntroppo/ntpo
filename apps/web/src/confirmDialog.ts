import type { ConfirmDialogOptions, ConfirmDialogVariant } from "@ntpo/contracts";

/** An extra choice inside the dialog. It always starts unticked. */
export interface ConfirmDialogCheckbox {
  readonly label: string;
  readonly description: string;
}

interface ConfirmDialogRequest {
  readonly message: string;
  readonly variant: ConfirmDialogVariant;
  readonly initialFocus: ConfirmDialogOptions["initialFocus"];
  readonly confirmLabel: string | undefined;
  readonly checkbox: ConfirmDialogCheckbox | undefined;
}

export type ConfirmDialogState =
  | { readonly status: "idle" }
  | ({ readonly status: "confirming" | "closing" } & ConfirmDialogRequest);

interface ConfirmDialogAnswer {
  readonly confirmed: boolean;
  readonly checked: boolean;
}

interface PendingConfirmation {
  readonly request: ConfirmDialogRequest;
  readonly resolve: (answer: ConfirmDialogAnswer) => void;
}

const CANCELLED: ConfirmDialogAnswer = { confirmed: false, checked: false };
const idleState: ConfirmDialogState = { status: "idle" };
let state: ConfirmDialogState = idleState;
let activeConfirmation: PendingConfirmation | null = null;
let queuedConfirmations: PendingConfirmation[] = [];
const listeners = new Set<() => void>();

function publish(next: ConfirmDialogState): void {
  state = next;
  for (const listener of listeners) {
    listener();
  }
}

function cancelPendingConfirmations(): void {
  activeConfirmation?.resolve(CANCELLED);
  for (const confirmation of queuedConfirmations) {
    confirmation.resolve(CANCELLED);
  }
  activeConfirmation = null;
  queuedConfirmations = [];
}

export function readConfirmDialogState(): ConfirmDialogState {
  return state;
}

/**
 * Only themed hosts subscribe, so a subscriber is a mounted host. When the last
 * one leaves, pending confirmations resolve as cancelled.
 */
export function subscribeConfirmDialogHost(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    if (!listeners.delete(listener) || listeners.size > 0) return;
    cancelPendingConfirmations();
    publish(idleState);
  };
}

function ask(
  message: string,
  options: ConfirmDialogOptions | undefined,
  checkbox?: ConfirmDialogCheckbox,
): Promise<ConfirmDialogAnswer> | undefined {
  if (listeners.size === 0) return undefined;

  return new Promise((resolve) => {
    const pending: PendingConfirmation = {
      request: {
        message,
        variant: options?.variant ?? "default",
        initialFocus: options?.initialFocus,
        confirmLabel: options?.confirmLabel,
        checkbox,
      },
      resolve,
    };
    if (activeConfirmation || state.status === "closing") {
      queuedConfirmations.push(pending);
      return;
    }

    activeConfirmation = pending;
    publish({ status: "confirming", ...pending.request });
  });
}

/** Undefined means no themed host is available. */
export function requestConfirmDialog(
  message: string,
  options?: ConfirmDialogOptions,
): Promise<boolean> | undefined {
  return ask(message, options)?.then((answer) => answer.confirmed);
}

/** Like `requestConfirmDialog`, and says whether the person ticked the checkbox. */
export function requestConfirmDialogWithCheckbox(
  message: string,
  options: ConfirmDialogOptions,
  checkbox: ConfirmDialogCheckbox,
): Promise<ConfirmDialogAnswer> | undefined {
  return ask(message, options, checkbox);
}

export function isConfirmDialogActive(): boolean {
  return state.status !== "idle" || activeConfirmation !== null || queuedConfirmations.length > 0;
}

export function respondToConfirmDialog(confirmed: boolean, checked = false): void {
  if (state.status !== "confirming" || !activeConfirmation) return;

  const confirmation = activeConfirmation;
  activeConfirmation = null;
  confirmation.resolve({ confirmed, checked: confirmed && checked });
  publish({ ...state, status: "closing" });
}

export function completeConfirmDialogClose(): void {
  if (state.status !== "closing") return;

  const next = queuedConfirmations.shift();
  if (!next) {
    publish(idleState);
    return;
  }

  activeConfirmation = next;
  publish({ status: "confirming", ...next.request });
}

export function resetConfirmDialogForTests(): void {
  listeners.clear();
  cancelPendingConfirmations();
  publish(idleState);
}
