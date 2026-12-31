import type { ResearchCompass, ResearchDirectionPayload } from "@ntpo/contracts";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { CollapsibleRegion } from "~/components/ui/collapsible";
import { Switch } from "~/components/ui/switch";

import { useResearch, useResearchAction, useResearchCan, useResearchResource } from "../context";
import { useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";
import { canEnableDirection } from "./compassLogic";

export function DirectionPayloadView(props: { readonly payload: ResearchDirectionPayload }) {
  const text = useResearchText();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <pre
        data-testid="direction-payload"
        className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 p-2 font-mono text-2xs leading-relaxed text-foreground"
      >
        {props.payload.text}
      </pre>
      <p
        className="break-all font-mono text-2xs text-muted-foreground"
        data-testid="direction-meta"
      >
        {text.payloadMeta(props.payload.byteLength, props.payload.sha256)}
      </p>
    </div>
  );
}

export function DirectionContextPanel(props: {
  readonly compass: ResearchCompass;
  readonly onChanged: (compass: ResearchCompass) => void;
}) {
  const text = useResearchText();
  const { calls } = useResearch();
  const canSet = useResearchCan("directionContextSet");
  const projectId = props.compass.projectId;
  const preview = useResearchResource(`direction:${projectId}`, (research) =>
    research.directionContextPreview({ projectId }),
  );
  const [seenRevision, setSeenRevision] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const action = useResearchAction();
  const previewSeen =
    open && preview.value !== null && seenRevision === preview.value.compassRevision;
  const enabled = props.compass.directionContextEnabled;
  const allowed =
    canSet && canEnableDirection({ compass: props.compass, preview: preview.value, previewSeen });

  const reveal = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    const result = await preview.refresh();
    if (result.ok) setSeenRevision(result.value.compassRevision);
  };

  const toggle = async (next: boolean) => {
    if (!allowed || action.pending) return;
    const result = await action.run(() =>
      calls.directionContextSet({
        projectId,
        expectedRevision: props.compass.revision,
        enabled: next,
      }),
    );
    if (result?.ok) {
      props.onChanged(result.value);
      void preview.refresh();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-reading text-muted-foreground">{text.directionExplain}</p>
      <div className="flex items-center gap-2">
        <Button size="xs" variant="outline" aria-expanded={open} onClick={() => void reveal()}>
          {open ? text.hidePreview : text.showPreview}
        </Button>
        <span className="flex-1" />
        <label className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
          {text.directionToggle}
          <Switch
            checked={enabled}
            aria-disabled={!allowed}
            onCheckedChange={(checked) => void toggle(checked)}
          />
        </label>
      </div>
      {!enabled && !previewSeen ? (
        <p className="text-reading text-muted-foreground" data-testid="direction-needs-preview">
          {text.directionNeedsPreview}
        </p>
      ) : null}
      <CollapsibleRegion
        open={open && (preview.value !== null || (preview.value === null && preview.loading))}
      >
        {preview.value !== null ? (
          <DirectionPayloadView payload={preview.value.payload} />
        ) : preview.loading ? (
          <p className="text-reading text-muted-foreground">{text.loading}</p>
        ) : null}
      </CollapsibleRegion>
      <ResearchFailureNotice failure={preview.failure} onRetry={() => void preview.refresh()} />
      <ResearchFailureNotice failure={action.failure} />
    </div>
  );
}
