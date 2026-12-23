import type {
  OrchestrationMessageContext,
  ProjectId,
  ResearchDirectionPreview,
} from "@ntpo/contracts";
import { type ReactNode, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";

import { DirectionPayloadView } from "../compass/DirectionContextPanel";
import { useResearchText } from "../i18n";
import { useResearch } from "../context";
import {
  type DirectionConfirm,
  type DirectionConsentMode,
  type DispatchResult,
  sendWithDirection,
} from "./directionConsent";

interface PendingConsent {
  readonly preview: ResearchDirectionPreview;
  readonly mode: DirectionConsentMode;
  readonly resolve: (accepted: boolean) => void;
}

export function DirectionConsentDialog(props: {
  readonly preview: ResearchDirectionPreview | null;
  readonly mode: DirectionConsentMode;
  readonly onAnswer: (accepted: boolean) => void;
}) {
  const text = useResearchText();
  const stale = props.mode === "stale";
  return (
    <Dialog
      open={props.preview !== null}
      onOpenChange={(open) => {
        if (!open) props.onAnswer(false);
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{stale ? text.consentStaleTitle : text.consentTitle}</DialogTitle>
          <DialogDescription>{stale ? text.consentStaleBody : text.consentBody}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {props.preview !== null ? <DirectionPayloadView payload={props.preview.payload} /> : null}
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>{text.consentCancel}</DialogClose>
          <Button data-testid="direction-consent-confirm" onClick={() => props.onAnswer(true)}>
            {text.consentConfirm}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function useDirectionConsent(): {
  readonly confirm: DirectionConfirm;
  readonly dialog: ReactNode;
} {
  const [pending, setPending] = useState<PendingConsent | null>(null);
  const resolver = useRef<PendingConsent["resolve"] | null>(null);
  const confirm: DirectionConfirm = (preview, mode) =>
    new Promise<boolean>((resolve) => {
      resolver.current?.(false);
      resolver.current = resolve;
      setPending({ preview, mode, resolve });
    });
  const answer = (accepted: boolean) => {
    const resolve = resolver.current;
    resolver.current = null;
    setPending(null);
    resolve?.(accepted);
  };
  return {
    confirm,
    dialog: (
      <DirectionConsentDialog
        preview={pending?.preview ?? null}
        mode={pending?.mode ?? "confirm"}
        onAnswer={answer}
      />
    ),
  };
}

export function useDirectionSend() {
  const { calls } = useResearch();
  const consent = useDirectionConsent();
  const send = <A,>(input: {
    readonly projectId: ProjectId;
    readonly context: Partial<OrchestrationMessageContext> | null | undefined;
    readonly dispatch: (context: OrchestrationMessageContext) => Promise<DispatchResult<A>>;
  }) => sendWithDirection({ calls, confirm: consent.confirm, ...input });
  return { send, dialog: consent.dialog };
}
